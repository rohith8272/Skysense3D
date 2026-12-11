"""Shared writers for SkySense3D location packs.

A location pack is the same set of layers the engine reads for Ljungbyhed (lidar/), in a local frame centred on the
area: x east, z south, metres, x in [-W/2, W/2], z in [-H/2, H/2].

  meta.json        sizes, grid encodings, source and attribution
  dtm.bin.gz       ground height, 2 m cells centred on odd metres; int16 deltas along each row (value = base + cumsum * scale)
  ndsm.bin.gz      height above ground of everything standing (roofs, trees), 1 m cells; uint8 * scale
  roofbits.bin.gz  1 bit per 1 m cell: inside a building footprint; rows packed MSB first, ceil(W/8) bytes per row
  trees.bin.gz     int16 quadruples (x*10, z*10, height*10, crown radius*10)
  ground.jpg       ground image over the whole W x H area (north up)
  features.json    building footprints and roads in local metres (replaces the live OpenStreetMap download)
"""
import gzip, json, math
import numpy as np
import cv2


def gz_write(path, data: bytes):
    with open(path, 'wb') as f:
        with gzip.GzipFile(fileobj=f, mode='wb', mtime=0, compresslevel=9) as g:
            g.write(data)


def write_dtm(path, grid, scale=0.01):
    """grid: float array (ny, nx) of absolute ground heights at 2 m cell centres."""
    base = float(math.floor(grid.min()))           # keeps the first value of each row inside int16 at any altitude
    q = np.round((grid - base) / scale).astype(np.int32)
    d = np.diff(q, axis=1, prepend=0)
    assert d.min() >= -32768 and d.max() <= 32767, 'dtm delta out of int16 range'
    gz_write(path, d.astype('<i2').tobytes())
    return {'res': 2, 'nx': int(grid.shape[1]), 'ny': int(grid.shape[0]), 'base': base, 'scale': scale}


def write_ndsm(path, ndsm, scale):
    q = np.clip(np.round(ndsm / scale), 0, 255).astype(np.uint8)
    gz_write(path, q.tobytes())
    return {'res': 1, 'scale': scale}


def write_roofbits(path, mask):
    gz_write(path, np.packbits(mask.astype(np.uint8), axis=1, bitorder='big').tobytes())


def write_trees(path, trees, W, H):
    arr = []
    for x, z, h, r in trees:
        if abs(x) >= W / 2 - 1 or abs(z) >= H / 2 - 1: continue
        arr += [round(x * 10), round(z * 10), round(min(h, 60) * 10), round(min(r, 20) * 10)]
    gz_write(path, np.array(arr, dtype='<i2').tobytes())
    return len(arr) // 4


class Grid1m:
    """1 m raster over the local frame; cell (c, r) has its centre at x = c - W/2 + 0.5, z = r - H/2 + 0.5."""
    def __init__(self, W, H):
        self.W, self.H = W, H

    def px(self, pts):
        """local [[x, z], ...] -> fixed-point pixel coords for cv2 (shift 4), so cells whose centres are inside get filled."""
        a = np.asarray(pts, dtype=np.float64)
        p = np.stack([a[:, 0] + self.W / 2 - 0.5, a[:, 1] + self.H / 2 - 0.5], axis=1)
        return np.round(p * 16).astype(np.int32)

    def fill(self, img, rings, value):
        """rings: [outer, hole, hole...]; holes are cut out (even-odd)."""
        cv2.fillPoly(img, [self.px(r) for r in rings if len(r) >= 3], value, lineType=cv2.LINE_8, shift=4)

    def centres(self, c0, c1, r0, r1):
        xs = np.arange(c0, c1 + 1) - self.W / 2 + 0.5
        zs = np.arange(r0, r1 + 1) - self.H / 2 + 0.5
        return np.meshgrid(xs, zs)


def raster_triangles_max(dsm, tris, W, H):
    """tris: (n, 3, 3) array of (x, y, z) triangle corners; writes the max surface height at each 1 m cell centre."""
    NZ, NX = dsm.shape
    for t in tris:
        xs, ys, zs = t[:, 0], t[:, 1], t[:, 2]
        c0 = max(0, int(math.floor(xs.min() + W / 2 - 0.5))); c1 = min(NX - 1, int(math.ceil(xs.max() + W / 2 - 0.5)))
        r0 = max(0, int(math.floor(zs.min() + H / 2 - 0.5))); r1 = min(NZ - 1, int(math.ceil(zs.max() + H / 2 - 0.5)))
        if c1 < c0 or r1 < r0: continue
        X, Z = np.meshgrid(np.arange(c0, c1 + 1) - W / 2 + 0.5, np.arange(r0, r1 + 1) - H / 2 + 0.5)
        (x0, x1, x2), (z0, z1, z2) = xs, zs
        den = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2)
        if abs(den) < 1e-9: continue
        a = ((z1 - z2) * (X - x2) + (x2 - x1) * (Z - z2)) / den
        b = ((z2 - z0) * (X - x2) + (x0 - x2) * (Z - z2)) / den
        c = 1 - a - b
        inside = (a >= -1e-6) & (b >= -1e-6) & (c >= -1e-6)
        if not inside.any(): continue
        y = a * ys[0] + b * ys[1] + c * ys[2]
        sub = dsm[r0:r1 + 1, c0:c1 + 1]
        np.maximum(sub, np.where(inside, y, -1e9), out=sub)


def add_tree_domes(ndsm, trees, W, H):
    """Tree crowns as domes in the nDSM so the drone collides with them like with the LiDAR trees."""
    NZ, NX = ndsm.shape
    for x, z, h, r in trees:
        c0 = max(0, int(x + W / 2 - r)); c1 = min(NX - 1, int(x + W / 2 + r))
        r0 = max(0, int(z + H / 2 - r)); r1 = min(NZ - 1, int(z + H / 2 + r))
        if c1 < c0 or r1 < r0: continue
        X, Z = np.meshgrid(np.arange(c0, c1 + 1) - W / 2 + 0.5, np.arange(r0, r1 + 1) - H / 2 + 0.5)
        d2 = ((X - x) ** 2 + (Z - z) ** 2) / (r * r)
        hh = np.where(d2 < 1, h * (0.55 + 0.45 * np.sqrt(np.clip(1 - d2, 0, 1))), 0)
        sub = ndsm[r0:r1 + 1, c0:c1 + 1]
        np.maximum(sub, hh, out=sub)


def bilinear(grid, x0, z0, cell, xq, zq):
    """Sample a regular grid (rows = z, cols = x, node (0,0) at (x0, z0)) at arrays xq, zq."""
    u = np.clip((xq - x0) / cell, 0, grid.shape[1] - 1.001); v = np.clip((zq - z0) / cell, 0, grid.shape[0] - 1.001)
    i = u.astype(int); j = v.astype(int); a = u - i; b = v - j
    return (grid[j, i] * (1 - a) + grid[j, i + 1] * a) * (1 - b) + (grid[j + 1, i] * (1 - a) + grid[j + 1, i + 1] * a) * b


def write_grass_mask(path, mask2):
    """mask2: bool (H/2, W/2), 2 m cells: where grass may grow (parks, lawns). PNG, 255 = grass, north up."""
    cv2.imwrite(path, (mask2.astype(np.uint8) * 255), [cv2.IMWRITE_PNG_COMPRESSION, 9])


def save_json(path, obj):
    with open(path, 'w') as f: json.dump(obj, f, separators=(',', ':'), ensure_ascii=False)


def r1(v): return round(float(v), 1)


def hexc(rgb, unit=1.0):
    """sRGB triple (0-1 when unit=1, 0-255 when unit=255) -> '#rrggbb'."""
    return '#' + ''.join(f'{max(0, min(255, round(c * 255 / unit))):02x}' for c in rgb[:3])
