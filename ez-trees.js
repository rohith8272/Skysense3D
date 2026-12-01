// ez-trees.js — detailed trees near the camera, made with EZ-Tree (Dan Greenheck, MIT licence, https://www.eztree.dev).
// The scene has tens of thousands of laser-scanned tree crowns. Far away they stay as light low-poly instances;
// the ones within NEAR metres of the camera are swapped for instanced EZ-Tree models with real branches, bark and leaves,
// scaled to the measured height and crown radius of each tree.
import { Tree } from './vendor/ez-tree/ez-tree.es.js';

export function initEzTrees({ THREE, scene, groups, gy, near = 220, max = 520 }) {
  const qs = new URLSearchParams(location.search);
  if (qs.has('simpleTrees')) return null;
  near = +(qs.get('treeNear') ?? near); max = +(qs.get('treeMax') ?? max);

  // ---- variants: a few presets per kind, lightened (fewer radial segments and sections) since many are drawn at once
  const KINDS = {
    con: [['Pine Small', 0, 13], ['Pine Medium', 11, 21], ['Pine Large', 18, 99], ['Pine Medium', 0, 99]],
    bro: [['Aspen Small', 0, 9], ['Oak Small', 0, 10], ['Oak Medium', 8, 99], ['Aspen Medium', 8, 99], ['Ash Medium', 10, 99], ['Aspen Large', 14, 99]],
  };
  function makeVariant(name, seed) {
    const t = new Tree(); t.loadPreset(name);
    const o = t.options; o.seed = seed;
    if (o.leaves.type === 'aspen') o.leaves.type = 'ash'; // the aspen leaf texture is autumn yellow; keep the birch-like bark with green leaves
    for (const k in o.branch.segments) o.branch.segments[k] = Math.max(3, Math.min(o.branch.segments[k], [7, 5, 3, 3][k] ?? 3));
    for (const k in o.branch.sections) o.branch.sections[k] = Math.max(3, Math.round(o.branch.sections[k] * 0.7));
    t.generate();
    const bb = new THREE.Box3().setFromObject(t), H0 = bb.max.y - Math.min(0, bb.min.y);
    const lb = new THREE.Box3().setFromBufferAttribute(t.leavesMesh.geometry.attributes.position), R0 = Math.max(lb.max.x - lb.min.x, lb.max.z - lb.min.z) / 2 || H0 * 0.3;
    const src = t.leavesMesh.material;
    // the library's leaf material bends vertices for wind without instancing support, so instanced leaves get a plain copy
    const leafMat = new THREE.MeshLambertMaterial({ map: src.map, color: src.color, side: THREE.DoubleSide, alphaTest: src.alphaTest, dithering: true });
    const mk = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, max); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
    return { name, H0, R0, branches: mk(t.branchesMesh.geometry, t.branchesMesh.material), leaves: mk(t.leavesMesh.geometry, leafMat), tris: t.triangleCount, used: 0 };
  }
  const variants = {};
  for (const [kind, list] of Object.entries(KINDS)) variants[kind] = list.map(([name, h0, h1], i) => Object.assign(makeVariant(name, 1000 + i * 137), { h0, h1 }));

  // ---- all trees with a spatial grid
  const trees = [], CELL = 50, grid = new Map(), key = (cx, cz) => cx + ',' + cz;
  const hash = i => { let x = (i + 1) * 2654435761 >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return x / 4294967296; };
  groups.forEach(({ im, list, kind }) => {
    if (!im) return; const orig = im.instanceMatrix.array.slice();
    list.forEach(([x, z, h, r], idx) => {
      const id = trees.length, rnd = hash(id), cands = variants[kind].filter(v => h >= v.h0 && h < v.h1), v = cands[Math.floor(rnd * cands.length)] || variants[kind][0];
      trees.push({ x, z, h, r, im, idx, orig, v, rot: hash(id + 7e5) * Math.PI * 2 });
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL)); (grid.get(k) || grid.set(k, []).get(k)).push(id);
    });
  });
  const zero = new THREE.Matrix4().makeScale(0, 0, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let shown = new Set(), lastPos = new THREE.Vector3(1e9, 0, 0), timer = 0;

  function refresh(cam) {
    const cx = cam.x, cz = cam.z, dy = Math.max(0, cam.y - gy(cx, cz) - 15), R = Math.sqrt(Math.max(0, near * near - dy * dy)), ids = [];
    for (let gx = Math.floor((cx - R) / CELL); gx <= Math.floor((cx + R) / CELL); gx++) for (let gz = Math.floor((cz - R) / CELL); gz <= Math.floor((cz + R) / CELL); gz++) {
      const l = grid.get(key(gx, gz)); if (l) for (const id of l) { const t = trees[id], d = (t.x - cx) ** 2 + (t.z - cz) ** 2; if (d < R * R) ids.push([d, id]); }
    }
    ids.sort((a, b) => a[0] - b[0]); if (ids.length > max) ids.length = max;
    const next = new Set(ids.map(e => e[1])), dirty = new Set();
    for (const id of shown) if (!next.has(id)) { const t = trees[id]; t.im.instanceMatrix.array.set(t.orig.subarray(t.idx * 16, t.idx * 16 + 16), t.idx * 16); dirty.add(t.im); }
    for (const id of next) if (!shown.has(id)) { const t = trees[id]; t.im.setMatrixAt(t.idx, zero); dirty.add(t.im); }
    for (const im of dirty) im.instanceMatrix.needsUpdate = true;
    shown = next;
    for (const list of Object.values(variants)) for (const v of list) v.used = 0;
    for (const [, id] of ids) {
      const t = trees[id], v = t.v; if (v.used >= max) continue;
      const sv = t.h / v.H0, sh = THREE.MathUtils.clamp(Math.max(1.4, t.r * 1.1) / v.R0, sv * 0.55, sv * 1.5);
      p.set(t.x, gy(t.x, t.z) - 0.3, t.z); q.setFromAxisAngle(up, t.rot); s.set(sh, sv, sh); m4.compose(p, q, s);
      v.branches.setMatrixAt(v.used, m4); v.leaves.setMatrixAt(v.used, m4); v.used++;
    }
    for (const list of Object.values(variants)) for (const v of list) { v.branches.count = v.leaves.count = v.used; v.branches.instanceMatrix.needsUpdate = v.leaves.instanceMatrix.needsUpdate = true; }
  }

  const cap = max;
  return {
    variants,
    setRange(n, m) { near = n; max = Math.min(cap, m); lastPos.set(1e9, 0, 0); timer = 0; }, // e.g. lighter settings in VR
    get range() { return { near, max, cap }; },
    get shown() { return shown.size; },
    triangles() { let n = 0; for (const list of Object.values(variants)) for (const v of list) n += v.used * v.tris; return n; },
    update(camera, dt) { // re-pick the detailed trees when the camera has moved
      timer -= dt; if (timer > 0) return; timer = 0.35;
      const c = camera.position; if (Math.hypot(c.x - lastPos.x, c.y - lastPos.y, c.z - lastPos.z) < near * 0.12) return;
      lastPos.copy(c); refresh(c);
    },
  };
}
