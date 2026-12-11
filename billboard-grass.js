// billboard-grass.js — camera-facing grass tufts around the takeoff zone (home pad)
// Each tuft is one quad that turns about its vertical axis to face the camera (cylindrical billboard).
// A Lambert material keeps the scene lighting, fog and shadows; the vertex shader adds wind sway.
// The patch follows the home point when the user moves it.

export function initBillboardGrass({ THREE, scene, gy, surface, rw, center, allow }) { // allow(x, z): optional grass mask (cities)
  const qs = new URLSearchParams(location.search);
  if (qs.has('noGrass') || qs.has('noBillboards')) return null;

  const N = +(qs.get('bbGrass') ?? 7000); // tufts
  const R0 = 2.7;                          // keep the pad (ring radius 2.2 m) clear
  const R1 = 42;                           // outer radius of the patch
  const VARIANTS = 4;                      // tuft shapes in the texture atlas

  // ---- texture atlas: 4 tufts side by side, painted on a canvas (alpha = blade shape)
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const CW = 256, cv = document.createElement('canvas'); cv.width = CW * VARIANTS; cv.height = CW;
  const g = cv.getContext('2d');
  for (let v = 0; v < VARIANTS; v++) {
    const r = rng(1234 + v * 97), ox = v * CW, blades = 16 + Math.floor(r() * 10);
    for (let b = 0; b < blades; b++) {
      const bx = ox + CW * (0.3 + r() * 0.4), len = CW * (0.45 + r() * 0.48), lean = (r() - 0.5) * CW * 0.55;
      const tipX = bx + lean, tipY = CW - len, bw = 5 + r() * 6, dry = r() < 0.18;
      const grd = g.createLinearGradient(0, CW, 0, tipY);
      grd.addColorStop(0, dry ? '#4a4a22' : '#24401a'); grd.addColorStop(0.55, dry ? '#9a8f4a' : '#4f7a2a'); grd.addColorStop(1, dry ? '#c9b86a' : '#93b552');
      g.fillStyle = grd; g.beginPath();
      g.moveTo(bx - bw, CW); g.quadraticCurveTo(bx - bw * 0.4 + lean * 0.35, CW - len * 0.55, tipX, tipY);
      g.quadraticCurveTo(bx + bw * 0.4 + lean * 0.35, CW - len * 0.55, bx + bw, CW); g.closePath(); g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.anisotropy = 4;

  // ---- one quad per tuft, base at y = 0, height 1, facing +Z before billboarding
  const geo = new THREE.PlaneGeometry(1, 1, 1, 3).translate(0, 0.5, 0);
  const aVar = new THREE.InstancedBufferAttribute(new Float32Array(N), 1); geo.setAttribute('aVar', aVar);

  const uTime = { value: 0 };
  const mat = new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.45, side: THREE.FrontSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aVar;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_MAP
  vMapUv.x = (vMapUv.x + aVar) / ${VARIANTS.toFixed(1)};
#endif`)
      // light the tufts from above so they read as grass, not as cards
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);\n#ifdef USE_TANGENT\n  vec3 objectTangent = vec3(tangent.xyz);\n#endif')
      // turn the quad about Y towards the camera; instance matrices hold only position and scale
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
#ifdef USE_INSTANCING
  vec3 iPos = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  vec3 toCam = cameraPosition - iPos;
  float ang = atan(toCam.x, toCam.z + 1e-4);
  float h = position.y;
  float sway = sin(uTime * 1.7 + iPos.x * 0.21 + iPos.z * 0.17) * 0.09 + sin(uTime * 2.9 + iPos.x * 0.53 - iPos.z * 0.31) * 0.035;
  float bx = position.x + sway * h * h;
  transformed = vec3(bx * cos(ang), position.y, -bx * sin(ang));
#endif`);
  };
  mat.customProgramCacheKey = () => 'billboard-grass-v1';

  const im = new THREE.InstancedMesh(geo, mat, N);
  im.receiveShadow = true; im.castShadow = false; im.count = 0;
  scene.add(im);

  // ---- placement
  let rwTest = null;
  if (rw) { const { A, u, L } = rw, n = [-u[1], u[0]], hw = 30;
    rwTest = (x, z) => { const dx = x - A[0], dz = z - A[1], a = dx * u[0] + dz * u[1]; return a > -30 && a < L + 30 && Math.abs(dx * n[0] + dz * n[1]) < hw; }; }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  const tints = [[1, 1, 1], [0.92, 1.0, 0.86], [1.06, 1.04, 0.92], [0.86, 0.94, 0.84], [1.1, 1.08, 0.95]];
  let cx = NaN, cz = NaN;

  function build(x0, z0) {
    cx = x0; cz = z0;
    const r = rng(Math.floor(x0 * 13 + z0 * 7) | 0);
    let n = 0, tries = 0;
    // tufts grow in small clumps; clumps thin out towards the edge of the patch
    while (n < N && tries++ < N * 6) {
      const cr = R0 + (R1 - R0) * Math.sqrt(r()), ca = r() * Math.PI * 2;
      const edge = (cr - R0) / (R1 - R0); if (r() < edge * edge * 0.9) continue;
      const ccx = x0 + Math.cos(ca) * cr, ccz = z0 + Math.sin(ca) * cr, k = 3 + Math.floor(r() * 6);
      for (let j = 0; j < k && n < N; j++) {
        const x = ccx + (r() - 0.5) * 2.4, z = ccz + (r() - 0.5) * 2.4;
        if (Math.hypot(x - x0, z - z0) < R0) continue;
        if (rwTest && rwTest(x, z)) continue;
        if (allow && !allow(x, z)) continue;
        const y = gy(x, z); if (surface(x, z) - y > 0.6) continue; // no grass on roofs, under trees or on objects
        const hgt = 0.32 + r() * 0.42 + (1 - edge) * 0.12, wid = hgt * (1.15 + r() * 0.5);
        p.set(x, y - 0.03, z); s.set(wid, hgt, wid); m4.compose(p, q, s); im.setMatrixAt(n, m4);
        const t = tints[Math.floor(r() * tints.length)], b = 0.85 + r() * 0.25; col.setRGB(t[0] * b, t[1] * b, t[2] * b); im.setColorAt(n, col);
        aVar.array[n] = Math.floor(r() * VARIANTS); n++;
      }
    }
    im.count = n; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; aVar.needsUpdate = true;
    im.computeBoundingSphere(); im.computeBoundingBox?.();
  }

  return {
    update(camera, dt) {
      uTime.value += dt;
      const h = center(); if (!h) return;
      if (!(Math.abs(h.x - cx) < 0.5 && Math.abs(h.z - cz) < 0.5)) build(h.x, h.z); // first call and whenever home moves
    },
    get count() { return im.count; },
    mesh: im,
  };
}
