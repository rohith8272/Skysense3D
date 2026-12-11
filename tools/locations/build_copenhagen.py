"""Copenhagen (Søerne / inner Nørrebro) location pack from Copenhagen Twin (MIT, github.com/martincollignon/copenhagen-twin).

usage: python3 tools/locations/build_copenhagen.py <path to copenhagen-twin checkout> [out dir]

Local frame = Copenhagen Twin's: x = E - 723900, z = 6176500 - N (EPSG:25832), centred on Nørre Søgade 37, 1.5 x 1.5 km.
Heights: DHM terrain; LoD2.2 roofs (roofer, from DHM Punktsky) rasterised into the nDSM, so the engine fits the same
gable/hip roofs it fits from Lantmäteriet LiDAR at Ljungbyhed. Ground image painted from the municipal surface,
sidewalk, park and lawn layers, GeoDanmark/OSM roads and the lakes.
"""
import sys, os, json, base64, struct, math, collections
import numpy as np, cv2, cairocffi as cairo
from shapely.geometry import Polygon
sys.path.insert(0, os.path.dirname(__file__))
from common import *

SRC = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/ext/copenhagen-twin'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '../../locations/copenhagen')
os.makedirs(OUT, exist_ok=True)
D = os.path.join(SRC, 'data')
W = H = 1500
Y0 = 6.84                    # local y = DVR90 - 6.84
NDSM_SCALE = 0.25            # uint8 * 0.25 m: up to 63.75 m (tallest building 61 m)
TEX = 3072                   # ground image px (0.49 m/px)

geo = json.load(open(os.path.join(D, 'cph-geodata.json')))
ter = json.load(open(os.path.join(D, 'cph-terrain.json')))
srf = json.load(open(os.path.join(D, 'cph-surfaces.json')))
veg = json.load(open(os.path.join(D, 'cph-vegetation.json')))
pairs = lambda flat: [[flat[i], flat[i + 1]] for i in range(0, len(flat), 2)]

# ---- terrain: their grid is 770 x 770 cells of 2 m over [-770, 770], cell centres on odd metres like ours
raw = np.frombuffer(base64.b64decode(ter['data']), dtype='<i2').reshape(ter['height'], ter['width']).astype(np.float32) / 100
off = int((ter['bbox'][2] - W / 2) / ter['cell'])   # 10 cells
dtm_local = raw[off:off + H // 2, off:off + W // 2]
assert dtm_local.shape == (H // 2, W // 2)
dtm_meta = write_dtm(os.path.join(OUT, 'dtm.bin.gz'), dtm_local + Y0)
X1, Z1 = np.meshgrid(np.arange(W) - W / 2 + 0.5, np.arange(H) - H / 2 + 0.5)
gy1 = bilinear(dtm_local, -W / 2 + 1, -H / 2 + 1, 2.0, X1, Z1)      # ground at every 1 m cell centre (local y)
print('terrain', dtm_local.min(), dtm_local.max())

# ---- LoD2 roofs
idx = json.load(open(os.path.join(D, 'lod2', 'index.json')))
tiles = {}
def lod2(bid):
    e = idx['buildings'].get(bid)
    if not e or e.get('conf') != 'measured' or 'offset' not in e: return None
    if e['tile'] not in tiles: tiles[e['tile']] = open(os.path.join(D, 'lod2', e['tile'] + '.bin'), 'rb').read()
    b = tiles[e['tile']][e['offset']:e['offset'] + e['length']]
    ox, oy, oz = struct.unpack_from('<fff', b, 0); nV, nT, nE = struct.unpack_from('<HHH', b, 12); o = 18
    pos = np.frombuffer(b, '<i2', 3 * nV, o).reshape(nV, 3) / 100 + [ox, oy, oz]; o += 6 * nV
    tri = np.frombuffer(b, '<u2', 3 * nT, o).reshape(nT, 3); o += 6 * nT
    kind = np.frombuffer(b, 'u1', nT, o)
    return pos[tri[kind == 0]]                                    # roof triangles only, (n, 3, 3)

g1 = Grid1m(W, H)
dsm = np.full((H, W), -1e9, np.float32)
foot = np.zeros((H, W), np.uint8)
feat_b = []; n_lod2 = n_gable = n_flat = 0
one = np.zeros((H, W), np.uint8); tmp = np.full((H, W), -1e9, np.float32)   # scratch grids, cleared after each building
for b in geo['buildings']:
    rings = [pairs(b['ring'])] + [pairs(h) for h in b.get('holes', [])]
    g1.fill(foot, rings, 1)
    a = np.asarray(rings[0]); c0 = max(0, int(a[:, 0].min() + W / 2) - 2); c1 = min(W, int(a[:, 0].max() + W / 2) + 3)
    q0 = max(0, int(a[:, 1].min() + H / 2) - 2); q1 = min(H, int(a[:, 1].max() + H / 2) + 3)
    sl = (slice(q0, q1), slice(c0, c1))
    g1.fill(one, rings, 1); m = one[sl].astype(bool); one[sl] = 0
    if not m.any(): continue
    tris = lod2(b['id'])
    if tris is not None and len(tris):
        raster_triangles_max(tmp, tris, W, H)
        part = tmp[sl].copy()
        tb = tris.reshape(-1, 3); tmp[max(0, int(tb[:, 2].min() + H / 2) - 1):int(tb[:, 2].max() + H / 2) + 2,
                                     max(0, int(tb[:, 0].min() + W / 2) - 1):int(tb[:, 0].max() + W / 2) + 2] = -1e9
        part = np.where(part > -1e8, part, b['eave'])               # cells the mesh misses: eave
        n_lod2 += 1
    elif b['roof'] == 'pitched' and b['ridge'] - b['eave'] > 1.2:
        # no LoD2 record: a gable along the long axis of the minimum rectangle, eave to ridge
        rr = Polygon(rings[0]).minimum_rotated_rectangle.exterior.coords[:4]
        e0 = np.subtract(rr[1], rr[0]); e1 = np.subtract(rr[2], rr[1])
        lng, sht = (e0, e1) if np.hypot(*e0) >= np.hypot(*e1) else (e1, e0)
        half = np.hypot(*sht) / 2; n = np.array(sht) / (2 * half); cen = np.mean(rr, axis=0)
        Xs, Zs = X1[sl], Z1[sl]; v = np.abs((Xs - cen[0]) * n[0] + (Zs - cen[1]) * n[1]) / half
        part = b['ridge'] - (b['ridge'] - b['eave']) * np.clip(v, 0, 1); n_gable += 1
    else:
        part = np.full(m.shape, b['eave'], np.float32); n_flat += 1
    sub = dsm[sl]; np.maximum(sub, np.where(m, part, -1e9), out=sub)
    lv = b.get('storeys'); ob = b.get('observed') or {}
    seen = [w['tone'] for w in ob.get('walls', []) if w.get('tone') and str(w.get('conf', '')).startswith('observed')] or \
           [w['tone'] for w in ob.get('walls', []) if w.get('tone')]
    wall = np.median(np.array(seen), axis=0) if seen else (b.get('facade') or {}).get('tone')     # measured from Skråfoto
    roof = (ob.get('roof') or {}).get('tone')
    feat_b.append({'id': b['id'], 'pts': [[r1(x), r1(z)] for x, z in rings[0]], **({'holes': [[[r1(x), r1(z)] for x, z in h] for h in rings[1:]]} if len(rings) > 1 else {}),
                   **({'levels': lv} if lv else {}), **({'wall': hexc(wall)} if wall is not None else {}), **({'roof': hexc(roof)} if roof else {})})
print(f'buildings {len(feat_b)}: LoD2 {n_lod2}, synthetic gable {n_gable}, flat {n_flat}')
ndsm = np.where(foot > 0, np.maximum(dsm - gy1, 0), 0).astype(np.float32)

# ---- trees: the municipal register, plus canopy patches (DHM class 5) with no registered tree in them (park trees)
trees = []
for t in geo['points']['trees']:
    h = t.get('height') or 10; r = (t.get('crown') or h * 0.5) / 2
    trees.append((t['x'], t['z'], h, max(1.5, r)))
reg = np.array([[t[0], t[1]] for t in trees])
cell = collections.defaultdict(list)
for i, (x, z) in enumerate(reg): cell[(int(x // 10), int(z // 10))].append(i)
def near_reg(x, z, d):
    for i in range(int((x - d) // 10), int((x + d) // 10) + 1):
        for j in range(int((z - d) // 10), int((z + d) // 10) + 1):
            for k in cell.get((i, j), ()):
                if (reg[k, 0] - x) ** 2 + (reg[k, 1] - z) ** 2 < d * d: return True
    return False
added = 0
for c in veg['canopy']:
    p = Polygon(pairs(c['ring']))
    if p.area < 12 or not p.is_valid: continue
    # big canopy patches hold several crowns: one tree per ~60 m2
    n = max(1, int(round(p.area / 60)))
    minx, minz, maxx, maxz = p.bounds; rng = np.random.default_rng(int(abs(minx * 7 + minz * 13)))
    pts = []; tries = 0
    while len(pts) < n and tries < n * 30:
        tries += 1; x, z = rng.uniform(minx, maxx), rng.uniform(minz, maxz)
        if p.contains(__import__('shapely').geometry.Point(x, z)) and all((x - a) ** 2 + (z - b) ** 2 > 16 for a, b in pts): pts.append((x, z))
    r = min(6, math.sqrt(p.area / n / math.pi) * 1.1)
    for x, z in pts:
        if near_reg(x, z, 3.5) or foot[min(H - 1, int(z + H / 2)), min(W - 1, int(x + W / 2))]: continue
        trees.append((x, z, min(22, 3.2 * r + 4), max(1.6, r))); added += 1
print(f'trees: {len(geo["points"]["trees"])} registered + {added} from canopy')
add_tree_domes(ndsm, trees, W, H)
ndsm_meta = write_ndsm(os.path.join(OUT, 'ndsm.bin.gz'), ndsm, NDSM_SCALE)
write_roofbits(os.path.join(OUT, 'roofbits.bin.gz'), foot)
nt = write_trees(os.path.join(OUT, 'trees.bin.gz'), trees, W, H)

# ---- ground image, painted with cairo (antialiased) at 0.49 m/px
S = TEX / W
surf = cairo.ImageSurface(cairo.FORMAT_RGB24, TEX, TEX); ctx = cairo.Context(surf)
ctx.scale(S, S); ctx.translate(W / 2, H / 2)
def rgb(h): h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
def poly(rings, col, a=1.0):
    ctx.new_path(); ctx.set_fill_rule(cairo.FILL_RULE_EVEN_ODD)
    for r in rings:
        if len(r) < 3: continue
        ctx.move_to(*r[0]); [ctx.line_to(*p) for p in r[1:]]; ctx.close_path()
    ctx.set_source_rgba(*rgb(col), a); ctx.fill()
def line(pts, col, w, a=1.0):
    ctx.new_path(); ctx.move_to(*pts[0]); [ctx.line_to(*p) for p in pts[1:]]
    ctx.set_source_rgba(*rgb(col), a); ctx.set_line_width(w); ctx.set_line_cap(cairo.LINE_CAP_ROUND); ctx.set_line_join(cairo.LINE_JOIN_ROUND); ctx.stroke()
poly([[[-W, -H], [W, -H], [W, H], [-W, H]]], '#8f8b83')                                   # yards, courtyards, paving
for p in geo['parks']: poly([pairs(p['ring'])], '#6e8a4c')
CLS = {'kbh_fortov': '#a9a69f', 'raadhus': '#b3a796', 'asphalt_road': '#55575b', 'asphalt_cycle': '#5d5957', 'cobbles': '#7f7b74',
       'setts': '#8b867e', 'gravel': '#b7aa8c', 'grass': '#6f8f4b', 'other': '#9b978f'}
RW = {'secondary': ('#54565a', None), 'residential': ('#58595d', None), 'service': ('#5f6064', None), 'cycleway': ('#5e5a58', 2.2), 'footway': ('#a3a099', 2.0)}
for r in sorted(geo['roads'], key=lambda r: ['footway', 'cycleway', 'service', 'residential', 'secondary'].index(r['class'])):
    col, w = RW[r['class']]; line(pairs(r['pts']), col, w or max(4, r.get('width') or 6))
for s in geo['sidewalks']: poly([pairs(s['ring'])], '#a7a49d')
for c in geo.get('cycleTracks', []): line(pairs(c['pts']), '#5e5a58', c.get('width') or 2.2)
for s in srf['surfaces']: poly([pairs(s['ring'])], CLS.get(s['cls'], '#9b978f'))
for v in veg['surfaces']: poly([pairs(v['ring'])], '#6c8c48' if v.get('kind') == 'lawn' else '#5f7d3f')
for c in veg['canopy']: poly([pairs(c['ring'])], '#4d6635', 0.55)                         # shade under crowns
MK = {'white': '#e6e4dc', 'crossing': '#e6e4dc', 'yellow': '#d8b43a', 'bluecycle': '#3f6fb0', 'red': '#a8473b'}
for m in srf['markings']: poly([pairs(m['ring'])], MK.get(m['kind'], '#dcdad2'), 0.9)
for wt in geo['water']: poly([pairs(wt['ring'])], '#3c5966')
lakes = json.load(open(os.path.join(D, 'cph-lakes.json')))
for wt in lakes['lakes'] + lakes['ponds']: poly([pairs(wt['ring'])], '#3c5966')                # the Søerne basins and ponds
for br in lakes['bridges']: poly([pairs(br['ring'])], '#8d8a84')                                 # Dronning Louises Bro deck
for b in geo['buildings']: poly([pairs(b['ring'])] + [pairs(h) for h in b.get('holes', [])], '#6b6a68')   # under the eaves
surf.flush()
img = np.ndarray((TEX, TEX, 4), np.uint8, surf.get_data())[:, :, :3].copy()                # BGRX -> BGR
# texture: fine grain and a little large-scale variation so the flat colours read as ground
rng = np.random.default_rng(7)
fine = rng.integers(-9, 10, (TEX, TEX), dtype=np.int16)
coarse = cv2.resize(rng.integers(-10, 11, (TEX // 64, TEX // 64)).astype(np.float32), (TEX, TEX), interpolation=cv2.INTER_CUBIC).astype(np.int16)
img = np.clip(img.astype(np.int16) + (fine + coarse)[:, :, None], 0, 255).astype(np.uint8)
img = cv2.GaussianBlur(img, (3, 3), 0.6)
cv2.imwrite(os.path.join(OUT, 'ground.jpg'), img, [cv2.IMWRITE_JPEG_QUALITY, 84, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])

# ---- grass mask (2 m): parks, lawns and grass surfaces, minus water, buildings and paths
gm = np.zeros((H // 2, W // 2), np.uint8); g2 = Grid1m(W // 2, H // 2)
half = lambda r: [[x / 2, z / 2] for x, z in r]
for p in geo['parks']: g2.fill(gm, [half(pairs(p['ring']))], 1)
for v in veg['surfaces']:
    if v.get('kind') == 'lawn' or v.get('cls') == 'grass': g2.fill(gm, [half(pairs(v['ring']))], 1)
for s in srf['surfaces']:
    if s['cls'] == 'grass': g2.fill(gm, [half(pairs(s['ring']))], 1)
for wt in geo['water'] + lakes['lakes'] + lakes['ponds']: g2.fill(gm, [half(pairs(wt['ring']))], 0)
for b in geo['buildings']: g2.fill(gm, [half(pairs(b['ring']))], 0)
for r in geo['roads']:
    pts = np.round((np.array(pairs(r["pts"])) / 2 + [W / 4 - 0.5, H / 4 - 0.5]) * 16).astype(np.int32)
    cv2.polylines(gm, [pts], False, 0, thickness=max(1, int((r.get('width') or 3) / 2)), shift=4)
write_grass_mask(os.path.join(OUT, 'grass.png'), gm > 0)

# ---- features: footprints (the engine fits roofs from the nDSM) and drivable roads for traffic
HW = {'secondary': 'secondary', 'residential': 'residential', 'service': 'service'}
feat_r = [{'pts': [[r1(x), r1(z)] for x, z in pairs(r['pts'])], 'highway': HW[r['class']]} for r in geo['roads'] if r['class'] in HW]
save_json(os.path.join(OUT, 'features.json'), {'buildings': feat_b, 'roads': feat_r})

attribution = geo['attribution'] + [veg['attribution'][0] if isinstance(veg['attribution'], list) else veg['attribution'],
                                    'Converted from Copenhagen Twin by Martin Collignon (MIT)']
save_json(os.path.join(OUT, 'meta.json'), {
    'frame': 'EPSG:25832, x = E - 723900, z = 6176500 - N; heights DVR90', 'E0': 723900, 'N0': 6176500,
    'nx': W, 'ny': H, 'dtm': dtm_meta, 'ndsm': ndsm_meta, 'trees': nt, 'footprints': [],
    'source': 'GeoDanmark / BBR / DHM (Klimadatastyrelsen), Københavns Kommune open data, © OpenStreetMap contributors', 'attribution': attribution})
for f in sorted(os.listdir(OUT)): print(f'{os.path.getsize(os.path.join(OUT, f)) / 1e6:7.2f} MB  {f}')
