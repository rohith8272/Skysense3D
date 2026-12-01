import numpy as np
from scipy import ndimage as nd
from PIL import Image
g = np.load('work/grids.npz'); f = np.load('work/filled.npz')
dsm, dtm, ndsm = f['dsm'].astype(np.float64), f['dtm'], f['ndsm']
nv = nd.uniform_filter(g['n_veg'].astype(np.float32), 3); nm = nd.uniform_filter(g['n_multi'].astype(np.float32), 3)
ratio = np.where(nv > 0.05, nm / np.maximum(nv, 1e-3), 0)
# 3x3 least-squares plane residual RMS
k = np.ones((3, 3)); kx = np.array([[-1, 0, 1]] * 3, float); ky = kx.T
S = nd.correlate(dsm, k) ; S2 = nd.correlate(dsm * dsm, k)
Sx = nd.correlate(dsm, kx); Sy = nd.correlate(dsm, ky)
res = np.sqrt(np.maximum(0, (S2 - S * S / 9 - Sx * Sx / 6 - Sy * Sy / 6) / 9))
grad = np.hypot(Sx, Sy) / 6
planar = res < 0.15 + 0.45 * np.minimum(grad, 1.5)
cand = (ndsm > 2.2) & planar & (ratio < 0.3)
cand = nd.binary_opening(cand, np.ones((2, 2)))
disk = np.hypot(*np.mgrid[-2:3, -2:3]) <= 2.2
cand = nd.binary_closing(cand, disk) & (ndsm > 1.8)   # re-join the two roof halves across the ridge
cand = nd.binary_fill_holes(cand)
lab, n = nd.label(cand)
idx = range(1, n + 1)
area = nd.sum(np.ones_like(lab), lab, idx); mratio = nd.mean(ratio, lab, idx)
pl = nd.mean(planar.astype(float), lab, idx); mh = nd.maximum(ndsm, lab, idx)
keep = np.zeros(n + 1, bool)
keep[1:] = (area >= 14) & (mratio < 0.2) & (pl > 0.7) & (mh > 2.5)
bmask = keep[lab]
lab2, n2 = nd.label(bmask)
print('candidates', n, 'buildings', n2, 'area %.0f m2' % bmask.sum())
np.savez('work/bmask.npz', lab=lab2, ratio=ratio, res=res, planar=planar)
hs = np.array(Image.open('work/hillshade.png').resize((5000, 2500)))
rgb = np.stack([hs] * 3, -1).astype(np.uint8)
rgb[bmask] = (rgb[bmask] * 0.4 + np.array([230, 60, 40]) * 0.6).astype(np.uint8)
tree = (ndsm > 2.5) & ~nd.binary_dilation(bmask, iterations=2)
rgb[tree] = (rgb[tree] * 0.5 + np.array([40, 160, 60]) * 0.5).astype(np.uint8)
Image.fromarray(rgb[1000:2500, 1700:3700]).save('work/detect_village.png')
Image.fromarray(rgb[1500:2100, 2500:3300]).save('work/detect_zoom.png')
