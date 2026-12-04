// grass.js — instanced grass blades near the camera, placed on open ground
// Avoids buildings, trees, and the runway. Uses a spatial grid and camera-proximity
// refresh pattern similar to ez-trees.js. Cells are computed lazily on first view.

export function initGrass({ THREE, scene, gy, nd, NX, NZ, W, H, rw, buildings }) {
  const qs = new URLSearchParams(location.search);
  if (qs.has('noGrass')) return null;

  const NEAR = +(qs.get('grassNear') ?? 100);
  const MAX  = +(qs.get('grassMax')  ?? 16000);
  const CELL = 25;
  const STEP = 1.3;        // metres between blade candidates (~0.6/m²)
  const ND_THRESH = 0.35;  // nDSM threshold (metres) — below = open ground
  const halfW = W / 2, halfH = H / 2, margin = 40;

  // ---- runway rectangle exclusion
  let rwTest = null;
  if (rw) {
    const { A, u, L } = rw;
    const n = [-u[1], u[0]];
    const hw = 28;
    rwTest = (x, z) => {
      const dx = x - A[0], dz = z - A[1];
      const along = dx * u[0] + dz * u[1];
      const across = dx * n[0] + dz * n[1];
      return along > -30 && along < L + 30 && Math.abs(across) < hw;
    };
  }

  // ---- building lookup grid
  const bCell = 40, bGrid = new Map();
  const bKey = (x, z) => Math.floor(x / bCell) + ':' + Math.floor(z / bCell);
  if (buildings) for (const pts of buildings) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    for (let gx = Math.floor(x0 / bCell); gx <= Math.floor(x1 / bCell); gx++)
      for (let gz = Math.floor(z0 / bCell); gz <= Math.floor(z1 / bCell); gz++) {
        const k = gx + ':' + gz;
        (bGrid.get(k) || bGrid.set(k, []).get(k)).push(pts);
      }
  }
  function inPoly(x, z, p) {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[i], b = p[j];
      if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function inAnyBuilding(x, z) {
    const l = bGrid.get(bKey(x, z));
    if (l) for (const p of l) if (inPoly(x, z, p)) return true;
    return false;
  }

  // ---- deterministic hash
  function hash(a, b) {
    let h = (a * 73856093 ^ b * 19349669) | 0;
    h = ((h >>> 16) ^ h) * 0x45d9f3b | 0;
    h = ((h >>> 16) ^ h) * 0x45d9f3b | 0;
    return ((h >>> 16) ^ h) >>> 0;
  }
  const hf = (a, b) => hash(a, b) / 4294967296;

  // ---- lazy cell cache: compute blade positions the first time a cell is needed
  const cellCache = new Map();
  const cellKey = (cx, cz) => cx + ',' + cz;

  function computeCell(cx, cz) {
    const k = cellKey(cx, cz);
    if (cellCache.has(k)) return cellCache.get(k);

    const blades = [];
    const x0 = cx * CELL, z0 = cz * CELL;

    for (let lx = 0; lx < CELL; lx += STEP) {
      for (let lz = 0; lz < CELL; lz += STEP) {
        const ix = (x0 + lx) | 0, iz = (z0 + lz) | 0;
        // jitter
        const wx = x0 + lx + (hf(ix, iz) - 0.5) * STEP * 0.9;
        const wz = z0 + lz + (hf(iz, ix) - 0.5) * STEP * 0.9;

        // bounds
        if (Math.abs(wx) > halfW - margin || Math.abs(wz) > halfH - margin) continue;

        // nDSM: open ground only
        const col = Math.min(NX - 1, Math.max(0, Math.floor(wx + halfW)));
        const row = Math.min(NZ - 1, Math.max(0, Math.floor(wz + halfH)));
        if (nd(col, row) > ND_THRESH) continue;

        // runway
        if (rwTest && rwTest(wx, wz)) continue;

        // building (check sparingly — every other blade)
        if ((col + row) % 3 === 0 && inAnyBuilding(wx, wz)) continue;

        const h1 = hf(col, row);
        const h2 = hf(col + 7777, row + 3333);
        blades.push(wx, wz, 0.12 + h1 * 0.38, h2 * Math.PI * 2, hf(col + 1111, row + 9999));
      }
    }

    const result = blades.length > 0 ? new Float32Array(blades) : null;
    cellCache.set(k, result);
    return result;
  }

  // ---- blade geometry: slim triangle
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    -0.035, 0, 0,  0.035, 0, 0,  0.008, 1, 0.02,
  ]), 3));
  bladeGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([
    0, 0.3, 0.95,  0, 0.3, 0.95,  0, 0.3, 0.95,
  ]), 3));

  // ---- material
  const grassMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });

  // ---- InstancedMesh
  const im = new THREE.InstancedMesh(bladeGeo, grassMat, MAX);
  im.count = 0;
  im.frustumCulled = false;
  scene.add(im);

  const cols = [
    new THREE.Color('#4d7a2a'), new THREE.Color('#5a8033'),
    new THREE.Color('#6b8e3a'), new THREE.Color('#4a6e28'),
    new THREE.Color('#7a9a44'), new THREE.Color('#3d6420'),
    new THREE.Color('#668b30'), new THREE.Color('#557a28'),
  ];

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let lastPos = new THREE.Vector3(1e9, 0, 0), timer = 0;

  function refresh(cam) {
    const cx = cam.x, cz = cam.z;
    const dy = Math.max(0, cam.y - gy(cx, cz) - 5);
    const R = Math.sqrt(Math.max(0, NEAR * NEAR - dy * dy));

    let count = 0;

    for (let gx = Math.floor((cx - R) / CELL); gx <= Math.floor((cx + R) / CELL); gx++) {
      for (let gz = Math.floor((cz - R) / CELL); gz <= Math.floor((cz + R) / CELL); gz++) {
        const data = computeCell(gx, gz);
        if (!data) continue;

        for (let i = 0; i < data.length && count < MAX; i += 5) {
          const bx = data[i], bz = data[i + 1], bh = data[i + 2], brot = data[i + 3], cmix = data[i + 4];

          const d2 = (bx - cx) ** 2 + (bz - cz) ** 2;
          if (d2 > R * R) continue;

          // Height fade near edge
          const dist = Math.sqrt(d2);
          const fade = dist > R * 0.65 ? 1 - (dist - R * 0.65) / (R * 0.35) : 1;

          p.set(bx, gy(bx, bz), bz);
          q.setFromAxisAngle(up, brot);
          s.set(1, bh * fade, 1);
          m4.compose(p, q, s);
          im.setMatrixAt(count, m4);

          const ci = Math.floor(cmix * cols.length) % cols.length;
          im.setColorAt(count, cols[ci].clone().multiplyScalar(0.82 + cmix * 0.3));
          count++;
        }
      }
    }

    im.count = count;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  return {
    update(camera, dt) {
      timer -= dt;
      if (timer > 0) return;
      timer = 0.5;
      const c = camera.position;
      if (Math.hypot(c.x - lastPos.x, c.y - lastPos.y, c.z - lastPos.z) < NEAR * 0.08) return;
      lastPos.copy(c);
      refresh(c);
    },
    get count() { return im.count; },
  };
}
