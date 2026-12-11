// grass.js — procedural instanced grass with vertex-shader wind animation
// Places blades on open ground near the camera, avoiding buildings, trees, runway.
// Uses custom ShaderMaterial for natural sway and colour gradients.

export function initGrass({ THREE, scene, gy, nd, NX, NZ, W, H, rw, buildings, roads, allow }) { // allow(x, z): optional grass mask (cities)
  const qs = new URLSearchParams(location.search);
  if (qs.has('noGrass')) return null;

  const NEAR   = +(qs.get('grassNear') ?? 90);
  const MAX    = +(qs.get('grassMax')  ?? 24000);
  const CELL   = 20;
  const STEP   = 1.1;
  const ND_THR = 0.3;
  const halfW  = W / 2, halfH = H / 2, margin = 35;

  // ---- runway exclusion
  let rwTest = null;
  if (rw) {
    const { A, u, L } = rw, n = [-u[1], u[0]], hw = 28;
    rwTest = (x, z) => {
      const dx = x - A[0], dz = z - A[1];
      return dx * u[0] + dz * u[1] > -30 && dx * u[0] + dz * u[1] < L + 30 && Math.abs(dx * n[0] + dz * n[1]) < hw;
    };
  }

  // ---- building lookup
  const bCell = 40, bGrid = new Map();
  const bKey = (x, z) => Math.floor(x / bCell) + ':' + Math.floor(z / bCell);
  if (buildings) for (const pts of buildings) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    for (let gx = Math.floor(x0 / bCell); gx <= Math.floor(x1 / bCell); gx++)
      for (let gz = Math.floor(z0 / bCell); gz <= Math.floor(z1 / bCell); gz++)
        (bGrid.get(gx + ':' + gz) || bGrid.set(gx + ':' + gz, []).get(gx + ':' + gz)).push(pts);
  }
  function inPoly(x, z, p) {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[i], b = p[j];
      if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function inBuilding(x, z) {
    const l = bGrid.get(bKey(x, z));
    if (l) for (const p of l) if (inPoly(x, z, p)) return true;
    return false;
  }

  // ---- road exclusion: spatial grid of road segments for fast proximity test
  const rCell = 20, rGrid = new Map();
  const rKey = (x, z) => Math.floor(x / rCell) + ':' + Math.floor(z / rCell);
  const roadWidths = { trunk: 5, primary: 4.5, secondary: 4, tertiary: 3.5, unclassified: 3, residential: 2.8, living_street: 2.5 };
  if (roads) for (const r of roads) {
    const hw = (roadWidths[r.hw] || 3) + 1; // extra margin
    for (let si = 0; si < r.d.length - 1; si++) {
      const a = r.d[si], b = r.d[si + 1];
      const x0 = Math.min(a[0], b[0]) - hw, x1 = Math.max(a[0], b[0]) + hw;
      const z0 = Math.min(a[1], b[1]) - hw, z1 = Math.max(a[1], b[1]) + hw;
      const seg = { ax: a[0], az: a[1], bx: b[0], bz: b[1], hw };
      for (let gx = Math.floor(x0 / rCell); gx <= Math.floor(x1 / rCell); gx++)
        for (let gz = Math.floor(z0 / rCell); gz <= Math.floor(z1 / rCell); gz++)
          (rGrid.get(gx + ':' + gz) || rGrid.set(gx + ':' + gz, []).get(gx + ':' + gz)).push(seg);
    }
  }
  function onRoad(x, z) {
    const segs = rGrid.get(rKey(x, z));
    if (!segs) return false;
    for (const s of segs) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, len2 = dx * dx + dz * dz;
      if (len2 < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
      const px = s.ax + t * dx - x, pz = s.az + t * dz - z;
      if (px * px + pz * pz < s.hw * s.hw) return true;
    }
    return false;
  }

  // ---- hash
  function hash(a, b) {
    let h = (a * 73856093 ^ b * 19349669) | 0;
    h = ((h >>> 16) ^ h) * 0x45d9f3b | 0;
    h = ((h >>> 16) ^ h) * 0x45d9f3b | 0;
    return ((h >>> 16) ^ h) >>> 0;
  }
  const hf = (a, b) => hash(a, b) / 4294967296;

  // ---- blade geometry: a curved quad with 4 segments (5 rows of 2 verts = 10 verts)
  const SEGS = 4;
  const bladeVerts = [], bladeUvs = [], bladeIdx = [];
  for (let i = 0; i <= SEGS; i++) {
    const t = i / SEGS;
    const w = 0.045 * (1 - t * 0.85); // blade narrows toward tip
    bladeVerts.push(-w, t, 0,  w, t, 0);
    bladeUvs.push(0, t,  1, t);
  }
  for (let i = 0; i < SEGS; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    bladeIdx.push(a, c, b,  b, c, d);
  }

  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute(bladeVerts, 3));
  bladeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bladeUvs, 2));
  bladeGeo.setIndex(bladeIdx);
  bladeGeo.computeVertexNormals();

  // ---- shader material with wind animation
  const grassMat = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      fogColor: { value: scene.fog ? scene.fog.color : new THREE.Color(0xc8d6e5) },
      fogNear: { value: scene.fog ? scene.fog.near : 800 },
      fogFar: { value: scene.fog ? scene.fog.far : 4000 },
      sunDir: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() },
    },
    vertexShader: /* glsl */ `
      uniform float time;
      // instanceColor is declared by three.js when the mesh has instance colours (USE_INSTANCING_COLOR)
      varying vec3 vColor;
      varying float vFogDepth;
      varying float vHeight;
      varying vec3 vNormal;
      varying vec3 vWorldPos;

      void main() {
        #ifdef USE_INSTANCING_COLOR
        vColor = instanceColor;
        #else
        vColor = vec3(0.32, 0.47, 0.17);
        #endif
        vHeight = uv.y; // 0 at base, 1 at tip

        vec4 worldPos = instanceMatrix * vec4(position, 1.0);

        // Wind: multi-frequency sway, quadratic with height
        float windStr = vHeight * vHeight;
        float p1 = worldPos.x * 0.07 + worldPos.z * 0.05 + time * 1.6;
        float p2 = worldPos.x * 0.13 - worldPos.z * 0.08 + time * 2.3;
        float p3 = worldPos.x * 0.03 + worldPos.z * 0.04 + time * 0.7;
        float sway  = sin(p1) * 0.14 + sin(p2) * 0.07 + sin(p3) * 0.05;
        float swayZ = cos(p1 * 0.8 + 1.2) * 0.09 + cos(p3 * 1.1) * 0.04;

        // Gusts
        float gust = sin(time * 0.25 + worldPos.x * 0.015 + worldPos.z * 0.01);
        gust = max(0.0, gust) * gust;
        sway  += gust * sin(p1 * 1.4) * 0.12;
        swayZ += gust * cos(p2 * 0.9) * 0.06;

        worldPos.x += sway * windStr;
        worldPos.z += swayZ * windStr;
        // Slight droop from gravity at the tip
        worldPos.y -= windStr * 0.03;

        vWorldPos = worldPos.xyz;
        vNormal = normalize((instanceMatrix * vec4(normal, 0.0)).xyz);

        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      uniform vec3 sunDir;
      varying vec3 vColor;
      varying float vFogDepth;
      varying float vHeight;
      varying vec3 vNormal;
      varying vec3 vWorldPos;

      void main() {
        // Subsurface / translucency for grass
        float NdotL = dot(normalize(vNormal), sunDir);
        float wrap = NdotL * 0.5 + 0.5; // wrap lighting
        float subsurface = max(0.0, -NdotL) * 0.3; // back-lit glow

        // Darken base, brighten tips
        float shade = 0.45 + vHeight * 0.55;
        shade *= (wrap * 0.6 + 0.4 + subsurface);

        // Tip highlight — slight yellow-green translucency
        float tip = smoothstep(0.5, 1.0, vHeight);
        vec3 col = vColor * shade + vec3(0.06, 0.10, 0.01) * tip;

        // Ambient occlusion at base
        col *= 0.7 + 0.3 * smoothstep(0.0, 0.3, vHeight);

        // Fog
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        col = mix(col, fogColor, fogFactor);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });

  // ---- InstancedMesh
  const im = new THREE.InstancedMesh(bladeGeo, grassMat, MAX);
  im.count = 0;
  im.frustumCulled = false;
  im.setColorAt(0, new THREE.Color(0.32, 0.47, 0.17)); // create instanceColor now so the first shader compile already has it
  scene.add(im);

  // ---- natural grass colours (linear RGB)
  const palettes = [
    [0.30, 0.48, 0.16], [0.35, 0.50, 0.20], [0.28, 0.43, 0.15],
    [0.38, 0.52, 0.18], [0.32, 0.45, 0.14], [0.25, 0.40, 0.12],
    [0.40, 0.55, 0.22], [0.33, 0.47, 0.17], [0.27, 0.42, 0.13],
    [0.36, 0.53, 0.19], [0.42, 0.56, 0.20], [0.22, 0.38, 0.11],
  ];
  const tmpCol = new THREE.Color();

  // ---- lazy cell cache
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
        const jx = hf(ix, iz) - 0.5, jz = hf(iz + 5555, ix + 3333) - 0.5;
        const wx = x0 + lx + jx * STEP * 0.95;
        const wz = z0 + lz + jz * STEP * 0.95;

        if (Math.abs(wx) > halfW - margin || Math.abs(wz) > halfH - margin) continue;

        const col = Math.min(NX - 1, Math.max(0, Math.floor(wx + halfW)));
        const row = Math.min(NZ - 1, Math.max(0, Math.floor(wz + halfH)));
        if (nd(col, row) > ND_THR) continue;
        if (rwTest && rwTest(wx, wz)) continue;
        if (allow && !allow(wx, wz)) continue;
        if (onRoad(wx, wz)) continue;
        if ((col + row) % 2 === 0 && inBuilding(wx, wz)) continue;

        const h1 = hf(col, row);
        const h2 = hf(col + 7777, row + 3333);
        const h3 = hf(col + 1111, row + 9999);
        const nearTree = nd(col, row) > 0.1 ? 0.12 : 0;
        const bladeH = 0.1 + h1 * 0.4 + nearTree;
        blades.push(wx, wz, bladeH, h2 * Math.PI * 2, h3);
      }
    }

    const result = blades.length > 0 ? new Float32Array(blades) : null;
    cellCache.set(k, result);
    return result;
  }

  // ---- refresh: pick blades near the camera
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  const p = new THREE.Vector3(), s = new THREE.Vector3();
  const euler = new THREE.Euler();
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

          const dist = Math.sqrt(d2);
          const fade = dist > R * 0.55 ? 1 - (dist - R * 0.55) / (R * 0.45) : 1;
          if (fade < 0.05) continue;

          const lean = (cmix - 0.5) * 0.18;
          p.set(bx, gy(bx, bz) - 0.02, bz);
          euler.set(lean, brot, lean * 0.6);
          q.setFromEuler(euler);
          s.set(1 + cmix * 0.25, bh * fade, 1 + cmix * 0.25);
          m4.compose(p, q, s);
          im.setMatrixAt(count, m4);

          const ci = Math.floor(cmix * palettes.length) % palettes.length;
          const c = palettes[ci];
          const bright = 0.88 + cmix * 0.24;
          tmpCol.setRGB(c[0] * bright, c[1] * bright, c[2] * bright);
          im.setColorAt(count, tmpCol);
          count++;
        }
      }
    }

    im.count = count;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  }

  let elapsedTime = 0;

  return {
    update(camera, dt) {
      elapsedTime += dt;
      grassMat.uniforms.time.value = elapsedTime;

      if (scene.fog) {
        grassMat.uniforms.fogColor.value.copy(scene.fog.color);
        grassMat.uniforms.fogNear.value = scene.fog.near;
        grassMat.uniforms.fogFar.value = scene.fog.far;
      }

      timer -= dt;
      if (timer > 0) return;
      timer = 0.45;
      const c = camera.position;
      if (Math.hypot(c.x - lastPos.x, c.y - lastPos.y, c.z - lastPos.z) < NEAR * 0.08) return;
      lastPos.copy(c);
      refresh(c);
    },
    get count() { return im.count; },
  };
}
