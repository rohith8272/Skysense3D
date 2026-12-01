"""Rasterise Lantmäteriet Laserdata (COPC LAZ) into 1 m grids.
Outputs work/grids.npz: dtm, dsm, n_veg (class-1 point count), n_multi (class-1 points with >1 return)."""
import sys, numpy as np, laspy
E0, N0, E1, N1, R = 387500, 6215000, 392500, 6217500, 1.0
nx, ny = int((E1 - E0) / R), int((N1 - N0) / R)
dtm = np.full(nx * ny, np.inf, np.float32); dsm = np.full(nx * ny, -np.inf, np.float32)
n_veg = np.zeros(nx * ny, np.uint16); n_multi = np.zeros(nx * ny, np.uint16)
isum = np.zeros(nx * ny, np.float64); icnt = np.zeros(nx * ny, np.uint16)
for f in sys.argv[1:]:
    with laspy.open(f) as r:
        for ch in r.chunk_iterator(5_000_000):
            x, y, z = np.asarray(ch.x), np.asarray(ch.y), np.asarray(ch.z, np.float32)
            c = np.asarray(ch.classification); nr = np.asarray(ch.number_of_returns)
            ix = ((x - E0) / R).astype(np.int64); iy = ((N1 - y) / R).astype(np.int64)  # row 0 = north
            ok = (ix >= 0) & (ix < nx) & (iy >= 0) & (iy < ny) & (c != 7) & (c != 18)
            idx = iy * nx + ix
            g = ok & ((c == 2) | (c == 9)); np.minimum.at(dtm, idx[g], z[g])
            np.maximum.at(dsm, idx[ok], z[ok])
            v = ok & (c == 1); np.add.at(n_veg, idx[v], 1)
            m = v & (nr > 1); np.add.at(n_multi, idx[m], 1)
            it = np.asarray(ch.intensity, np.float64); last = ok & (np.asarray(ch.return_number) == nr)
            np.add.at(isum, idx[last], it[last]); np.add.at(icnt, idx[last], 1)
            print(f, 'chunk', len(x), flush=True)
np.savez('/home/claude/lidar/work/grids.npz', dtm=dtm.reshape(ny, nx), dsm=dsm.reshape(ny, nx), n_veg=n_veg.reshape(ny, nx), n_multi=n_multi.reshape(ny, nx), inten=(isum / np.maximum(icnt, 1)).reshape(ny, nx).astype(np.float32), icnt=icnt.reshape(ny, nx))
print('done', nx, ny)
