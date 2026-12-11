"""Geneva city-centre location pack from Slop Geneva (MIT, github.com/emmanpi/slop-geneva).

usage: python3 tools/locations/build_geneva.py <path to slop-geneva checkout> [out dir]

Slop Geneva's frame: x = E - 2500000, z = 1118000 - N (LV95), y = height - 372 m, over x -1700..2300, z -3300..1500.
Ours is the same frame shifted to the centre of that 4 x 4.8 km area: X = x - 300, Z = z + 900.
Terrain swissALTI3D (4 m grid, resampled to 2 m), ground the SWISSIMAGE mosaic at 1 m (resampled to fit 4096 px),
buildings at their swissBUILDINGS3D / RegBL heights, the SITG tree inventory, OpenStreetMap roads.
"""
import sys, os, json, struct, math
import numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__))
from common import *

SRC = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/ext/slop-geneva'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '../../locations/geneva')
os.makedirs(OUT, exist_ok=True)
W, H = 4000, 4800
SX, SZ = -300, 900            # their frame -> ours
Y0 = 372.0
NDSM_SCALE = 0.35             # uint8 * 0.35 m: up to 89 m (tallest building 86 m)

s = open(os.path.join(SRC, 'js/geneva-geodata.js')).read()
G = json.loads(s[s.index('= {') + 2:s.rindex('}') + 1])
assert G['meta']['bounds'] == [-1700, -3300, 2300, 1500]
pairs = lambda flat: [[flat[i] + SX, flat[i + 1] + SZ] for i in range(0, len(flat), 2)]

# ---- terrain: ZTR1 grid, 4 m, node (0, 0) at (minX, minZ); resample to our 2 m cells centred on odd metres
b = open(os.path.join(SRC, 'data/geneva-terrain.bin'), 'rb').read()
assert b[:4] == b'ZTR1'
cols, rows = struct.unpack_from('<HH', b, 4); cell, minX, minZ, scale = struct.unpack_from('<ffff', b, 8)
T = np.frombuffer(b, '<i2', cols * rows, 24).reshape(rows, cols).astype(np.float32) * scale
X2, Z2 = np.meshgrid(np.arange(W // 2) * 2 - W / 2 + 1, np.arange(H // 2) * 2 - H / 2 + 1)
dtm = bilinear(T, minX + SX, minZ + SZ, cell, X2, Z2)
dtm_meta = write_dtm(os.path.join(OUT, 'dtm.bin.gz'), dtm + Y0)
X1, Z1 = np.meshgrid(np.arange(W) - W / 2 + 0.5, np.arange(H) - H / 2 + 0.5)
gy1 = bilinear(T, minX + SX, minZ + SZ, cell, X1, Z1)
print('terrain', cols, rows, cell, float(dtm.min() + Y0), float(dtm.max() + Y0))

# ---- facade colours: the 20 archetypes measured on the SITG photomesh; roof colours from the aerial photo below
ARCH = json.load(open(os.path.join(SRC, 'data/geneva-facades.json')))['archetypes']
arch_w = np.cumsum([a['n'] for a in ARCH]); arch_w = arch_w / arch_w[-1]
ortho = cv2.imread(os.path.join(SRC, 'data/geneva-ortho.jpg'))
assert ortho.shape[:2] == (H, W), ortho.shape
import zlib
def facade(bid): return hexc(ARCH[int(np.searchsorted(arch_w, (zlib.crc32(bid.encode()) % 10000) / 10000))]['rgb'], 255)

# ---- buildings: footprints filled at their measured height
g1 = Grid1m(W, H)
ndsm = np.zeros((H, W), np.float32); foot = np.zeros((H, W), np.uint8); one = np.zeros((H, W), np.uint8)
feat_b = []
for bd in G['buildings']:
    rings = [pairs(bd['ring'])] + [pairs(h) for h in bd.get('holes', [])]
    if len(rings[0]) < 3: continue
    a = np.asarray(rings[0]); c0 = max(0, int(a[:, 0].min() + W / 2) - 2); c1 = min(W, int(a[:, 0].max() + W / 2) + 3)
    q0 = max(0, int(a[:, 1].min() + H / 2) - 2); q1 = min(H, int(a[:, 1].max() + H / 2) + 3)
    if c1 <= c0 or q1 <= q0: continue
    sl = (slice(q0, q1), slice(c0, c1))
    g1.fill(one, rings, 1); m = one[sl].astype(bool); one[sl] = 0
    if not m.any(): continue
    foot[sl][m] = 1
    px = ortho[sl][m]; roof = hexc(np.median(px, axis=0)[::-1], 255) if len(px) >= 4 else None      # BGR -> RGB
    h = max(2.5, float(bd['h'] or 0) + float(bd.get('roofHeight') or 0))
    sub = ndsm[sl]; np.maximum(sub, np.where(m, h, 0), out=sub)
    feat_b.append({'id': bd['id'], 'pts': [[r1(x), r1(z)] for x, z in rings[0]],
                   **({'holes': [[[r1(x), r1(z)] for x, z in hh] for hh in rings[1:]]} if len(rings) > 1 else {}),
                   **({'levels': bd['levels']} if bd.get('levels') else {}), 'wall': facade(bd['id']), **({'roof': roof} if roof else {})})
print('buildings', len(feat_b))

# ---- trees: SITG inventory (crown is a diameter)
trees = []
for t in G['trees']:
    h = t.get('h') or 10; d = t.get('crown') or h * 0.55
    x, z = t['x'] + SX, t['z'] + SZ
    if foot[min(H - 1, max(0, int(z + H / 2))), min(W - 1, max(0, int(x + W / 2)))]: continue
    trees.append((x, z, h, max(1.5, d / 2)))
add_tree_domes(ndsm, trees, W, H)
ndsm_meta = write_ndsm(os.path.join(OUT, 'ndsm.bin.gz'), ndsm, NDSM_SCALE)
write_roofbits(os.path.join(OUT, 'roofbits.bin.gz'), foot)
nt = write_trees(os.path.join(OUT, 'trees.bin.gz'), trees, W, H)
print('trees', nt)

# ---- ground: the SWISSIMAGE mosaic covers exactly our area at 1 m; fit it in 4096 px for the GPU
k = 4096 / max(W, H); ortho = cv2.resize(ortho, (round(W * k), round(H * k)), interpolation=cv2.INTER_AREA)
cv2.imwrite(os.path.join(OUT, 'ground.jpg'), ortho, [cv2.IMWRITE_JPEG_QUALITY, 82, cv2.IMWRITE_JPEG_PROGRESSIVE, 1])

# ---- grass mask (2 m): OSM green areas, minus water and buildings
gm = np.zeros((H // 2, W // 2), np.uint8); g2 = Grid1m(W // 2, H // 2)
half = lambda r: [[x / 2, z / 2] for x, z in r]
GREEN = {'garden', 'grass', 'park', 'meadow', 'grassland', 'recreation_ground', 'cemetery'}
for p in G['parks']:
    if p['kind'] in GREEN: g2.fill(gm, [half(pairs(p['ring']))] + [half(pairs(h)) for h in p.get('holes', [])], 1)
for wt in G['water']: g2.fill(gm, [half(pairs(wt['ring']))], 0)
for bd in G['buildings']: g2.fill(gm, [half(pairs(bd['ring']))], 0)
for r in G['roads']:
    pts = np.round((np.array(pairs(r['pts'])) / 2 + [W / 4 - 0.5, H / 4 - 0.5]) * 16).astype(np.int32)
    cv2.polylines(gm, [pts], False, 0, thickness=max(1, int((r.get('width') or 3) / 2)), shift=4)
# and only where the photo is actually green (the Plaine de Plainpalais is a 'park' of gravel)
hsv = cv2.cvtColor(cv2.resize(ortho, (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2HSV)
green = (hsv[:, :, 0] >= 30) & (hsv[:, :, 0] <= 90) & (hsv[:, :, 1] >= 40) & (hsv[:, :, 2] >= 35)
green = cv2.morphologyEx(green.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
gm &= green
write_grass_mask(os.path.join(OUT, 'grass.png'), gm > 0)
print('grass share', float((gm > 0).mean()))

# ---- features: footprints and drivable roads (bridges and tunnels left out of the car traffic)
HW = {'primary': 'primary', 'primary_link': 'primary', 'secondary': 'secondary', 'secondary_link': 'secondary', 'tertiary': 'tertiary',
      'residential': 'residential', 'living_street': 'living_street', 'unclassified': 'unclassified', 'service': 'service'}
feat_r = [{'pts': [[r1(x), r1(z)] for x, z in pairs(r['pts'])], 'highway': HW[r['kind']]} for r in G['roads']
          if r['kind'] in HW and not r.get('tunnel')]
save_json(os.path.join(OUT, 'features.json'), {'buildings': feat_b, 'roads': feat_r})

save_json(os.path.join(OUT, 'meta.json'), {
    'frame': 'LV95, x = E - 2500300, z = 1117100 - N; heights m a.s.l.', 'E0': 2500300, 'N0': 1117100,
    'nx': W, 'ny': H, 'dtm': dtm_meta, 'ndsm': ndsm_meta, 'trees': nt, 'footprints': [],
    'source': 'swisstopo swissALTI3D, SWISSIMAGE, swissBUILDINGS3D; SITG tree inventory; © OpenStreetMap contributors',
    'attribution': [x['attribution'] if x.get('attribution') else x['name'] for x in G['meta']['sources']] + ['© swisstopo SWISSIMAGE', 'Converted from Slop Geneva by emmanpi (MIT)']})
for f in sorted(os.listdir(OUT)): print(f'{os.path.getsize(os.path.join(OUT, f)) / 1e6:7.2f} MB  {f}')
