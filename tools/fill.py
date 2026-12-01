import numpy as np
from scipy import ndimage as nd
from PIL import Image
g = np.load('work/grids.npz'); dtm, dsm = g['dtm'].copy(), g['dsm'].copy()
def fill(a):
    bad = ~np.isfinite(a)
    idx = nd.distance_transform_edt(bad, return_distances=False, return_indices=True)
    out = a[tuple(idx)]
    # smooth only inside the holes so filled areas aren't blocky
    sm = nd.uniform_filter(out, 7)
    out[bad] = sm[bad]
    return out, bad
dtm, dbad = fill(dtm)
dtm = np.where(dbad, nd.gaussian_filter(dtm, 3), dtm)
dsm[~np.isfinite(dsm)] = np.nan
dsm = np.where(np.isfinite(dsm), dsm, dtm)
# DSM: fill isolated empty cells with 3x3 max so roofs aren't speckled
emp = ~np.isfinite(g['dsm'])
mx = nd.maximum_filter(np.where(emp, -1e9, dsm), 3)
dsm = np.where(emp & (mx > -1e8), np.maximum(mx, dtm), dsm)
ndsm = np.clip(dsm - dtm, 0, 60)
np.savez('work/filled.npz', dtm=dtm, dsm=dsm, ndsm=ndsm, dtm_hole=dbad)
print('dtm', dtm.min(), dtm.max(), 'holes %.1f%%' % (100 * dbad.mean()), 'ndsm>2.5: %.1f%%' % (100 * (ndsm > 2.5).mean()))
# hillshade preview
z = dsm; gy, gx = np.gradient(z); sl = np.pi / 2 - np.arctan(np.hypot(gx, gy)); asp = np.arctan2(-gx, gy)
az, alt = np.radians(315), np.radians(45)
hs = np.sin(alt) * np.sin(sl) + np.cos(alt) * np.cos(sl) * np.cos(az - asp)
Image.fromarray((np.clip(hs, 0, 1) * 255).astype(np.uint8)).resize((2500, 1250)).save('work/hillshade.png')
