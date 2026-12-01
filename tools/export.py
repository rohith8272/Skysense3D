"""Export web assets in the local frame: x = E - 390000, z = 6216250 - N (metres)."""
import numpy as np, json, gzip
from scipy import ndimage as nd
from PIL import Image
from skimage import measure
E0, N1, NX, NY = 387500, 6217500, 5000, 2500
XC, NC = 390000, 6216250
g = np.load('work/grids.npz'); f = np.load('work/filled.npz'); b = np.load('work/bmask.npz')
dtm, ndsm, ratio, res, lab = f['dtm'], f['ndsm'], b['ratio'], b['res'], b['lab']
bm = lab > 0
dtm0 = float(np.floor(dtm.min()))

# ---- terrain: 2 m grid, uint16 cm above dtm0, row-delta encoded, gzip
d2 = dtm.reshape(NY // 2, 2, NX // 2, 2).mean((1, 3))
q = np.round((d2 - dtm0) * 100).astype(np.int32)
delta = np.diff(q, axis=1, prepend=0).astype(np.int16)
open('out/lidar/dtm.bin.gz', 'wb').write(gzip.compress(delta.tobytes(), 9))

# ---- nDSM 1 m: uint8 (0.12 m steps) + roof-like bit plane (planar, single-return)
nq = np.clip(np.round(ndsm / 0.12), 0, 255).astype(np.uint8); nq[ndsm < 1.0] = 0
roofish = b['planar'] & (ratio < 0.25) & (ndsm > 1.5)
bits = np.packbits(roofish, axis=1)
open('out/lidar/ndsm.bin.gz', 'wb').write(gzip.compress(nq.tobytes(), 9))
open('out/lidar/roofbits.bin.gz', 'wb').write(gzip.compress(bits.tobytes(), 9))

# ---- trees: local maxima of a smoothed canopy height model away from buildings
veg = (ndsm > 2.5) & ~nd.binary_dilation(bm, iterations=2) & ((ratio > 0.15) | (res > 0.25))
chm = nd.gaussian_filter(np.where(veg, ndsm, 0), 0.9)
trees = []
for size, lo, hi in [(5, 3, 12), (7, 12, 60)]:
    mx = nd.maximum_filter(chm, size)
    pk = (chm == mx) & (chm >= lo) & (chm < hi) & veg
    ys, xs = np.nonzero(pk)
    for y, x in zip(ys, xs):
        trees.append((x + 0.5 - (XC - E0), y + 0.5 - (N1 - NC), float(ndsm[y, x])))
trees = np.array(trees, np.float32)
# crown radius from canopy extent: distance to non-veg in a small window
dist = nd.distance_transform_edt(veg)
cr = np.array([min(6, max(1.3, dist[int(t[1] + (N1 - NC)), int(t[0] + (XC - E0))])) for t in trees], np.float32)
tq = np.stack([np.round(trees[:, 0] * 10), np.round(trees[:, 1] * 10), np.round(trees[:, 2] * 10), np.round(cr * 10)], 1).astype(np.int16)
open('out/lidar/trees.bin.gz', 'wb').write(gzip.compress(tq.tobytes(), 9))

# ---- LiDAR building footprints (fallback / gap filler)
from scipy.spatial import ConvexHull
def min_rect(P):
    h = P[ConvexHull(P).vertices]; best = None
    for i in range(len(h)):
        e = h[(i + 1) % len(h)] - h[i]; l = np.hypot(*e)
        if l < 1e-6: continue
        u = e / l; v = np.array([-u[1], u[0]]); a = h @ u; b = h @ v
        area = (a.max() - a.min()) * (b.max() - b.min())
        if best is None or area < best[0]: best = (area, u, v, a.min(), a.max(), b.min(), b.max())
    area, u, v, a0, a1, b0, b1 = best
    return area, [u * a0 + v * b0, u * a1 + v * b0, u * a1 + v * b1, u * a0 + v * b1]
fps = []; nrect = 0
for r in measure.regionprops(lab):
    ys, xs = np.nonzero(r.image)
    cells = np.concatenate([np.stack([xs + dx, ys + dy], 1) for dx in (0, 1) for dy in (0, 1)]).astype(float)
    area, rect = min_rect(cells)
    if r.area / area > (0.58 if r.area < 400 else 0.75):
        y0, x0 = r.bbox[0], r.bbox[1]
        fps.append([[round(float(p[0] + x0 - (XC - E0)), 1), round(float(p[1] + y0 - (N1 - NC)), 1)] for p in rect]); nrect += 1
        continue
    m = np.pad(r.image, 1)
    cs = measure.find_contours(m.astype(float), 0.5)
    if not cs: continue
    c = max(cs, key=len)
    c = measure.approximate_polygon(c, 0.9)
    y0, x0 = r.bbox[0] - 1, r.bbox[1] - 1
    pts = [[round(float(p[1] + x0 - (XC - E0)), 1), round(float(p[0] + y0 - (N1 - NC)), 1)] for p in c[:-1]]
    if len(pts) >= 3: fps.append(pts)

# ---- ground colour texture from intensity + surface classes
I = g['inten'].astype(np.float64); c = g['icnt'] > 0
I = I[tuple(nd.distance_transform_edt(~c, return_distances=False, return_indices=True))]
I = nd.median_filter(I, 3)
lo, hi = np.percentile(I, [2, 99.5]); i = np.clip((I - lo) / (hi - lo), 0, 1)
ss = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
grass = ss(0.42, 0.62, i)[..., None]
asphalt = np.array([70, 73, 76])[None, None] + (i[..., None] * 90)
rng = np.random.default_rng(1)
lowf = nd.gaussian_filter(rng.standard_normal((NY, NX)), 25); lowf /= np.abs(lowf).max()
green = np.stack([98 + 34 * i + 12 * lowf, 122 + 26 * i + 8 * lowf, 66 + 18 * i - 4 * lowf], -1)
col = asphalt * (1 - grass) + green * grass
forest_floor = np.array([62, 88, 50])
col = np.where(veg[..., None], forest_floor * (0.85 + 0.3 * i[..., None]), col)
wclass = (nd.uniform_filter((~c).astype(float), 7) > 0.7) & ~bm & (ndsm < 1)
wclass = nd.binary_opening(wclass, np.ones((3, 3))); wclass = nd.binary_closing(wclass, np.ones((5, 5)))
col = np.where(wclass[..., None], np.array([70, 105, 125]), col)
col = np.where(bm[..., None], np.array([95, 95, 95]), col)
# micro relief from 1 m DTM
gy, gx = np.gradient(dtm); shade = 1 + np.clip(-(gx * 0.7 - gy * 0.7) * 0.9, -0.25, 0.25)
col = np.clip(col * shade[..., None], 0, 255).astype(np.uint8)
Image.fromarray(col).resize((4096, 2048), Image.LANCZOS).save('out/lidar/ground.jpg', quality=86)
meta = dict(frame='SWEREF99 TM, x = E - 390000, z = 6216250 - N', E0=E0, N1=N1, XC=XC, NC=NC, nx=NX, ny=NY,
            dtm=dict(res=2, nx=NX // 2, ny=NY // 2, base=dtm0, scale=0.01), ndsm=dict(res=1, scale=0.12),
            trees=len(tq), footprints=fps,
            source='Laserdata Nedladdning, skog ©Lantmäteriet (CC BY 4.0), scanned 2025, processed')
json.dump(meta, open('out/lidar/meta.json', 'w'), separators=(',', ':'))
print('trees', len(tq), 'footprints', len(fps), 'rect', nrect, 'water %.2f%%' % (100 * wclass.mean()))
