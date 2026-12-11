// drone-sim.js — an introductory UAS operations simulator for Slop Ljungbyhed.
// Flight behaviour and parameter names follow ArduPilot Copter 4.7 (as configured from Mission Planner):
// LOITER-style manual flight, AUTO missions, RTL / SmartRTL / LAND / BRAKE, geofence (FENCE_*), rally points (RALLY_*).
// EASA 'open' category checks (120 m, subcategory distances, VLOS) are drawn on top as a teaching aid.
// The laser-scan surface (ground + roofs + tree crowns) is used for collision and height-above-ground.

// ---------------------------------------------------------------- parameters (ArduPilot Copter 4.7 names, defaults)
export const PARAMS = [
  { n: 'FENCE_ENABLE', g: 'Geofence', def: 0, values: { 0: 'Disabled', 1: 'Enabled' }, d: 'Turns the geofence on or off.' },
  { n: 'FENCE_TYPE', g: 'Geofence', def: 7, bits: { 1: 'Max altitude', 2: 'Circle centred on home', 4: 'Inclusion/exclusion polygons', 8: 'Min altitude' }, d: 'Which fences are checked (add the values: 1+2+4 = 7).' },
  { n: 'FENCE_ACTION', g: 'Geofence', def: 1, values: { 0: 'Report only', 1: 'RTL or Land', 2: 'Always Land', 3: 'SmartRTL or RTL or Land', 4: 'Brake or Land', 5: 'SmartRTL or Land' }, d: 'What the autopilot does on a breach. More than 100 m outside a fence it always lands.' },
  { n: 'FENCE_ALT_MAX', g: 'Geofence', def: 100, unit: 'm', min: 10, max: 1000, d: 'Ceiling, metres above home. In the open category keep it at 120 m above the ground or lower.' },
  { n: 'FENCE_ALT_MIN', g: 'Geofence', def: -10, unit: 'm', min: -100, max: 100, d: 'Floor, metres above home (only with FENCE_TYPE bit 8).' },
  { n: 'FENCE_RADIUS', g: 'Geofence', def: 300, unit: 'm', min: 30, max: 10000, d: 'Radius of the circular fence around home.' },
  { n: 'FENCE_MARGIN', g: 'Geofence', def: 2, unit: 'm', min: 1, max: 10, d: 'Distance the autopilot tries to keep from the fence (used by avoidance and RTL altitude).' },
  { n: 'RALLY_LIMIT_KM', g: 'Rally', def: 0.3, unit: 'km', min: 0, max: 50, d: 'If every rally point is further away than this and home is closer, RTL goes home. 0 = always use the closest rally point.' },
  { n: 'RALLY_INCL_HOME', g: 'Rally', def: 1, values: { 0: 'Do not include home', 1: 'Include home' }, d: 'Treat home as one more rally point, so RTL goes home when it is the closest.' },
  { n: 'RTL_ALT_M', g: 'RTL', def: 15, unit: 'm', min: 0.3, max: 3000, old: 'RTL_ALT (cm)', d: 'Minimum altitude above home for the return. 0 = return at the current altitude. Not used when returning to a rally point (the rally altitude is used).' },
  { n: 'RTL_CLIMB_MIN_M', g: 'RTL', def: 0, unit: 'm', min: 0, max: 30, old: 'RTL_CLIMB_MIN (cm)', d: 'Always climb at least this much at the start of RTL.' },
  { n: 'RTL_SPEED_MS', g: 'RTL', def: 0, unit: 'm/s', min: 0, max: 20, old: 'RTL_SPEED (cm/s)', d: 'Return speed. 0 = use WP_SPD.' },
  { n: 'RTL_LOIT_TIME', g: 'RTL', def: 5000, unit: 'ms', min: 0, max: 60000, d: 'Hover time above the return point before descending.' },
  { n: 'RTL_ALT_FINAL_M', g: 'RTL', def: 0, unit: 'm', min: 0, max: 10, old: 'RTL_ALT_FINAL (cm)', d: 'Final altitude. 0 = land.' },
  { n: 'WP_SPD', g: 'Waypoints', def: 10, unit: 'm/s', min: 0.5, max: 20, old: 'WPNAV_SPEED (cm/s)', d: 'Horizontal speed between waypoints (the sim caps it at the M300 limit of 17 m/s).' },
  { n: 'WP_SPD_UP', g: 'Waypoints', def: 2.5, unit: 'm/s', min: 0.1, max: 10, old: 'WPNAV_SPEED_UP (cm/s)', d: 'Climb speed in AUTO, RTL and takeoff.' },
  { n: 'WP_SPD_DN', g: 'Waypoints', def: 1.5, unit: 'm/s', min: 0.1, max: 5, old: 'WPNAV_SPEED_DN (cm/s)', d: 'Descent speed in AUTO and RTL.' },
  { n: 'WP_RADIUS_M', g: 'Waypoints', def: 2, unit: 'm', min: 0.05, max: 10, old: 'WPNAV_RADIUS (cm)', d: 'A waypoint counts as reached inside this distance.' },
];
export const PDEF = Object.fromEntries(PARAMS.map(p => [p.n, p]));

// ---------------------------------------------------------------- EASA open category (Regulation (EU) 2019/947, as summarised by EASA and Transportstyrelsen)
export const CLASSES = {
  C0: { label: 'C0 (under 250 g)', subs: ['A1', 'A3'] },
  C1: { label: 'C1 (under 900 g)', subs: ['A1', 'A3'] },
  C2: { label: 'C2 (under 4 kg)', subs: ['A2', 'A3'] },
  C3: { label: 'C3 (under 25 kg)', subs: ['A3'] },
  C4: { label: 'C4 (under 25 kg)', subs: ['A3'] },
  L250: { label: 'No class mark, under 250 g, on the market before 2024', subs: ['A1', 'A3'] },
  L25: { label: 'No class mark, 250 g–25 kg, on the market before 2024 (e.g. the M300 RTK)', subs: ['A3'] },
};
export const SUBS = {
  A1: { title: 'A1 – over people', text: 'C0 can fly over uninvolved people (try to avoid it). C1 must keep it short. Never fly over assemblies of people.', bufM: 0 },
  A2: { title: 'A2 – close to people', text: 'C2 must stay at least 30 m from uninvolved people (5 m in low-speed mode). The 1:1 rule applies: horizontal distance must be at least equal to altitude.', bufM: 30 },
  A3: { title: 'A3 – far from people', text: 'No uninvolved people at risk in the area. Stay at least 150 m from residential, commercial, industrial and recreational areas.', bufM: 150 },
};

export function initSim(ctx) {
  const { THREE, camera, controls, scene, world, toLocal, mapImage } = ctx;
  const W = ctx.W, H = ctx.H, V3 = THREE.Vector3, $ = s => document.querySelector(s), rad = Math.PI / 180;
  const LOC = ctx.loc || {}; // the place (locations.js): home pad, heading and airspace where there is no runway
  // main axis of the place: along the runway, else the location's heading (compass degrees; x east, z south)
  const axisU = () => world.rw ? world.rw.u : [Math.sin((LOC.heading || 0) * rad), -Math.cos((LOC.heading || 0) * rad)];
  const drone = world.drone;
  const P = Object.fromEntries(PARAMS.map(p => [p.n, p.def]));
  const LOITER = { h: 12.5, up: 2.5, down: 2.5, yaw: 90, acc: 5, tilt: 30 }, FAST = { h: 17, up: 5, down: 4, yaw: 120, acc: 8, tilt: 30 };
  const ENDURANCE_MIN = 40;

  const S = {
    active: false, armed: false, mode: 'DISARMED', pos: new V3(), vel: new V3(), acc: new V3(), yaw: 0, tilt: new V3(0, 1, 0),
    battery: 100, home: new V3(), gimbal: -15, cam: 'chase', msg: '', msgT: 0, log: [],
    wp: [], wpi: 0, mission: false, paused: false, speed: 10, alt: 40, endAction: 'rth',
    fence: { incl: [], excl: [] }, rally: [], rallyAlt: 30,
    easa: { cls: 'L25', sub: 'A3', vlos: 500 },
    rtl: null, landedT: 0, crashT: 0, lowBatWarned: false, trail: [], breach: 0, breachDist: 0,
    stats: null, tool: 'wp', overlay: { buffer: true, vlos: true },
  };
  const events = [];
  const emit = (type, data = {}) => events.push({ type, data, t: performance.now() });
  const keys = {}; // keyboard state; VR controller sticks arrive in S.ext (see setStick)
  const surface = (x, z) => world.surface(x, z);
  const homeGround = () => world.gy(S.home.x, S.home.z);
  const bottom = () => drone.userData.bottom ?? 0.2;
  const feetY = () => S.pos.y - bottom();
  const relH = () => feetY() - homeGround();
  const agl = (x = S.pos.x, z = S.pos.z) => feetY() - world.gy(x, z);
  const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
  const inPoly = (x, z, pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)); return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
  const polyDist = (x, z, pts) => { let d = 1e9; for (let i = 0; i < pts.length; i++) d = Math.min(d, segDist(x, z, pts[i], pts[(i + 1) % pts.length])); return d; };

  // ---- local metres <-> WGS84
  function fromLocal(x, z) {
    let lat = (LOC.lat ?? 56.0787) - z / 111320, lon = (LOC.lon ?? 13.2326) + x / (111320 * Math.cos(lat * rad));
    for (let i = 0; i < 6; i++) {
      const [x0, z0] = toLocal(lat, lon), e = 1e-5, [x1, z1] = toLocal(lat + e, lon), [x2, z2] = toLocal(lat, lon + e);
      const a = (x1 - x0) / e, b = (x2 - x0) / e, c = (z1 - z0) / e, d = (z2 - z0) / e, det = a * d - b * c, ex = x - x0, ez = z - z0;
      lat += (d * ex - b * ez) / det; lon += (-c * ex + a * ez) / det;
    }
    return [lat, lon];
  }

  // ---- distance to the nearest building (proxy for built-up areas / places with uninvolved people), 4 m grid
  const DG = 4, DNX = Math.ceil(W / DG), DNZ = Math.ceil(H / DG), bdist = new Float32Array(DNX * DNZ).fill(1e6);
  {
    for (const pts of world.buildings) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const c0 = Math.max(0, Math.floor((x0 + W / 2) / DG)), c1 = Math.min(DNX - 1, Math.floor((x1 + W / 2) / DG)), r0 = Math.max(0, Math.floor((z0 + H / 2) / DG)), r1 = Math.min(DNZ - 1, Math.floor((z1 + H / 2) / DG));
      let any = false;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const x = c * DG - W / 2 + DG / 2, z = r * DG - H / 2 + DG / 2; if (inPoly(x, z, pts)) { bdist[r * DNX + c] = 0; any = true; } }
      if (!any) { const c = Math.min(DNX - 1, Math.max(0, Math.floor(((x0 + x1) / 2 + W / 2) / DG))), r = Math.min(DNZ - 1, Math.max(0, Math.floor(((z0 + z1) / 2 + H / 2) / DG))); bdist[r * DNX + c] = 0; }
    }
    const a = DG, b = DG * Math.SQRT2; // two-pass chamfer distance transform
    for (let r = 0; r < DNZ; r++) for (let c = 0; c < DNX; c++) { const i = r * DNX + c; let v = bdist[i];
      if (c > 0) v = Math.min(v, bdist[i - 1] + a); if (r > 0) { v = Math.min(v, bdist[i - DNX] + a); if (c > 0) v = Math.min(v, bdist[i - DNX - 1] + b); if (c < DNX - 1) v = Math.min(v, bdist[i - DNX + 1] + b); } bdist[i] = v; }
    for (let r = DNZ - 1; r >= 0; r--) for (let c = DNX - 1; c >= 0; c--) { const i = r * DNX + c; let v = bdist[i];
      if (c < DNX - 1) v = Math.min(v, bdist[i + 1] + a); if (r < DNZ - 1) { v = Math.min(v, bdist[i + DNX] + a); if (c < DNX - 1) v = Math.min(v, bdist[i + DNX + 1] + b); if (c > 0) v = Math.min(v, bdist[i + DNX - 1] + b); } bdist[i] = v; }
  }
  const bldDist = (x, z) => { const c = Math.min(DNX - 1, Math.max(0, Math.floor((x + W / 2) / DG))), r = Math.min(DNZ - 1, Math.max(0, Math.floor((z + H / 2) / DG))); return Math.max(0, bdist[r * DNX + c] - DG * 0.5); };
  let bufCanvas = null, bufFor = -1;
  function bufferImage(m) {
    if (bufFor === m && bufCanvas) return bufCanvas; bufFor = m;
    bufCanvas ||= document.createElement('canvas'); bufCanvas.width = DNX; bufCanvas.height = DNZ;
    const g = bufCanvas.getContext('2d'), img = g.createImageData(DNX, DNZ);
    for (let i = 0; i < bdist.length; i++) if (bdist[i] < m) { img.data[i * 4] = m > 100 ? 255 : 230; img.data[i * 4 + 1] = m > 100 ? 140 : 60; img.data[i * 4 + 2] = 40; img.data[i * 4 + 3] = bdist[i] < 2 ? 150 : 95; }
    g.putImageData(img, 0, 0); return bufCanvas;
  }

  // ---- default home: open ground beside the runway, away from buildings where possible; in a city, the location's pad
  if (!world.rw) { const [hx, hz] = LOC.home || [0, 0]; S.home.set(hx, 0, hz); S.home.y = homeGround(); }
  else {
    const { A, u, L } = world.rw, n = [-u[1], u[0]]; let best = null, bestScore = -1;
    for (let r = 60; r < 420; r += 15) for (const sgn of [1, -1]) for (let a = 0.3; a <= 0.7; a += 0.05) {
      const x = A[0] + u[0] * L * a + n[0] * r * sgn, z = A[1] + u[1] * L * a + n[1] * r * sgn;
      let open = true; for (let dx = -6; dx <= 6 && open; dx += 3) for (let dz = -6; dz <= 6 && open; dz += 3) if (surface(x + dx, z + dz) - world.gy(x + dx, z + dz) > 0.5) open = false;
      if (!open) continue; const sc = Math.min(bldDist(x, z), 400) - r * 0.2; if (sc > bestScore) { bestScore = sc; best = [x, z]; }
    }
    best ||= [A[0] + u[0] * L / 2 + n[0] * 80, A[1] + u[1] * L / 2 + n[1] * 80];
    S.home.set(best[0], 0, best[1]); S.home.y = homeGround();
  }
  // demo mission: a 300 m box beside home along the runway
  function demoMission() {
    S.wp = []; const u = axisU(), n = [-u[1], u[0]], side = !world.rw ? 1 : (S.home.x - world.rw.A[0]) * n[0] + (S.home.z - world.rw.A[1]) * n[1] > 0 ? 1 : -1;
    for (const [a, b, alt] of [[150, 0, 40], [150, 150, 50], [-150, 150, 50], [-150, 0, 40]]) {
      const x = S.home.x + u[0] * a + n[0] * b * side, z = S.home.z + u[1] * a + n[1] * b * side;
      if (Math.abs(x) < W / 2 - 20 && Math.abs(z) < H / 2 - 20) S.wp.push({ x, z, alt, speed: P.WP_SPD });
    }
  }
  demoMission();

  // ---------------------------------------------------------------- 3D: home pad, mission path, fence walls, rally markers
  function canvasTex(draw, w = 64, h = 64) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
  const letter = (t, fg, bg) => canvasTex((g) => { if (bg) { g.fillStyle = bg; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); } g.fillStyle = fg; g.font = 'bold 32px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, 32, 34); });
  const homePad = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.2, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd23a', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
  homePad.add(new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: letter('H', '#ffd23a'), transparent: true, polygonOffset: true, polygonOffsetFactor: -4 })));
  const pilot = new THREE.Object3D(); // invisible: marks where the remote pilot stands (eye for pilot view, line of sight and VR)
  const groupOps = new THREE.Group(); groupOps.visible = false; scene.add(groupOps); groupOps.add(homePad);
  const pathGroup = new THREE.Group(), fenceGroup = new THREE.Group(), rallyGroup = new THREE.Group(); groupOps.add(pathGroup, fenceGroup, rallyGroup);
  function placeHome() { S.home.y = homeGround(); homePad.position.set(S.home.x, S.home.y + 0.05, S.home.z); pilot.position.set(S.home.x + 4, world.gy(S.home.x + 4, S.home.z - 3), S.home.z - 3); pilot.updateMatrixWorld?.(); }
  placeHome();
  // ---- the remote pilot's eye and visual line of sight (laser-scan surface: ground, roofs, tree crowns)
  const _eye = new V3();
  const eyePos = (out = _eye) => out.set(pilot.position.x, pilot.position.y + 1.65, pilot.position.z);
  function losTo(x, y, z) { // returns null if clear, else the height of what is in the way above the ground
    const e = eyePos(), dx = x - e.x, dy = y - e.y, dz = z - e.z, L = Math.hypot(dx, dz), n = Math.ceil(L / 3);
    for (let i = 1; i < n; i++) { const t = i / n; if (t * L < 2 || (1 - t) * L < 2.5) continue;
      const px = e.x + dx * t, pz = e.z + dz * t, sf = surface(px, pz); if (sf > e.y + dy * t + 0.3) return sf - world.gy(px, pz); }
    return null;
  }
  S.los = { blocked: false, obst: 0, t: 0 }; S.mark = true;
  const clearGroup = g => { for (const c of [...g.children]) { g.remove(c); c.geometry?.dispose(); } };
  const numCache = {};
  const numTex = (n, bg = '#0b6e8a') => numCache[n + bg] ||= letter(String(n), '#fff', bg);
  function rebuildPath() {
    clearGroup(pathGroup); if (!S.wp.length) return;
    const hg = homeGround(), pts = S.wp.map(w => new V3(w.x, hg + w.alt, w.z));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(S.home.x, hg + S.wp[0].alt, S.home.z), ...pts]), new THREE.LineBasicMaterial({ color: '#29d3ff', depthTest: false, transparent: true, opacity: 0.9 }));
    line.renderOrder = 5; pathGroup.add(line);
    const drops = []; for (const p of pts) drops.push(p.x, p.y, p.z, p.x, world.gy(p.x, p.z), p.z);
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(drops, 3));
    pathGroup.add(new THREE.LineSegments(dg, new THREE.LineBasicMaterial({ color: '#29d3ff', transparent: true, opacity: 0.35 })));
    pts.forEach((p, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: numTex(i + 1), depthTest: false, transparent: true, sizeAttenuation: false })); s.position.copy(p); s.scale.setScalar(0.03); /* constant size on screen, about 25 px */ s.renderOrder = 6; pathGroup.add(s); });
  }
  const bit = b => (P.FENCE_TYPE & b) !== 0;
  function wall(pts, y0f, top, color, opacity, closed = true) {
    const pos = [], n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n], ya = y0f(a[0], a[1]), yb = y0f(b[0], b[1]);
      pos.push(a[0], ya, a[1], b[0], yb, b[1], b[0], top, b[1], a[0], ya, a[1], b[0], top, b[1], a[0], top, a[1]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })); m.renderOrder = 3;
    const e = []; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = pts[i], b = pts[(i + 1) % n]; e.push(a[0], top, a[1], b[0], top, b[1]); }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(e, 3));
    const l = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    const grp = new THREE.Group(); grp.add(m, l); return grp;
  }
  function rebuildFence() {
    clearGroup(fenceGroup);
    const top = homeGround() + (bit(1) ? P.FENCE_ALT_MAX : 120), on = P.FENCE_ENABLE === 1, k = on ? 1 : 0.45, gy = (x, z) => world.gy(x, z);
    if (bit(4) && S.fence.incl.length >= 3) fenceGroup.add(wall(S.fence.incl, gy, top, '#2fd16b', 0.14 * k));
    if (bit(4)) for (const ex of S.fence.excl) if (ex.length >= 3) fenceGroup.add(wall(ex, gy, top, '#ff4a3d', 0.2 * k));
    if (bit(2)) { const c = []; for (let i = 0; i < 72; i++) c.push([S.home.x + Math.cos(i / 72 * 2 * Math.PI) * P.FENCE_RADIUS, S.home.z + Math.sin(i / 72 * 2 * Math.PI) * P.FENCE_RADIUS]); fenceGroup.add(wall(c, gy, top, '#2fb7ff', 0.1 * k)); }
    if (bit(1)) { // ceiling ring at FENCE_ALT_MAX around the area in use
      const r = Math.max(60, ...S.wp.map(w => Math.hypot(w.x - S.home.x, w.z - S.home.z) + 40));
      const g = new THREE.Mesh(new THREE.CircleGeometry(bit(2) ? P.FENCE_RADIUS : r, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 0.06 * k, side: THREE.DoubleSide, depthWrite: false }));
      g.position.set(S.home.x, top, S.home.z); fenceGroup.add(g);
    }
  }
  function rebuildRally() {
    clearGroup(rallyGroup);
    S.rally.forEach((r, i) => {
      const g = world.gy(r.x, r.z), y = homeGround() + r.alt;
      const pole = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new V3(r.x, g, r.z), new V3(r.x, y, r.z)]), new THREE.LineBasicMaterial({ color: '#c77dff' })); rallyGroup.add(pole);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#c77dff', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 })); ring.position.set(r.x, g + 0.06, r.z); rallyGroup.add(ring);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: numTex('R' + (i + 1), '#7b2cbf'), depthTest: false, transparent: true, sizeAttenuation: false })); s.position.set(r.x, y, r.z); s.scale.setScalar(0.034); s.renderOrder = 6; rallyGroup.add(s);
    });
  }
  // ---- payload box (droppable cargo under the drone)
  const payloadSize = { x: 0.26, y: 0.2, z: 0.26 };
  const payloadGeo = new THREE.BoxGeometry(payloadSize.x, payloadSize.y, payloadSize.z);
  const payloadMat = new THREE.MeshStandardMaterial({ color: '#EA580C', roughness: 0.65, metalness: 0.1, emissive: '#3a1400', emissiveIntensity: 0.4 });
  const payloadMesh = new THREE.Mesh(payloadGeo, payloadMat);
  payloadMesh.castShadow = true; payloadMesh.name = 'payload'; payloadMesh.userData.keep = true; // survive the model-load visibility reset
  // strap bands on the box
  const bandMat = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.5 });
  const bandH = new THREE.Mesh(new THREE.BoxGeometry(payloadSize.x + 0.006, 0.02, payloadSize.z + 0.006), bandMat);
  const bandV = new THREE.Mesh(new THREE.BoxGeometry(payloadSize.x + 0.006, payloadSize.y + 0.006, 0.02), bandMat);
  payloadMesh.add(bandH, bandV);
  payloadMesh.position.set(0, -bottom() - payloadSize.y / 2 - 0.02, 0); // hang below the drone
  payloadMesh.visible = false; // off by default; enabled from the Settings tab
  drone.add(payloadMesh);
  const payload = {
    enabled: false, attached: true, dropping: false, landed: false,
    pos: new V3(), vel: new V3(), rot: new V3(),
    mesh: payloadMesh,
  };
  function setPayload(on) {
    payload.enabled = !!on;
    if (payload.enabled) { resetPayload(); }
    else {
      payload.dropping = false; payload.landed = false; payload.attached = true;
      scene.remove(payloadMesh); if (payloadMesh.parent !== drone) drone.add(payloadMesh);
      payloadMesh.visible = false; payloadMesh.rotation.set(0, 0, 0);
      payloadMesh.position.set(0, -bottom() - payloadSize.y / 2 - 0.02, 0);
      updatePayloadUI();
    }
  }
  function dropPayload() {
    if (!payload.enabled || !S.armed || !payload.attached) return;
    payload.attached = false; payload.dropping = true; payload.landed = false;
    // detach: get world position from drone, add mesh to scene
    drone.updateMatrixWorld(true);
    payloadMesh.getWorldPosition(payload.pos);
    drone.remove(payloadMesh);
    payloadMesh.scale.setScalar(1);
    payloadMesh.position.copy(payload.pos);
    scene.add(payloadMesh);
    // inherit drone velocity
    payload.vel.copy(S.vel);
    payload.rot.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2);
    say('Payload released!', 3); emit('payload_drop', { x: payload.pos.x, z: payload.pos.z, alt: payload.pos.y });
    updatePayloadUI();
  }
  function resetPayload() {
    payload.attached = true; payload.dropping = false; payload.landed = false;
    scene.remove(payloadMesh);
    payloadMesh.scale.setScalar(1);
    payloadMesh.position.set(0, -bottom() - payloadSize.y / 2 - 0.02, 0);
    payloadMesh.rotation.set(0, 0, 0);
    drone.add(payloadMesh);
    payloadMesh.visible = payload.enabled;
    updatePayloadUI();
  }
  function stepPayload(dt) {
    if (!payload.dropping) return;
    // gravity + light air drag
    payload.vel.y -= 9.81 * dt;
    payload.vel.x *= 1 - 0.5 * dt;
    payload.vel.z *= 1 - 0.5 * dt;
    payload.pos.addScaledVector(payload.vel, dt);
    // tumble
    payloadMesh.rotation.x += payload.rot.x * dt;
    payloadMesh.rotation.z += payload.rot.z * dt;
    // terrain collision
    const gnd = surface(payload.pos.x, payload.pos.z) + payloadSize.y / 2;
    if (payload.pos.y <= gnd) {
      payload.pos.y = gnd;
      payload.vel.set(0, 0, 0);
      payload.rot.set(0, 0, 0);
      payload.dropping = false;
      payload.landed = true;
      // settle flat
      payloadMesh.rotation.x = 0;
      payloadMesh.rotation.z = 0;
      const pAgl = payload.pos.y - world.gy(payload.pos.x, payload.pos.z);
      say(`Payload on the ground${pAgl > 0.5 ? ` (${pAgl.toFixed(1)} m above ground)` : ''}.`, 4);
      emit('payload_landed', { x: payload.pos.x, z: payload.pos.z });
      updatePayloadUI();
    }
    payloadMesh.position.copy(payload.pos);
    // keep inside terrain bounds
    const mX = W / 2 - 5, mZ = H / 2 - 5;
    if (Math.abs(payload.pos.x) > mX || Math.abs(payload.pos.z) > mZ) {
      payload.pos.x = THREE.MathUtils.clamp(payload.pos.x, -mX, mX);
      payload.pos.z = THREE.MathUtils.clamp(payload.pos.z, -mZ, mZ);
      payload.vel.set(0, 0, 0);
    }
  }
  function updatePayloadUI() {
    const row = document.getElementById('payloadRow'), btn = document.getElementById('btnDrop'), st = document.getElementById('payloadStatus');
    if (row) row.hidden = !payload.enabled;
    if (!btn) return;
    btn.disabled = !S.armed || !payload.attached;
    st.textContent = payload.attached ? 'Payload: attached' : payload.dropping ? 'Payload: falling...' : 'Payload: delivered';
    st.style.color = payload.attached ? '#7a8a98' : payload.landed ? '#2f8f4e' : '#F59E0B';
  }
  const btnDrop = document.getElementById('btnDrop');
  if (btnDrop) btnDrop.onclick = () => { dropPayload(); btnDrop.blur(); };
  const payloadEnable = document.getElementById('payloadEnable');
  if (payloadEnable) { payloadEnable.checked = false; payloadEnable.onchange = () => setPayload(payloadEnable.checked); }
  setPayload(false); // off by default

  // attitude axes (roll red / pitch green / yaw blue) for the attitude lesson
  const axes = new THREE.Group(); axes.visible = false; drone.add(axes);
  for (const [dir, col, name] of [[[0, 0, 1], '#ff3b30', 'Roll axis'], [[-1, 0, 0], '#34c759', 'Pitch axis'], [[0, 1, 0], '#0a84ff', 'Yaw axis']]) {
    const v = new V3(...dir); axes.add(new THREE.ArrowHelper(v, new V3(0, 0, 0), 1.3, col, 0.22, 0.12));
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(g => { g.fillStyle = col; g.font = 'bold 26px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 128, 32); }, 256, 64), depthTest: false, transparent: true }));
    s.position.copy(v).multiplyScalar(1.6); s.scale.set(0.9, 0.225, 1); s.renderOrder = 7; axes.add(s);
  }
  axes.traverse(o => { if (o.material) { o.material.depthTest = false; o.renderOrder = 7; } });

  // ---------------------------------------------------------------- messages & logging
  function say(m, t = 4, level = 'info') { S.msg = m; S.msgT = t; S.log.unshift({ m, level, time: new Date().toLocaleTimeString() }); S.log.length = Math.min(S.log.length, 40); }

  // ---------------------------------------------------------------- fence logic (after AC_Fence / Copter fence.cpp)
  function fenceState(x = S.pos.x, z = S.pos.z, h = relH()) {
    const out = []; let dist = 0;
    if (bit(1) && h > P.FENCE_ALT_MAX) { out.push('altitude max'); dist = Math.max(dist, h - P.FENCE_ALT_MAX); }
    if (bit(8) && h < P.FENCE_ALT_MIN && S.mode !== 'LAND') { out.push('altitude min'); dist = Math.max(dist, P.FENCE_ALT_MIN - h); }
    if (bit(2)) { const d = Math.hypot(x - S.home.x, z - S.home.z); if (d > P.FENCE_RADIUS) { out.push('circle'); dist = Math.max(dist, d - P.FENCE_RADIUS); } }
    if (bit(4)) {
      if (S.fence.incl.length >= 3 && !inPoly(x, z, S.fence.incl)) { out.push('polygon'); dist = Math.max(dist, polyDist(x, z, S.fence.incl)); }
      for (const ex of S.fence.excl) if (ex.length >= 3 && inPoly(x, z, ex)) { out.push('exclusion zone'); dist = Math.max(dist, polyDist(x, z, ex)); }
    }
    return { out, dist };
  }
  function fenceCheck() {
    if (P.FENCE_ENABLE !== 1 || !S.armed || S.mode === 'DISARMED') { if (S.breach && !fenceState().out.length) S.breach = 0; return; }
    const { out, dist } = fenceState();
    if (!out.length) { if (S.breach) { S.breach = 0; say('Fence breach cleared.'); emit('breach_cleared'); } return; }
    const fresh = !S.breach, further = S.breach && dist > S.breachDist + 20; // backup fence 20 m further out
    if (!fresh && !further) return;
    S.breach = 1; S.breachDist = dist; S.stats && S.stats.breaches++;
    emit('breach', { types: out, dist });
    if (P.FENCE_ACTION === 0) return say(`Fence breach: ${out.join(', ')} (report only).`, 5, 'warn');
    if (dist > 100) { setMode('LAND'); return say(`Fence breach: more than 100 m outside. Forced landing.`, 6, 'err'); }
    const act = { 1: 'RTL', 2: 'LAND', 3: 'SMART_RTL', 4: 'BRAKE', 5: 'SMART_RTL' }[P.FENCE_ACTION] || 'RTL';
    setMode(act, 'fence');
    say(`Fence breach: ${out.join(', ')} → ${S.mode}${further ? ' (backup fence 20 m further out)' : ''}`, 6, 'err');
  }
  function prearm() {
    const fails = [];
    if (S.battery < 15) fails.push('Battery below 15 %');
    if (P.FENCE_ENABLE === 1) {
      if (P.FENCE_ALT_MAX <= P.FENCE_ALT_MIN && bit(8)) fails.push('FENCE_ALT_MAX must be above FENCE_ALT_MIN');
      if (bit(2) && P.FENCE_RADIUS <= P.FENCE_MARGIN) fails.push('FENCE_RADIUS must be larger than FENCE_MARGIN');
      const fs = fenceState(S.pos.x, S.pos.z, 0); if (fs.out.length) fails.push(`Vehicle breaching fence (${fs.out.join(', ')})`);
    }
    if (fails.length) { say('PreArm: ' + fails.join('; '), 6, 'err'); emit('prearm_fail', { fails }); return false; }
    return true;
  }

  // ---------------------------------------------------------------- rally / RTL target (after AP_Rally::calc_best_rally_or_home_location)
  function rtlTarget() {
    let best = null, bd = -1;
    for (const r of S.rally) { const d = Math.hypot(r.x - S.pos.x, r.z - S.pos.z); if (bd < 0 || d < bd) { bd = d; best = r; } }
    const dh = Math.hypot(S.home.x - S.pos.x, S.home.z - S.pos.z);
    if (best && P.RALLY_LIMIT_KM > 0 && bd > P.RALLY_LIMIT_KM * 1000) best = null;
    if (best && P.RALLY_INCL_HOME === 1 && !(bd < dh)) best = null;
    return best ? { x: best.x, z: best.z, alt: best.alt, rally: S.rally.indexOf(best) + 1 } : { x: S.home.x, z: S.home.z, alt: null, rally: 0 };
  }

  // ---------------------------------------------------------------- modes
  function setMode(m, why = '') {
    const prev = S.mode;
    if (m === 'RTL') {
      const t = rtlTarget(), cur = relH();
      let alt = t.alt != null ? t.alt : Math.max(P.RTL_ALT_M > 0 ? P.RTL_ALT_M : cur, cur + P.RTL_CLIMB_MIN_M, cur); // home: never descends at the start
      if (P.FENCE_ENABLE === 1 && bit(1)) alt = Math.min(alt, P.FENCE_ALT_MAX - P.FENCE_MARGIN); // the climb is capped by the altitude fence
      S.rtl = { ...t, alt: Math.max(alt, 2), phase: 0, loit: 0 };
      S.mode = 'RTL'; S.mission = false; S.paused = false;
      say(`RTL → ${t.rally ? 'rally point R' + t.rally : 'home'} at ${S.rtl.alt.toFixed(0)} m${why === 'fence' ? '' : ''}`);
      emit('rtl', { target: t.rally ? 'rally' : 'home', rally: t.rally, why });
    } else if (m === 'SMART_RTL') {
      if (S.trail.length < 2) return setMode('RTL', why);
      S.srtl = S.trail.slice().reverse(); S.srtlI = 0; S.mode = 'SMART_RTL'; S.mission = false; say('SmartRTL: the drone retraces its path home'); emit('smartrtl');
    } else if (m === 'BRAKE') { S.mode = 'BRAKE'; S.mission = false; say('BRAKE: the drone stopped. Use the keys to fly, or press H for RTL.'); emit('brake'); }
    else if (m === 'LAND') { S.mode = 'LAND'; S.mission = false; say('LAND'); emit('land'); }
    else S.mode = m;
    if (prev !== S.mode) updateButtons();
  }
  function arm() { if (!prearm()) return false; S.armed = true; S.trail = [[S.pos.x, feetY(), S.pos.z]]; S.stats = { t0: performance.now(), maxAGL: 0, maxRel: 0, minBld: 1e9, maxDist: 0, breaches: 0, path: 0, maxBufViol: 0, vlosViol: 0, losBlocked: 0 }; emit('armed'); return true; }
  function resetToHome() {
    placeHome();
    S.pos.set(S.home.x, S.home.y + bottom(), S.home.z); S.vel.set(0, 0, 0); S.acc.set(0, 0, 0); S.tilt.set(0, 1, 0);
    S.armed = false; S.mode = 'DISARMED'; S.mission = false; S.paused = false; S.crashT = 0; S.breach = 0;
    const u = axisU(); S.yaw = Math.atan2(u[0], u[1]); updateButtons();
    resetPayload();
  }
  function takeoff() {
    if (S.mode === 'CRASHED') return;
    if (S.armed) return say('Already armed');
    if (!arm()) return;
    S.mode = 'TAKEOFF'; S.takeoffTarget = feetY() + 5; say(`Armed. Take off to 5 m, then ${S.manual === 'ALT_HOLD' ? 'ALT HOLD' : 'LOITER'}`); emit('takeoff');
  }
  const MODE_NAME = { ALT_HOLD: 'ALT HOLD', LOITER: 'LOITER' };
  function pickMode(m) { // the five flight-mode buttons next to the HUD
    if (S.mode === 'CRASHED') return;
    if (m === 'TAKEOFF') { takeoff(); return; }
    if (m === 'ALT_HOLD' || m === 'LOITER') {
      S.manual = m;
      if (!S.armed) say(`${MODE_NAME[m]} selected. Press T to arm and take off`);
      else if (S.mode !== m && S.mode !== 'TAKEOFF') { if (S.mission) S.paused = true; S.mode = m; say(m === 'ALT_HOLD' ? 'ALT HOLD: holds altitude only. The drone drifts. You correct the drift.' : 'LOITER: holds position and altitude. Fly with the keys.'); emit('mode', { mode: m }); updateButtons(); }
    } else if (m === 'RTL') { if (!S.armed) say('Arm and take off first (T)'); else if (S.mode !== 'RTL') setMode('RTL'); }
    else if (m === 'AUTO') {
      if (!S.wp.length) { say('AUTO needs a mission. Press M and add waypoints.'); toggleMap?.(true); }
      else if (S.mission && S.paused) pauseMission(); // resume
      else if (!(S.mission && (S.mode === 'AUTO' || S.mode === 'TAKEOFF'))) startMission();
    }
    modeBtns();
  }
  function modeBtns() {
    const cur = S.armed ? S.mode : S.manual;
    const on = cur === 'TAKEOFF' ? 'TAKEOFF' : cur;
    document.querySelectorAll('#modeBtns [data-fm]').forEach(b => { b.classList.toggle('on', b.dataset.fm === on); b.classList.toggle('pre', !S.armed && b.dataset.fm === S.manual); b.disabled = (b.dataset.fm === 'RTL' && !S.armed) || (b.dataset.fm === 'TAKEOFF' && S.armed); });
  }
  document.querySelectorAll('#modeBtns [data-fm]').forEach(b => b.onclick = () => { pickMode(b.dataset.fm); b.blur(); }); // blur: Space must not re-press the button
  function land() { if (S.armed && S.mode !== 'DISARMED') setMode('LAND'); }
  function rth() { if (S.armed && S.mode !== 'DISARMED') setMode('RTL'); }
  function startMission() {
    if (!S.wp.length) return say('Add waypoints on the map first.');
    if (S.mode === 'CRASHED') return;
    S.mission = true; S.wpi = 0; S.paused = false;
    if (!S.armed) { if (!arm()) { S.mission = false; return; } S.mode = 'TAKEOFF'; S.takeoffTarget = feetY() + Math.max(5, Math.min(S.wp[0].alt, 30)); say('AUTO: take off'); }
    else { S.mode = 'AUTO'; say('AUTO: mission started'); }
    emit('mission_start'); updateButtons();
  }
  function pauseMission() {
    if (S.mission && (S.mode === 'AUTO' || S.mode === 'TAKEOFF')) { S.mode = S.manual; S.paused = true; say(`Mission paused (${S.manual === 'ALT_HOLD' ? 'ALT HOLD' : 'LOITER'}). Press Space to resume.`); }
    else if (S.paused && S.mission) { S.mode = 'AUTO'; S.paused = false; say('Mission resumed'); }
    updateButtons();
  }
  function crash(why) { S.mode = 'CRASHED'; S.armed = false; S.crashT = 3; S.mission = false; S.vel.set(0, 0, 0); say(`CRASH: ${why}. The drone resets at home.`, 3.5, 'err'); emit('crash', { why }); }

  // ---------------------------------------------------------------- keyboard
  const MOVE = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'q', 'e'];
  function onKey(e, down) {
    if (!S.active || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(); keys[k] = down; if (!down) return;
    if (MOVE.includes(k) || k === ' ') e.preventDefault();
    if (e.repeat) return;
    if (k === 't') takeoff(); else if (k === 'l') land(); else if (k === 'h') rth(); else if (k === 'r') dropPayload(); else if (k === 'm') toggleMap(); else if (k === 'c') cycleCam(); else if (k === 'b') { S.mark = !S.mark; say(`Drone marker ${S.mark ? 'on' : 'off'}`, 2); } else if (k === 'g') startMission();
    else if (k === ' ') holdOrResume();
    else if (MOVE.includes(k)) takeOver();
  }
  function holdOrResume() { if (S.mission) pauseMission(); else if (['RTL', 'LAND', 'SMART_RTL', 'BRAKE'].includes(S.mode)) { S.mode = S.manual; say(`${S.manual === 'ALT_HOLD' ? 'ALT HOLD' : 'LOITER'}: you have control.`); updateButtons(); } }
  function takeOver() { if (!['AUTO', 'RTL', 'SMART_RTL', 'BRAKE'].includes(S.mode)) return; const was = S.mode; S.mode = S.manual; S.paused = S.mission; say(`Pilot took control (${was} → ${S.manual === 'ALT_HOLD' ? 'ALT HOLD' : 'LOITER'})${S.mission ? (S.vr ? '. Press A to resume the mission.' : '. Press Space to resume the mission.') : ''}`); emit('override', { from: was }); updateButtons(); }
  // VR controller sticks (Mode 2), each axis -1..1; fast = trigger held
  S.manual = 'LOITER'; S.ext = { fwd: 0, right: 0, up: 0, yaw: 0, fast: false }; S.vr = false;
  function setStick(o) { Object.assign(S.ext, o); const e = S.ext; if (S.active && Math.max(Math.abs(e.fwd), Math.abs(e.right), o.throttleRests ? 0 : Math.abs(e.up), Math.abs(e.yaw)) > 0.35) takeOver(); }
  // RC transmitter arming, as in ArduPilot: throttle down + yaw right arms (no auto take-off: raise the throttle above the centre
  // to climb); throttle down + yaw left on the ground disarms. After a stick arm the drone waits 10 s at low throttle (DISARM_DELAY).
  function armStick() {
    if (S.armed || S.mode === 'CRASHED') return;
    if (!arm()) return;
    S.mode = S.manual; S.stickArm = true; S.landedT = 0; updateButtons();
    say(`Armed (sticks). Raise the throttle above the centre to take off. ${S.manual === 'ALT_HOLD' ? 'ALT HOLD' : 'LOITER'}.`); emit('takeoff');
  }
  function disarmStick() {
    if (!S.armed || !['LOITER', 'ALT_HOLD', 'LAND'].includes(S.mode) || feetY() - surface(S.pos.x, S.pos.z) > 0.3) return;
    S.armed = false; S.mode = 'DISARMED'; S.vel.set(0, 0, 0); S.landedT = 0; S.stickArm = false; updateButtons(); say('Disarmed (sticks).');
  }
  const cl1 = v => Math.max(-1, Math.min(1, v));
  addEventListener('keydown', e => onKey(e, true)); addEventListener('keyup', e => onKey(e, false));
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  const ax = (p, n) => (p.some(k => keys[k]) ? 1 : 0) - (n.some(k => keys[k]) ? 1 : 0);

  // ---------------------------------------------------------------- physics step
  const _ah = new V3(), _d = new V3(), _vd = new V3(), _f = new V3(), _r = new V3(), _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _up = new V3(0, 1, 0);
  function goTo(tx, tz, ty, spd, Pm, out) { // fly towards a 3D point with WP-style speed limits; returns distance
    _d.set(tx - S.pos.x, ty - feetY(), tz - S.pos.z); const dist = _d.length(), hd = Math.hypot(_d.x, _d.z);
    const s = Math.min(spd, Math.sqrt(2 * 2.5 * hd) + 0.2), vy = THREE.MathUtils.clamp(_d.y * 1.2, -P.WP_SPD_DN, P.WP_SPD_UP);
    out.set(hd > 0.01 ? _d.x / hd * s : 0, vy, hd > 0.01 ? _d.z / hd * s : 0);
    return { dist, hd, dy: _d.y };
  }
  const yawTo = (tx, tz, hd) => hd > 3 ? THREE.MathUtils.clamp(angDiff(Math.atan2(tx - S.pos.x, tz - S.pos.z), S.yaw) * 2, -1, 1) * 60 * rad : 0;
  function step(dt) {
    if (S.mode === 'CRASHED') { S.crashT -= dt; drone.rotation.z = Math.min(1.2, drone.rotation.z + dt * 2); if (S.crashT <= 0) { resetToHome(); S.battery = Math.max(S.battery, 30); } return; }
    const Pf = keys.shift || S.ext.fast ? FAST : LOITER, E = S.ext;
    const fwd = _f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)), right = _r.set(-Math.cos(S.yaw), 0, Math.sin(S.yaw));
    let yawRate = 0; _vd.set(0, 0, 0);
    const aglNow = feetY() - surface(S.pos.x, S.pos.z), wpSpd = Math.min(17, P.WP_SPD);
    if (S.stickArm && aglNow > 2) S.stickArm = false;

    if (S.mode === 'LOITER' || S.mode === 'ALT_HOLD') {
      yawRate = -cl1(ax(['arrowright', 'e'], ['arrowleft', 'q']) + E.yaw) * Pf.yaw * rad;
      _vd.addScaledVector(fwd, cl1(ax(['w'], ['s']) + E.fwd) * Pf.h).addScaledVector(right, cl1(ax(['d'], ['a']) + E.right) * Pf.h); if (_vd.length() > Pf.h) _vd.setLength(Pf.h);
      const up = cl1(ax(['arrowup'], ['arrowdown']) + E.up); _vd.y = up * (up > 0 ? Pf.up : Pf.down); // centred stick = hold height (both modes)
      if (S.mode === 'ALT_HOLD') { _ah.copy(_vd); _vd.x = _vd.z = 0; _ah.y = 0; _ah.divideScalar(Pf.h); } // ALT HOLD: the sticks lean the drone, no position hold
    } else if (S.mode === 'TAKEOFF') {
      const left = S.takeoffTarget - feetY(); _vd.y = Math.min(P.WP_SPD_UP, Math.max(0.4, left * 1.5));
      if (left < 0.05) { if (S.mission) { S.mode = 'AUTO'; say('AUTO: flying to waypoint 1'); } else { S.mode = S.manual; say(S.manual === 'ALT_HOLD' ? 'ALT HOLD: holds altitude. The drone drifts. Use the keys to fly.' : S.vr ? 'LOITER: left stick climbs and yaws. Right stick flies.' : 'LOITER: W/A/S/D move · ↑/↓ altitude · ←/→ yaw'); } updateButtons(); }
    } else if (S.mode === 'AUTO') {
      const w = S.wp[S.wpi], r = goTo(w.x, w.z, homeGround() + w.alt, Math.min(17, w.speed ?? wpSpd), Pf, _vd);
      if (r.dy > 2 && aglNow < 15) { const k = 1 / Math.max(1, Math.hypot(_vd.x, _vd.z)); _vd.x *= k; _vd.z *= k; } // climb clear of obstacles first
      yawRate = yawTo(w.x, w.z, r.hd);
      if (r.dist < P.WP_RADIUS_M) {
        emit('wp_reached', { i: S.wpi }); S.wpi++;
        if (S.wpi >= S.wp.length) {
          S.mission = false; emit('mission_done');
          if (S.endAction === 'rth') setMode('RTL'); else if (S.endAction === 'land') setMode('LAND'); else { S.mode = S.manual; say('Mission complete. Mode: ' + (S.manual === 'ALT_HOLD' ? 'ALT HOLD' : 'LOITER')); }
          updateButtons();
        } else say(`Waypoint ${S.wpi} reached → ${S.wpi + 1}`, 2);
      }
    } else if (S.mode === 'RTL') {
      const R = S.rtl, ty = homeGround() + R.alt, spd = Math.min(17, P.RTL_SPEED_MS > 0 ? P.RTL_SPEED_MS : wpSpd), hd = Math.hypot(R.x - S.pos.x, R.z - S.pos.z);
      if (R.phase === 0) { _vd.y = THREE.MathUtils.clamp((ty - feetY()) * 1.2, -P.WP_SPD_DN, P.WP_SPD_UP); if (feetY() >= ty - 0.5) { R.phase = 1; } }
      if (R.phase === 1) { const r = goTo(R.x, R.z, ty, spd, Pf, _vd); yawRate = yawTo(R.x, R.z, r.hd); if (hd < 1) { R.phase = 2; R.loit = P.RTL_LOIT_TIME / 1000; say(`Over ${R.rally ? 'rally point R' + R.rally : 'home'}: loiter ${R.loit.toFixed(0)} s`); } }
      if (R.phase === 2) { goTo(R.x, R.z, ty, 2, Pf, _vd); _vd.y = 0; R.loit -= dt; if (R.loit <= 0) { R.phase = 3; } }
      if (R.phase === 3) {
        if (P.RTL_ALT_FINAL_M > 0) { const tf = homeGround() + P.RTL_ALT_FINAL_M; _vd.y = THREE.MathUtils.clamp((tf - feetY()) * 1.2, -P.WP_SPD_DN, P.WP_SPD_UP); if (Math.abs(tf - feetY()) < 0.3) { S.mode = S.manual; say(`RTL finished at RTL_ALT_FINAL_M = ${P.RTL_ALT_FINAL_M} m`); emit('rtl_done'); updateButtons(); } }
        else { S.mode = 'LAND'; emit('rtl_done'); updateButtons(); }
      }
    } else if (S.mode === 'SMART_RTL') {
      const p = S.srtl[S.srtlI]; if (!p) { S.mode = 'LAND'; updateButtons(); }
      else { const r = goTo(p[0], p[2], Math.max(p[1], feetY() - 0.0), wpSpd, Pf, _vd); yawRate = yawTo(p[0], p[2], r.hd); if (r.hd < 3) S.srtlI++; }
    } else if (S.mode === 'BRAKE') { _vd.set(0, 0, 0); }
    else if (S.mode === 'LAND') {
      _vd.y = aglNow > 10 ? -P.WP_SPD_DN : -0.5;
      _vd.addScaledVector(fwd, ax(['w'], ['s']) * 1.5).addScaledVector(right, ax(['d'], ['a']) * 1.5);
    }

    if (S.armed && S.mode !== 'DISARMED') {
      _d.copy(_vd).sub(S.vel).multiplyScalar(2.2);
      if (S.mode === 'ALT_HOLD') { _d.x = _ah.x * Pf.acc * 0.9 - S.vel.x * 0.12; _d.z = _ah.z * Pf.acc * 0.9 - S.vel.z * 0.12; } // lean = acceleration, only light drag: it keeps drifting
      const hA = Math.hypot(_d.x, _d.z), amax = S.mode === 'BRAKE' ? 8 : Pf.acc; if (hA > amax) { _d.x *= amax / hA; _d.z *= amax / hA; }
      _d.y = THREE.MathUtils.clamp(_d.y, -4, 4); S.acc.lerp(_d, 1 - Math.exp(-dt * 10));
      S.vel.addScaledVector(S.acc, dt); if (S.mode === 'ALT_HOLD') { const hv = Math.hypot(S.vel.x, S.vel.z); if (hv > 17) { S.vel.x *= 17 / hv; S.vel.z *= 17 / hv; } } S.pos.addScaledVector(S.vel, dt); S.yaw += yawRate * dt;
    } else S.acc.set(0, 0, 0);

    const mX = W / 2 - 15, mZ = H / 2 - 15;
    if (Math.abs(S.pos.x) > mX || Math.abs(S.pos.z) > mZ) { S.pos.x = THREE.MathUtils.clamp(S.pos.x, -mX, mX); S.pos.z = THREE.MathUtils.clamp(S.pos.z, -mZ, mZ); S.vel.x *= -0.2; S.vel.z *= -0.2; say('Edge of the scanned area.'); }

    // contact with ground, roofs and trees
    if (S.armed && S.mode !== 'DISARMED') {
      let sf = -1e9; const rr = 0.45; for (const [dx, dz] of [[0, 0], [rr, 0], [-rr, 0], [0, rr], [0, -rr]]) sf = Math.max(sf, surface(S.pos.x + dx, S.pos.z + dz));
      if (feetY() < sf) {
        const hv = Math.hypot(S.vel.x, S.vel.z), vv = -S.vel.y, obst = sf - world.gy(S.pos.x, S.pos.z);
        if (hv > 3 || vv > 3 || (obst > 0.6 && hv > 1.5)) return crash(obst > 0.6 ? `hit ${obst > 4 ? 'a tree or building' : 'an obstacle'} at ${hv.toFixed(1)} m/s` : `hit the ground at ${Math.max(hv, vv).toFixed(1)} m/s`);
        S.pos.y = sf + bottom(); S.vel.y = Math.max(0, S.vel.y); S.vel.x *= 0.5; S.vel.z *= 0.5;
        if (S.mode === 'LAND' || ((S.mode === 'LOITER' || S.mode === 'ALT_HOLD') && (keys.arrowdown || S.ext.up < -0.5))) { S.landedT += dt; if (S.landedT > (S.stickArm ? 10 : 0.6) || S.mode === 'LAND') { S.armed = false; S.stickArm = false; S.mode = 'DISARMED'; S.vel.set(0, 0, 0); S.landedT = 0; say(obst > 0.6 ? 'Landed on a roof or tree. Disarmed.' : 'Landed and disarmed.'); emit('landed', { obst, dHome: Math.hypot(S.pos.x - S.home.x, S.pos.z - S.home.z) }); updateButtons(); } }
      } else S.landedT = 0;
    }
    if (S.mode === 'DISARMED') { S.vel.set(0, 0, 0); const sf = surface(S.pos.x, S.pos.z); if (feetY() < sf || feetY() > sf + 0.05) S.pos.y = Math.max(sf, Math.min(feetY(), sf)) + bottom(); }

    // battery, trail, statistics
    if (S.armed) {
      const hv = Math.hypot(S.vel.x, S.vel.z);
      S.battery = Math.max(0, S.battery - dt * 100 / (ENDURANCE_MIN * 60) * (1 + 0.5 * (hv / 17) ** 2 + (S.vel.y > 0.5 ? 0.3 : 0)));
      if (S.battery < 20 && !S.lowBatWarned && !['RTL', 'LAND', 'SMART_RTL'].includes(S.mode)) { S.lowBatWarned = true; setMode('RTL'); say('Battery low (20 %). RTL activated.', 5, 'warn'); }
      if (S.battery < 6 && S.mode !== 'LAND') { setMode('LAND'); say('Battery critical. Forced landing.', 5, 'err'); }
      const last = S.trail[S.trail.length - 1]; if (Math.hypot(S.pos.x - last[0], S.pos.z - last[2], feetY() - last[1]) > 3 && S.mode !== 'SMART_RTL') S.trail.push([S.pos.x, feetY(), S.pos.z]);
      const st = S.stats; if (st) {
        const a = agl(), bd = bldDist(S.pos.x, S.pos.z), dp = Math.hypot(S.pos.x - S.home.x, S.pos.z - S.home.z), need = needBuf(a);
        st.maxAGL = Math.max(st.maxAGL, a); st.maxRel = Math.max(st.maxRel, relH()); st.maxDist = Math.max(st.maxDist, dp); st.path += Math.hypot(S.vel.x, S.vel.z) * dt;
        if (a > 2) { st.minBld = Math.min(st.minBld, bd); if (need && bd < need) st.maxBufViol = Math.max(st.maxBufViol, need - bd); if (dp > S.easa.vlos) st.vlosViol = Math.max(st.vlosViol, dp - S.easa.vlos); }
      }
      S.los.t -= dt; if (S.los.t <= 0) { S.los.t = 0.2; const o = losTo(S.pos.x, S.pos.y, S.pos.z); S.los.blocked = o != null && agl() > 0.5; S.los.obst = o ?? 0; }
      if (st && S.los.blocked) st.losBlocked = (st.losBlocked || 0) + dt;
    } else if (S.mode === 'DISARMED' && S.battery >= 20) S.lowBatWarned = false;
    if (!S.armed) S.los.blocked = false;
    pilot.rotation.y = Math.atan2(S.pos.x - pilot.position.x, S.pos.z - pilot.position.z);
    fenceCheck();

    // attitude: thrust vector tilts toward acceleration + drag
    const maxT = Math.tan(Pf.tilt * rad);
    _d.set((S.acc.x + 0.27 * S.vel.x) / 9.81, 0, (S.acc.z + 0.27 * S.vel.z) / 9.81);
    const tl = Math.hypot(_d.x, _d.z); if (tl > maxT) _d.multiplyScalar(maxT / tl);
    _d.y = 1; _d.normalize(); S.tilt.lerp(_d, 1 - Math.exp(-dt * 8)).normalize();
    _qy.setFromAxisAngle(_up, S.yaw); _q.setFromUnitVectors(_up, S.tilt);
    drone.position.copy(S.pos); drone.quaternion.copy(_q).multiply(_qy);
    stepPayload(dt);
  }
  // EASA horizontal buffer required at a given height (proxy: buildings stand for areas with people)
  function needBuf(h) { const s = S.easa.sub; return s === 'A3' ? 150 : s === 'A2' ? Math.max(30, h) : 0; }
  function attitude() { // degrees: roll right +, pitch nose-up +, yaw = compass heading
    const f = new V3(Math.sin(S.yaw), 0, Math.cos(S.yaw)), r = new V3(-Math.cos(S.yaw), 0, Math.sin(S.yaw));
    const pitch = -Math.atan2(S.tilt.dot(f), S.tilt.y) / rad, roll = Math.atan2(S.tilt.dot(r), S.tilt.y) / rad;
    let hdg = (180 - S.yaw / rad) % 360; if (hdg < 0) hdg += 360; return { roll, pitch, hdg };
  }

  // ---------------------------------------------------------------- cameras
  const CAMS = ['chase', 'pilot', 'gimbal', 'top', 'orbit'], _look = new V3(), _c = new V3(), _l = new V3(), _prev = new V3();
  function cycleCam() { setCam(CAMS[(CAMS.indexOf(S.cam) + 1) % CAMS.length]); }
  function setCam(c) {
    S.cam = c; controls.enabled = c === 'orbit' || c === 'inspect'; camera.fov = c === 'gimbal' ? 82 : 50; camera.updateProjectionMatrix(); camera.up.set(0, 1, 0);
    if (c === 'orbit') { controls.target.copy(S.pos); camera.position.copy(S.pos).add(_c.set(-25, 18, -25)); }
    if (c === 'inspect') { controls.target.copy(S.pos).add(_c.set(0, 0.1, 0)); camera.position.copy(S.pos).add(_c.set(Math.sin(S.yaw + 0.8) * 2.6, 1.1, Math.cos(S.yaw + 0.8) * 2.6)); controls.minDistance = 1.2; }
    else controls.minDistance = 6;
    pilot.visible = c !== 'pilot'; if (c === 'pilot') _look.copy(S.pos);
    _prev.copy(S.pos); if (c !== 'inspect') say(`Camera: ${c === 'gimbal' ? 'gimbal camera (Z/X tilt)' : c === 'pilot' ? 'pilot view: what you see with your eyes (B toggles the marker)' : c}`, 3);
  }
  function camStep(dt) {
    if (S.vr) return; // the headset moves the camera
    S.gimbal = THREE.MathUtils.clamp(S.gimbal + (ax(['x'], ['z']) + (S.ext.gimbal || 0)) * 45 * dt, -90, 20); // Z/X or a controller's D-pad
    const fwd = _f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw));
    if (S.cam === 'chase') {
      _c.copy(S.pos).addScaledVector(fwd, -7).add(_l.set(0, 2.6, 0)); _c.y = Math.max(_c.y, surface(_c.x, _c.z) + 1);
      camera.position.lerp(_c, 1 - Math.exp(-dt * 5)); camera.up.set(0, 1, 0); camera.lookAt(_l.copy(S.pos).addScaledVector(fwd, 4).add(_up));
    } else if (S.cam === 'gimbal') {
      camera.position.copy(S.pos).addScaledVector(fwd, 0.25).add(_l.set(0, -0.12, 0)); camera.up.set(0, 1, 0);
      const p = S.gimbal * rad; camera.lookAt(_l.copy(camera.position).add(_c.set(Math.sin(S.yaw) * Math.cos(p), Math.sin(p), Math.cos(S.yaw) * Math.cos(p))));
    } else if (S.cam === 'pilot') { // standing at the pad, head turning to follow the drone
      camera.position.copy(eyePos()); camera.up.set(0, 1, 0); _look.lerp(S.pos, 1 - Math.exp(-dt * 6)); camera.lookAt(_look);
    } else if (S.cam === 'top') { camera.position.set(S.pos.x, S.pos.y + 45, S.pos.z + 0.01); camera.up.set(0, 0, -1); camera.lookAt(S.pos); }
    else { camera.up.set(0, 1, 0); _c.copy(S.pos).sub(_prev); camera.position.add(_c); controls.target.add(_c); controls.update(); }
    _prev.copy(S.pos);
  }

  // ---------------------------------------------------------------- HUD (+ attitude indicator)
  const adi = $('#adi'), ag = adi.getContext('2d');
  // Mission Planner-style flight display: horizon + pitch ladder, roll arc, heading tape, speed (left) and altitude (right) tapes
  function drawHUD(roll, pitch, hdg, d) {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = adi.clientWidth, h = adi.clientHeight; if (!w || !h) return;
    if (adi.width !== Math.round(w * dpr) || adi.height !== Math.round(h * dpr)) { adi.width = Math.round(w * dpr); adi.height = Math.round(h * dpr); }
    ag.setTransform(dpr, 0, 0, dpr, 0, 0); ag.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2 + 6, ppd = h / 60, F = 'ui-monospace,Menlo,Consolas,monospace';
    // horizon
    ag.save(); ag.beginPath(); ag.rect(0, 0, w, h); ag.clip();
    ag.translate(cx, cy); ag.rotate(-roll * rad); ag.translate(0, pitch * ppd);
    const D = Math.hypot(w, h);
    let gr = ag.createLinearGradient(0, -D, 0, 0); gr.addColorStop(0, '#0a3f78'); gr.addColorStop(1, '#4aa3df'); ag.fillStyle = gr; ag.fillRect(-D, -D, 2 * D, D);
    gr = ag.createLinearGradient(0, 0, 0, D); gr.addColorStop(0, '#8a5a2b'); gr.addColorStop(1, '#3e2814'); ag.fillStyle = gr; ag.fillRect(-D, 0, 2 * D, D);
    ag.strokeStyle = '#fff'; ag.lineWidth = 1.5; ag.beginPath(); ag.moveTo(-D, 0); ag.lineTo(D, 0); ag.stroke();
    ag.font = `10px ${F}`; ag.fillStyle = '#fff'; ag.textBaseline = 'middle'; ag.lineWidth = 1.2;
    for (let p = -40; p <= 40; p += 5) { if (!p) continue; const y = -p * ppd; if (Math.abs(y + pitch * ppd) > h * 0.42) continue;
      const L = p % 10 ? w * 0.05 : w * 0.11; ag.beginPath(); ag.moveTo(-L, y); ag.lineTo(L, y); ag.stroke();
      if (!(p % 10)) { ag.textAlign = 'right'; ag.fillText(Math.abs(p), -L - 4, y); ag.textAlign = 'left'; ag.fillText(Math.abs(p), L + 4, y); } }
    ag.restore();
    // roll arc
    const R = Math.min(w * 0.3, h * 0.62); ag.strokeStyle = '#fff'; ag.lineWidth = 1.5;
    ag.beginPath(); ag.arc(cx, cy, R, -Math.PI / 2 - 60 * rad, -Math.PI / 2 + 60 * rad); ag.stroke();
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const t = (-90 + a) * rad, k = a % 30 ? 6 : 10;
      ag.beginPath(); ag.moveTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R); ag.lineTo(cx + Math.cos(t) * (R + k), cy + Math.sin(t) * (R + k)); ag.stroke(); }
    { const t = (-90 - roll) * rad, x = cx + Math.cos(t) * (R - 2), y = cy + Math.sin(t) * (R - 2), nx = Math.cos(t), ny = Math.sin(t);
      ag.fillStyle = '#ffd23a'; ag.beginPath(); ag.moveTo(x, y); ag.lineTo(x - nx * 10 - ny * 6, y - ny * 10 + nx * 6); ag.lineTo(x - nx * 10 + ny * 6, y - ny * 10 - nx * 6); ag.fill(); }
    // aircraft symbol
    ag.strokeStyle = '#ff2a1a'; ag.lineWidth = 3; ag.beginPath();
    ag.moveTo(cx - w * 0.16, cy); ag.lineTo(cx - w * 0.05, cy); ag.lineTo(cx - w * 0.025, cy + 8); ag.lineTo(cx, cy); ag.lineTo(cx + w * 0.025, cy + 8); ag.lineTo(cx + w * 0.05, cy); ag.lineTo(cx + w * 0.16, cy); ag.stroke();
    // heading tape (top)
    const th = 22, span = 70, pxd = w * 0.62 / span; ag.fillStyle = 'rgba(0,0,0,.45)'; ag.fillRect(0, 0, w, th);
    ag.save(); ag.beginPath(); ag.rect(w * 0.19, 0, w * 0.62, th); ag.clip(); ag.strokeStyle = '#fff'; ag.fillStyle = '#fff'; ag.lineWidth = 1; ag.font = `10px ${F}`; ag.textAlign = 'center'; ag.textBaseline = 'top';
    for (let a = Math.floor((hdg - span) / 5) * 5; a <= hdg + span; a += 5) { const x = cx + (a - hdg) * pxd, n = ((a % 360) + 360) % 360;
      ag.beginPath(); ag.moveTo(x, th); ag.lineTo(x, th - (n % 15 ? 4 : 8)); ag.stroke();
      if (!(n % 15)) ag.fillText({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n] ?? n, x, 2); }
    ag.restore();
    ag.fillStyle = '#000'; ag.fillRect(cx - 19, th - 2, 38, 15); ag.strokeStyle = '#fff'; ag.strokeRect(cx - 19, th - 2, 38, 15);
    ag.fillStyle = '#fff'; ag.font = `bold 11px ${F}`; ag.textAlign = 'center'; ag.textBaseline = 'middle'; ag.fillText(String(Math.round(hdg) % 360).padStart(3, '0'), cx, th + 5.5);
    // speed (left) and altitude (right) tapes
    const tape = (x, val, step, label, right) => {
      const tw = Math.max(46, w * 0.12), y0 = th + 16, y1 = h - 22, mid = (y0 + y1) / 2, pu = (y1 - y0) / (step * 8);
      ag.fillStyle = 'rgba(0,0,0,.4)'; ag.fillRect(x, y0, tw, y1 - y0);
      ag.save(); ag.beginPath(); ag.rect(x, y0, tw, y1 - y0); ag.clip(); ag.strokeStyle = '#fff'; ag.fillStyle = '#fff'; ag.lineWidth = 1; ag.font = `10px ${F}`; ag.textBaseline = 'middle'; ag.textAlign = right ? 'left' : 'right';
      for (let v = Math.floor((val - step * 5) / step) * step; v <= val + step * 5; v += step) { const y = mid - (v - val) * pu, ex = right ? x : x + tw;
        ag.beginPath(); ag.moveTo(ex, y); ag.lineTo(ex + (right ? 6 : -6), y); ag.stroke(); ag.fillText(Math.round(v), right ? x + 9 : x + tw - 9, y); }
      ag.restore();
      ag.fillStyle = '#000'; ag.fillRect(x, mid - 9, tw, 18); ag.strokeStyle = '#fff'; ag.strokeRect(x, mid - 9, tw, 18);
      ag.fillStyle = '#fff'; ag.font = `bold 11px ${F}`; ag.textAlign = 'center'; ag.fillText(val.toFixed(1), x + tw / 2, mid);
      ag.font = `9px ${F}`; ag.fillStyle = '#cfe3f2'; ag.textAlign = right ? 'right' : 'left'; ag.fillText(label, right ? w - 6 : 6, th / 2); // in the corner of the heading strip
      return tw;
    };
    tape(4, d.gs, 2, 'GS m/s', false); const tw = Math.max(46, w * 0.12); tape(w - tw - 4, d.alt, 5, 'ALT m', true);
    // bottom status line
    ag.fillStyle = 'rgba(0,0,0,.5)'; ag.fillRect(0, h - 18, w, 18); ag.font = `bold 11px ${F}`; ag.textBaseline = 'middle';
    ag.textAlign = 'left'; ag.fillStyle = d.bat < 20 ? '#ff6b5b' : d.bat < 35 ? '#ffcf6b' : '#7cf29a'; ag.fillText(`Bat ${d.bat.toFixed(0)}%`, 6, h - 9);
    ag.textAlign = 'center'; ag.fillStyle = '#fff'; ag.fillText(d.mode, cx, h - 9);
    ag.textAlign = 'right'; ag.fillStyle = '#fff'; ag.fillText(`${d.dist.toFixed(0)} m>H  VS ${d.vs >= 0 ? '+' : ''}${d.vs.toFixed(1)}`, w - 6, h - 9);
    if (!d.armed) { const fs = Math.round(Math.max(14, w * 0.045)), txt = d.mode === 'CRASHED' ? 'CRASHED' : 'DISARMED', y = cy + h * 0.2;
      ag.font = `bold ${fs}px ${F}`; ag.textAlign = 'center'; const tw2 = ag.measureText(txt).width;
      ag.fillStyle = 'rgba(0,0,0,.6)'; ag.fillRect(cx - tw2 / 2 - 8, y - fs * 0.7, tw2 + 16, fs * 1.4); ag.fillStyle = '#ff3b2f'; ag.fillText(txt, cx, y); }
  }
  function warnings(a = agl(), dH = Math.hypot(S.pos.x - S.home.x, S.pos.z - S.home.z)) {
    const warn = [];
    if (a > 120) warn.push('Above 120 m AGL: open-category limit');
    const need = needBuf(a), bd = bldDist(S.pos.x, S.pos.z); if (S.armed && a > 2 && need && bd < need) warn.push(`${S.easa.sub}: ${bd.toFixed(0)} m from buildings (need ${need.toFixed(0)} m)`);
    if (S.armed && dH > S.easa.vlos) warn.push(`Beyond your VLOS guide (${S.easa.vlos} m)`);
    if (S.los.blocked) warn.push(`Line of sight blocked by ${S.los.obst > 3 ? 'trees or a building' : 'the ground'}: you cannot see the drone`);
    if (P.FENCE_ENABLE === 1 && S.armed) { const fs = fenceState(); if (!fs.out.length) { const m = fenceMarginLeft(); if (m < 15) warn.push(`Fence ${m.toFixed(0)} m away`); } }
    return warn;
  }
  function hud() {
    const rh = relH(), a = agl(), dH = Math.hypot(S.pos.x - S.home.x, S.pos.z - S.home.z), hs = Math.hypot(S.vel.x, S.vel.z), at = attitude();
    const bat = S.battery, bc = bat < 20 ? '#ff6b5b' : bat < 35 ? '#ffcf6b' : '#7cf29a';
    const mode = S.mode === 'AUTO' ? `AUTO ${S.wpi + 1}/${S.wp.length}` : S.mode.replace('_', ' '), warn = warnings(a, dH);
    const pv = S.cam === 'pilot' ? pilotInfo() : null;
    $('#simdata').innerHTML =
      `<span class="mode m-${S.mode}">${mode}</span> · ${S.easa.cls} / ${S.easa.sub}${P.FENCE_ENABLE ? ' · fence on' : ''} · Roll <b>${at.roll.toFixed(0)}°</b> Pitch <b>${at.pitch.toFixed(0)}°</b>` +
      (pv ? `<br>Pilot view: <b>${pv.dist.toFixed(0)}</b> m away, ~<b>${pv.px < 1 ? '<1' : pv.px.toFixed(0)}</b> px wide · ${pv.aspect}` : '') + (warn.length ? `<div class="warn">⚠ ${warn.join('<br>⚠ ')}</div>` : '');
    $('#simmsg').textContent = S.msgT > 0 ? S.msg : '';
    $('#qAlt').textContent = rh.toFixed(1); $('#qAgl').textContent = a.toFixed(1); $('#qGs').textContent = hs.toFixed(1);
    $('#qVs').textContent = S.vel.y.toFixed(1); $('#qDist').textContent = dH.toFixed(0); const qb = $('#qBat'); qb.textContent = bat.toFixed(0); qb.style.color = bc;
    drawHUD(at.roll, at.pitch, at.hdg, { gs: hs, alt: rh, vs: S.vel.y, dist: dH, bat, mode, armed: S.armed });
    updatePayloadUI();
  }
  function pilotInfo() {
    const e = eyePos(), dist = e.distanceTo(S.pos), px = 0.81 / Math.max(dist, 0.1) / (2 * Math.tan(camera.fov * rad / 2)) * innerHeight;
    const away = Math.atan2(S.pos.x - e.x, S.pos.z - e.z), rel = Math.abs(angDiff(S.yaw, away)) / rad; // 0 = tail towards you
    const aspect = rel < 45 ? 'tail-in (sticks feel normal)' : rel > 135 ? 'nose-in: left and right are reversed!' : `side-on (nose to your ${angDiff(S.yaw, away) > 0 ? 'left' : 'right'})`;
    return { dist, px, rel, aspect, noseIn: rel > 135 };
  }
  // drone marker ring for the pilot view (a training aid: the real drone has no ring)
  const mark = document.createElement('div'); mark.id = 'pilotMark'; document.body.appendChild(mark);
  const _mp = new V3();
  function placeMark() {
    const on = S.active && S.cam === 'pilot' && S.mark && !S.vr; mark.hidden = !on; if (!on) return;
    _mp.copy(S.pos).project(camera); if (_mp.z > 1) { mark.hidden = true; return; }
    mark.style.transform = `translate(${(_mp.x + 1) / 2 * innerWidth}px, ${(1 - _mp.y) / 2 * innerHeight}px)`; mark.classList.toggle('blocked', S.los.blocked);
  }
  function fenceMarginLeft() {
    let m = 1e9; const h = relH();
    if (bit(1)) m = Math.min(m, P.FENCE_ALT_MAX - h);
    if (bit(2)) m = Math.min(m, P.FENCE_RADIUS - Math.hypot(S.pos.x - S.home.x, S.pos.z - S.home.z));
    if (bit(4)) { if (S.fence.incl.length >= 3) m = Math.min(m, polyDist(S.pos.x, S.pos.z, S.fence.incl)); for (const ex of S.fence.excl) if (ex.length >= 3) m = Math.min(m, polyDist(S.pos.x, S.pos.z, ex)); }
    return m;
  }

  // ---------------------------------------------------------------- map (mission / fence / rally tools)
  const map = $('#simmap'), cv = $('#mapcv'), g = cv.getContext('2d'), view = { cx: 0, cz: 0, s: 2.2 };
  let collapsed = false; const isOpen = () => !map.hidden && !collapsed; // collapsed = header + flight data only
  const w2p = (x, z) => [(x - view.cx) / view.s + cv.width / 2, (z - view.cz) / view.s + cv.height / 2];
  const p2w = (px, py) => [(px - cv.width / 2) * view.s + view.cx, (py - cv.height / 2) * view.s + view.cz];
  function polyPath(pts) { g.beginPath(); pts.forEach((p, i) => { const [x, y] = w2p(p[0], p[1]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
  function dot(x, y, r, fill, label, lc = '#fff') { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); if (label != null) { g.fillStyle = lc; g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x, y + 0.5); } }
  function drawMap() {
    if (!isOpen() || $('#mapcv').hidden) return;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#25302a'; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(1 / view.s, 0, 0, 1 / view.s, cv.width / 2 - view.cx / view.s, cv.height / 2 - view.cz / view.s);
    g.imageSmoothingEnabled = view.s > 1.2; g.drawImage(mapImage, -W / 2, -H / 2, W, H);
    const bm = S.easa.sub === 'A3' ? 150 : S.easa.sub === 'A2' ? 30 : 0;
    if (S.overlay.buffer && bm) { g.imageSmoothingEnabled = true; g.drawImage(bufferImage(bm), -W / 2, -H / 2, DNX * DG, DNZ * DG); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const [hx, hy] = w2p(S.home.x, S.home.z);
    if (S.overlay.vlos) { g.strokeStyle = 'rgba(255,255,255,.75)'; g.setLineDash([3, 5]); g.lineWidth = 1.5; g.beginPath(); g.arc(hx, hy, S.easa.vlos / view.s, 0, 7); g.stroke(); g.setLineDash([]); }
    // fence
    const fon = P.FENCE_ENABLE === 1, fa = fon ? 1 : 0.5;
    if (bit(2)) { g.strokeStyle = `rgba(47,183,255,${fa})`; g.lineWidth = 2; g.setLineDash(fon ? [] : [8, 6]); g.beginPath(); g.arc(hx, hy, P.FENCE_RADIUS / view.s, 0, 7); g.stroke(); g.setLineDash([]); }
    if (S.fence.incl.length) { polyPath(S.fence.incl); g.fillStyle = `rgba(47,209,107,${0.12 * fa})`; if (S.fence.incl.length >= 3) g.fill(); g.strokeStyle = `rgba(47,209,107,${fa})`; g.lineWidth = 2.5; g.setLineDash(fon ? [] : [8, 6]); g.stroke(); g.setLineDash([]);
      if (S.tool === 'fence') S.fence.incl.forEach(p => { const [x, y] = w2p(...p); dot(x, y, 4.5, '#2fd16b'); }); }
    S.fence.excl.forEach((ex, k) => { polyPath(ex); g.fillStyle = `rgba(255,74,61,${0.22 * fa})`; if (ex.length >= 3) g.fill(); g.strokeStyle = `rgba(255,74,61,${fa})`; g.lineWidth = 2; g.stroke();
      if (S.tool === 'excl') ex.forEach(p => { const [x, y] = w2p(...p); dot(x, y, 4, '#ff4a3d'); }); });
    // mission
    g.lineWidth = 2; g.strokeStyle = '#29d3ff'; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(hx, hy); for (const w of S.wp) g.lineTo(...w2p(w.x, w.z)); g.stroke(); g.setLineDash([]);
    S.wp.forEach((w, i) => { const [x, y] = w2p(w.x, w.z); dot(x, y, 9, S.mission && i === S.wpi ? '#ff9f1c' : '#0b6e8a', i + 1); if (view.s < 3) { g.font = '10px system-ui'; g.fillStyle = '#e8f8ff'; g.fillText(`${w.alt} m`, x, y + 17); } });
    S.rally.forEach((r, i) => { const [x, y] = w2p(r.x, r.z); dot(x, y, 9, '#7b2cbf', 'R' + (i + 1)); if (view.s < 3) { g.font = '10px system-ui'; g.fillStyle = '#f3e8ff'; g.fillText(`${r.alt} m`, x, y + 17); } if (P.RALLY_LIMIT_KM > 0 && S.tool === 'rally') { g.strokeStyle = 'rgba(199,125,255,.6)'; g.setLineDash([2, 4]); g.beginPath(); g.arc(x, y, P.RALLY_LIMIT_KM * 1000 / view.s, 0, 7); g.stroke(); g.setLineDash([]); } });
    dot(hx, hy, 9, '#ffd23a', 'H', '#222');
    if (S.trail.length > 1 && S.armed) { g.strokeStyle = 'rgba(255,71,87,.7)'; g.lineWidth = 1.5; g.beginPath(); S.trail.forEach((p, i) => { const [x, y] = w2p(p[0], p[2]); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); }
    const [dx, dy] = w2p(S.pos.x, S.pos.z); g.save(); g.translate(dx, dy); g.rotate(-S.yaw + Math.PI);
    g.fillStyle = '#ff4757'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke(); g.restore();
    const m = niceLen(view.s * 100), px = m / view.s; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(8, cv.height - 24, px + 50, 18);
    g.fillStyle = '#fff'; g.fillRect(12, cv.height - 13, px, 3); g.font = '11px system-ui'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, px + 16, cv.height - 13);
    const legend = bm && S.overlay.buffer ? `${S.easa.sub} buffer: ${S.easa.sub === 'A3' ? '150 m' : '30 m'} from buildings (shaded)` : '';
    if (legend) { g.font = '11px system-ui'; const tw = g.measureText(legend).width; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(cv.width - tw - 16, 6, tw + 10, 18); g.fillStyle = '#ffd39a'; g.textAlign = 'right'; g.fillText(legend, cv.width - 11, 15); }
    cv.title = mapInfo(); // tool hint on hover (no text line on top of the planner)
  }
  const niceLen = v => { const p = 10 ** Math.floor(Math.log10(v)), n = v / p; return (n < 2 ? 1 : n < 5 ? 2 : 5) * p; };
  function routeLen() { let L = 0, px = S.home.x, pz = S.home.z; for (const w of S.wp) { L += Math.hypot(w.x - px, w.z - pz); px = w.x; pz = w.z; } return L + (S.endAction === 'rth' && S.wp.length ? Math.hypot(px - S.home.x, pz - S.home.z) : 0); }
  function mapInfo() {
    if (S.tool === 'home') return 'Click the map to set the home point and pilot position';
    if (S.tool === 'none') return 'Drag to pan. Scroll to zoom.';
    if (S.tool === 'fence') return `Inclusion polygon: ${S.fence.incl.length} points · click to add · drag to move · right-click to delete`;
    if (S.tool === 'excl') return `Exclusion zone ${S.fence.excl.length}: click to add corners · "New zone" starts another`;
    if (S.tool === 'rally') return `${S.rally.length} rally points · click to add · drag to move · right-click to delete`;
    return S.wp.length ? `${S.wp.length} waypoints · ${routeLen().toFixed(0)} m · ~${(routeLen() / Math.min(17, P.WP_SPD) / 60 + 0.5).toFixed(1)} min` : 'Click to add waypoints · drag to move · right-click to delete';
  }
  function editable() {
    if (S.tool === 'wp') return S.wp.map(w => [w.x, w.z, w]);
    if (S.tool === 'fence') return S.fence.incl.map((p, i) => [p[0], p[1], { arr: S.fence.incl, i }]);
    if (S.tool === 'excl') { const ex = S.fence.excl[S.fence.excl.length - 1] || []; return ex.map((p, i) => [p[0], p[1], { arr: ex, i }]); }
    if (S.tool === 'rally') return S.rally.map(r => [r.x, r.z, r]);
    return [];
  }
  function hit(px, py) { const E = editable(); for (let i = E.length - 1; i >= 0; i--) { const [x, y] = w2p(E[i][0], E[i][1]); if (Math.hypot(x - px, y - py) < 11) return E[i][2]; } return null; }
  function moveItem(it, x, z) { if (it.arr) { it.arr[it.i][0] = x; it.arr[it.i][1] = z; } else { it.x = x; it.z = z; } }
  function deleteItem(it) {
    if (it.arr) it.arr.splice(it.i, 1);
    else if (S.tool === 'wp') S.wp.splice(S.wp.indexOf(it), 1); else if (S.tool === 'rally') S.rally.splice(S.rally.indexOf(it), 1);
  }
  function addAt(x, z) {
    if (S.tool === 'home') { if (S.mode === 'DISARMED') { S.home.set(x, 0, z); resetToHome(); say('Home point set. The drone and pilot move there.'); emit('home_moved'); } else say('Land first to move home.'); S.tool = 'wp'; syncTools(); }
    else if (S.tool === 'wp') { if (S.mission) return; S.wp.push({ x, z, alt: S.alt, speed: Math.min(17, P.WP_SPD) }); emit('wp_added'); }
    else if (S.tool === 'fence') { S.fence.incl.splice(bestInsert(S.fence.incl, x, z), 0, [x, z]); emit('fence_edit'); }
    else if (S.tool === 'excl') { if (!S.fence.excl.length) S.fence.excl.push([]); const ex = S.fence.excl[S.fence.excl.length - 1]; ex.splice(bestInsert(ex, x, z), 0, [x, z]); emit('fence_edit'); }
    else if (S.tool === 'rally') { S.rally.push({ x, z, alt: S.rallyAlt }); emit('rally_added'); }
  }
  function bestInsert(pts, x, z) { // insert a new polygon corner on the nearest edge so the outline does not cross itself
    if (pts.length < 3) return pts.length; let bi = pts.length, bd = 1e18;
    for (let i = 0; i < pts.length; i++) { const d = segDist(x, z, pts[i], pts[(i + 1) % pts.length]); if (d < bd) { bd = d; bi = i + 1; } } return bi;
  }
  let drag = null;
  const ev2p = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('pointerdown', e => {
    const [px, py] = ev2p(e), it = hit(px, py);
    if (e.button === 2) { if (it && !(S.tool === 'wp' && S.mission)) { deleteItem(it); changed(); } return; }
    drag = { px, py, it, cx: view.cx, cz: view.cz, moved: false }; cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return; const [px, py] = ev2p(e);
    if (Math.hypot(px - drag.px, py - drag.py) > 4) drag.moved = true; if (!drag.moved) return;
    if (drag.it && !(S.tool === 'wp' && S.mission)) { const [x, z] = p2w(px, py); moveItem(drag.it, x, z); changed(); }
    else { view.cx = drag.cx - (px - drag.px) * view.s; view.cz = drag.cz - (py - drag.py) * view.s; drawMap(); }
  });
  cv.addEventListener('pointerup', () => { if (drag && !drag.moved && !drag.it) { const [x, z] = p2w(drag.px, drag.py); if (Math.abs(x) < W / 2 - 15 && Math.abs(z) < H / 2 - 15) { addAt(x, z); changed(); } } drag = null; });
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const [px, py] = ev2p(e), [x, z] = p2w(px, py), k = Math.exp(e.deltaY * 0.0015);
    view.s = THREE.MathUtils.clamp(view.s * k, 0.25, Math.max(W / cv.width, H / cv.height) * 1.05);
    view.cx = x - (px - cv.width / 2) * view.s; view.cz = z - (py - cv.height / 2) * view.s; drawMap();
  }, { passive: false });
  function changed() { rebuildPath(); rebuildFence(); rebuildRally(); drawMap(); updateButtons(); }
  function toggleMap(show = !isOpen()) {
    if (S.active) { map.hidden = false; collapsed = !show; } else { map.hidden = !show; collapsed = false; } // while flying the flight data stays on screen
    map.classList.toggle('collapsed', collapsed); const b = $('#bCloseMap'); b.textContent = collapsed ? '▴' : '▾'; b.title = collapsed ? 'Open the planner (M)' : 'Collapse to flight data (M)';
    applyLayout(); if (isOpen()) { sizeMap(); drawMap(); }
  }
  // ---- planner layout: floating (drag the top-left corner to resize) or docked as a sidebar on the right (drag its left edge)
  const LAY = Object.assign({ dock: false, mw: 560, mh: 300, dw: 440 }, (() => { try { return JSON.parse(localStorage.getItem('ljb-planner')) || {}; } catch { return {}; } })());
  const wrap = $('#mapwrap'), grip = $('#mapGrip'), root = document.documentElement;
  function applyLayout() {
    LAY.mw = THREE.MathUtils.clamp(LAY.mw, 380, Math.max(380, innerWidth - 40)); LAY.mh = THREE.MathUtils.clamp(LAY.mh, 180, Math.max(180, innerHeight - 220)); LAY.dw = THREE.MathUtils.clamp(LAY.dw, 340, Math.max(340, Math.min(900, innerWidth - 300)));
    map.classList.toggle('dock', LAY.dock && !collapsed); $('#bDock').textContent = LAY.dock ? '⧉ Float' : '⇤ Dock'; $('#bDock').title = LAY.dock ? 'Float as a window again' : 'Dock as a sidebar on the left';
    root.style.setProperty('--mw', LAY.mw + 'px'); root.style.setProperty('--mh', (LAY.dock ? Math.round(Math.min(LAY.dw * 0.8, innerHeight * 0.5)) : LAY.mh) + 'px'); root.style.setProperty('--dw', LAY.dw + 'px');
    const dockW = LAY.dock && isOpen() ? LAY.dw : 0; root.style.setProperty('--dockw', dockW + 'px');
    if (window.__dockW !== dockW) { window.__dockW = dockW; dispatchEvent(new Event('resize')); } // the 3D view gives the sidebar its space
    sizeMap();
  }
  function sizeMap() { if (!isOpen()) return; const w = Math.max(200, Math.round(wrap.clientWidth)), h = Math.max(120, Math.round(wrap.clientHeight)); if (w !== cv.width || h !== cv.height) { cv.width = w; cv.height = h; drawMap(); } }
  function saveLayout() { try { localStorage.setItem('ljb-planner', JSON.stringify(LAY)); } catch {} }
  new ResizeObserver(sizeMap).observe(wrap); new MutationObserver(applyLayout).observe(map, { attributes: true, attributeFilter: ['hidden'] });
  grip.onpointerdown = e => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); const x0 = e.clientX, y0 = e.clientY, w0 = LAY.dock ? LAY.dw : LAY.mw, h0 = LAY.mh;
    grip.onpointermove = m => { const w = w0 + (m.clientX - x0); if (LAY.dock) LAY.dw = w; else { LAY.mw = w; LAY.mh = h0 + (y0 - m.clientY); } applyLayout(); }; // grip on the right edge (planner on the left)
    grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; saveLayout(); };
  };
  $('#bDock').onclick = () => { LAY.dock = !LAY.dock; applyLayout(); saveLayout(); };
  addEventListener('resize', () => { if (!map.hidden) { applyLayout(); } });
  applyLayout();

  // ---- toolbars
  const TABS = { mission: ['wp'], fence: ['fence', 'excl'], rally: ['rally'], check: [], easa: [], scene: [], light: [] };
  let tab = 'mission';
  function setTab(t) {
    if (!isOpen()) toggleMap(true); // auto-show the planner when switching tabs
    tab = t; document.querySelectorAll('#simmap .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('#simmap .pane').forEach(p => p.hidden = p.dataset.pane !== t);
    $('#mapcv').hidden = ['check', 'light'].includes(t); $('#mapwrap').style.display = $('#mapcv').hidden ? 'none' : '';
    S.tool = TABS[t].length ? (TABS[t].includes(S.tool) ? S.tool : TABS[t][0]) : (S.tool === 'home' ? 'home' : 'none');
    if (t === 'check') renderCheck();
    syncTools(); drawMap();
  }
  function syncTools() { document.querySelectorAll('#simmap [data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === S.tool)); drawMap(); }
  document.querySelectorAll('#simmap .tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  document.querySelectorAll('#simmap [data-tool]').forEach(b => b.onclick = () => { S.tool = S.tool === b.dataset.tool && b.dataset.tool === 'home' ? 'wp' : b.dataset.tool; syncTools(); });
  function updateButtons() {
    modeBtns(); const b = $('#bStart'); if (!b) return;
    b.textContent = S.mission ? (S.paused ? 'Resume' : 'Pause') : S.armed ? 'Fly mission (AUTO)' : 'Take off & fly mission';
    $('#bClear').disabled = $('#bUndo').disabled = S.mission;
  }
  $('#bStart').onclick = () => S.mission ? pauseMission() : startMission();
  $('#bUndo').onclick = () => { S.wp.pop(); changed(); };
  $('#bClear').onclick = () => { S.wp.length = 0; changed(); };
  $('#bFit').onclick = () => { view.s = Math.max(W / cv.width, H / cv.height) * 1.02; view.cx = 0; view.cz = 0; drawMap(); };
  $('#bCloseMap').onclick = () => toggleMap(false);
  $('#wpAlt').onchange = e => { S.alt = THREE.MathUtils.clamp(+e.target.value || 40, 2, 500); if ($('#wpAll').checked) { for (const w of S.wp) w.alt = S.alt; changed(); } };
  $('#wpSpd').onchange = e => { const v = THREE.MathUtils.clamp(+e.target.value || 10, 0.5, 17); if ($('#wpAll').checked) { for (const w of S.wp) w.speed = v; changed(); } S.speed = v; };
  $('#wpEnd').onchange = e => { S.endAction = e.target.value; drawMap(); };
  $('#rallyAlt').onchange = e => { S.rallyAlt = THREE.MathUtils.clamp(+e.target.value || 30, 5, 500); };
  $('#bFenceClear').onclick = () => { S.fence.incl = []; S.fence.excl = []; changed(); };
  $('#bExclNew').onclick = () => { S.tool = 'excl'; S.fence.excl.push([]); syncTools(); changed(); };
  $('#bFenceAuto').onclick = () => { // a box around the mission (+60 m), handy starting point
    const pts = [[S.home.x, S.home.z], ...S.wp.map(w => [w.x, w.z])]; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const m = 60; S.fence.incl = [[x0 - m, z0 - m], [x1 + m, z0 - m], [x1 + m, z1 + m], [x0 - m, z1 + m]]; S.tool = 'fence'; syncTools(); emit('fence_edit'); changed();
  };
  $('#bRallyClear').onclick = () => { S.rally = []; changed(); };
  $('#easaClass').onchange = e => { S.easa.cls = e.target.value; const subs = CLASSES[S.easa.cls].subs; if (!subs.includes(S.easa.sub)) S.easa.sub = subs[subs.length - 1]; syncEasa(); emit('easa'); };
  $('#easaSub').onchange = e => { S.easa.sub = e.target.value; syncEasa(); emit('easa'); };
  $('#vlos').onchange = e => { S.easa.vlos = THREE.MathUtils.clamp(+e.target.value || 500, 50, 2000); drawMap(); };
  $('#ovBuf').onchange = e => { S.overlay.buffer = e.target.checked; drawMap(); };
  $('#ovVlos').onchange = e => { S.overlay.vlos = e.target.checked; drawMap(); };
  function syncEasa() {
    const cs = $('#easaClass'), ss = $('#easaSub'); cs.value = S.easa.cls;
    ss.innerHTML = CLASSES[S.easa.cls].subs.map(s => `<option value="${s}">${s}</option>`).join(''); ss.value = S.easa.sub;
    $('#easaInfo').textContent = SUBS[S.easa.sub].text; drawMap();
  }
  { const cs = $('#easaClass'); cs.innerHTML = Object.entries(CLASSES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join(''); syncEasa(); }

  // ---- parameter table (filtered per tab: Mission → RTL + Waypoints, Fence → Geofence, Rally → Rally)
  const TAB_GROUPS = { mission: ['RTL', 'Waypoints'], fence: ['Geofence'], rally: ['Rally'] };
  const paramTbl = document.createElement('table'); paramTbl.id = 'paramList';
  let paramFilter = null; // which groups to show (null = all)
  function renderParams() {
    let html = '', grp = '';
    for (const p of PARAMS) {
      if (paramFilter && !paramFilter.includes(p.g)) continue;
      if (p.g !== grp) { grp = p.g; html += `<tr class="grp"><td colspan="3">${grp}</td></tr>`; }
      let input;
      if (p.values) input = `<select data-p="${p.n}">${Object.entries(p.values).map(([v, t]) => `<option value="${v}" ${+v === P[p.n] ? 'selected' : ''}>${v}: ${t}</option>`).join('')}</select>`;
      else if (p.bits) input = `<input data-p="${p.n}" type="number" value="${P[p.n]}" min="0" max="15" step="1" style="width:46px"> ` + Object.entries(p.bits).map(([b, t]) => `<label class="bit"><input type="checkbox" data-bit="${b}" data-of="${p.n}" ${P[p.n] & b ? 'checked' : ''}>${t}</label>`).join('');
      else input = `<input data-p="${p.n}" type="number" value="${P[p.n]}" step="any" min="${p.min}" max="${p.max}"> ${p.unit || ''}`;
      html += `<tr${P[p.n] !== p.def ? ' class="chg"' : ''}><td><code>${p.n}</code>${p.old ? `<div class="old">4.6: ${p.old}</div>` : ''}</td><td>${input}</td><td class="pd">${p.d}${p.def !== undefined ? ` <i>Default ${p.def}</i>` : ''}</td></tr>`;
    }
    paramTbl.innerHTML = html;
    paramTbl.querySelectorAll('[data-p]').forEach(el => el.onchange = () => setParam(el.dataset.p, +el.value));
    paramTbl.querySelectorAll('[data-bit]').forEach(el => el.onchange = () => { const n = el.dataset.of, b = +el.dataset.bit; setParam(n, el.checked ? (P[n] | b) : (P[n] & ~b)); });
  }
  // Move the shared param table into whichever paramSection the user opens, filtering by tab
  document.querySelectorAll('.paramSection').forEach(d => d.addEventListener('toggle', () => {
    if (d.open) {
      const pane = d.closest('[data-pane]'); const paneId = pane?.dataset.pane || '';
      paramFilter = TAB_GROUPS[paneId] || null;
      const host = d.querySelector('.paramHost'); if (host && paramTbl.parentNode !== host) { host.appendChild(paramTbl); } renderParams();
    }
  }));
  document.querySelectorAll('.bParamReset2').forEach(b => b.onclick = () => { for (const p of PARAMS) P[p.n] = p.def; changed(); renderParams(); say('All parameters reset to ArduPilot defaults.'); emit('param', {}); });
  document.querySelectorAll('.bParamExport2').forEach(b => b.onclick = () => download('ljungbyhed-fence-rally.param', PARAMS.map(p => `${p.n},${P[p.n]}`).join('\n') + '\n'));
  function setParam(n, v) {
    const d = PDEF[n]; if (!d || !isFinite(v)) return;
    if (d.min !== undefined) v = Math.min(d.max, Math.max(d.min, v)); if (d.values && !(v in d.values)) return; if (d.bits) v = Math.max(0, Math.min(15, Math.round(v)));
    P[n] = v; say(`${n} = ${v}`, 2); emit('param', { n, v }); changed(); renderParams();
  }

  // ---- pre-flight check (mission validator)
  function preflight() {
    const R = [], add = (lvl, title, text) => R.push({ lvl, title, text }), hg = homeGround();
    const cls = CLASSES[S.easa.cls], sub = S.easa.sub, need = sub === 'A3' ? 150 : sub === 'A2' ? 30 : 0;
    add(cls.subs.includes(sub) ? 'ok' : 'fail', 'Class and subcategory', `${S.easa.cls} can fly in ${cls.subs.join(' or ')}. You selected ${sub}: ${SUBS[sub].text}`);
    add('warn', ...(LOC.airspace || ['Airspace: Ljungbyhed (ESTL)', 'This area is within 5 km of the runway. You need permission from air traffic services, or you must fly under the conditions of the local UAS zone (TFHS Ljungbyhed). Check LFV Drönarkarta and NOTAMs before every flight.']));
    if (!S.wp.length) { add('fail', 'Mission', 'No waypoints yet.'); return R; }
    // height above ground along the route (120 m from the closest point of the earth's surface)
    let maxAGL = 0, worst = null, minBld = 1e9, worstB = null, maxD = 0, rtlClear = 1e9;
    const legs = [[S.home.x, S.home.z, S.wp[0].alt], ...S.wp.map(w => [w.x, w.z, w.alt])];
    if (S.endAction === 'rth') legs.push([S.home.x, S.home.z, Math.max(P.RTL_ALT_M, S.wp[S.wp.length - 1].alt)]);
    for (let i = 1; i < legs.length; i++) {
      const [x0, z0, a0] = legs[i - 1], [x1, z1, a1] = legs[i], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 8));
      for (let k = 0; k <= n; k++) {
        const t = k / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, h = hg + a0 + (a1 - a0) * t, ag = h - world.gy(x, z), clr = h - surface(x, z);
        if (ag > maxAGL) { maxAGL = ag; worst = i; } if (clr < rtlClear) rtlClear = clr;
        const bd = bldDist(x, z), nb = sub === 'A2' ? Math.max(30, ag) : need; if (ag > 2 && nb && bd - nb < minBld) { minBld = bd - nb; worstB = { i, bd, nb }; }
        maxD = Math.max(maxD, Math.hypot(x - S.home.x, z - S.home.z));
      }
    }
    add(maxAGL <= 120 ? 'ok' : 'fail', 'Max height 120 m', `Highest point on the route: ${maxAGL.toFixed(0)} m above the ground${maxAGL > 120 ? ` (leg ${worst}). Lower it. The limit is 120 m from the nearest point of the ground.` : '.'}`);
    if (need) add(minBld >= 0 ? 'ok' : 'fail', `${sub} distance`, minBld >= 0 ? `The route stays at least ${need === 150 ? '150 m from built-up areas' : '30 m (1:1 rule) from buildings'} (buildings stand in for places where people can be).` : `Leg ${worstB.i} passes ${worstB.bd.toFixed(0)} m from buildings. ${sub} needs ${worstB.nb.toFixed(0)} m. Move the waypoint, or verify that no uninvolved people are in the area.`);
    else add('ok', `${sub} distance`, 'A1: no fixed distance. Never fly over assemblies of people.');
    add(rtlClear > 5 ? 'ok' : 'fail', 'Obstacle clearance', `Lowest clearance above roofs and trees on the route: ${rtlClear.toFixed(0)} m.`);
    let losBad = []; { const hg2 = homeGround(); for (let i = 1; i < legs.length; i++) { const [x0, z0, a0] = legs[i - 1], [x1, z1, a1] = legs[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 15));
      for (let k = 0; k <= n; k++) { const t = k / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (losTo(x, hg2 + a0 + (a1 - a0) * t, z) != null) { losBad.push(i); break; } } } }
    add(losBad.length ? 'warn' : 'ok', 'Line of sight from the pilot', losBad.length ? `Trees, buildings or terrain block your view on leg(s) ${[...new Set(losBad)].join(', ')}. Fly higher, change the route, or move home to a different position.` : 'The laser scan shows no obstacles between you and the drone along the route.');
    add(maxD <= S.easa.vlos ? 'ok' : 'warn', 'Visual line of sight', `Furthest point: ${maxD.toFixed(0)} m from you (VLOS guide: ${S.easa.vlos} m, a rule of thumb, not a legal limit). You must see the drone with your eyes at all times.`);
    // fence
    if (P.FENCE_ENABLE !== 1) add('warn', 'Geofence', 'FENCE_ENABLE = 0. A fence is not required in the open category, but it prevents a mistake from becoming a fly-away.');
    else {
      const outs = []; S.wp.forEach((w, i) => { const fs = fenceState(w.x, w.z, w.alt); if (fs.out.length) outs.push(`WP${i + 1} (${fs.out.join(', ')})`); });
      add(outs.length ? 'fail' : 'ok', 'Mission inside the fence', outs.length ? `Outside the fence: ${outs.join('; ')}. The drone will breach the fence and the autopilot will run FENCE_ACTION.` : 'Every waypoint is inside the fence.');
      if (bit(1)) add(P.FENCE_ALT_MAX <= 120 ? 'ok' : 'warn', 'Fence ceiling', `FENCE_ALT_MAX = ${P.FENCE_ALT_MAX} m above home${P.FENCE_ALT_MAX > 120 ? '. This is above the 120 m open-category limit.' : '.'}`);
      if (P.FENCE_ACTION === 0) add('warn', 'Fence action', 'FENCE_ACTION = 0 (report only). The autopilot takes no action on a breach.');
      if (bit(4) && !S.fence.incl.length && !S.fence.excl.length) add('warn', 'Polygon fence', 'FENCE_TYPE includes polygons, but no polygons are drawn.');
    }
    // RTL / rally
    const bad = S.rally.filter(r => P.FENCE_ENABLE === 1 && fenceState(r.x, r.z, r.alt).out.length);
    if (S.rally.length) add(bad.length ? 'fail' : 'ok', 'Rally points', bad.length ? `${bad.length} rally point(s) outside the fence. Keep rally points inside the fence.` : `${S.rally.length} rally point(s), all inside the fence. RALLY_LIMIT_KM = ${P.RALLY_LIMIT_KM}.`);
    let tall = 0; for (const [x, z] of [[S.home.x, S.home.z], ...S.wp.map(w => [w.x, w.z])]) for (let k = 0; k < 20; k++) { const t = k / 19, xx = x + (S.home.x - x) * t, zz = z + (S.home.z - z) * t; tall = Math.max(tall, surface(xx, zz) - hg); }
    add(P.RTL_ALT_M >= tall + 5 ? 'ok' : 'warn', 'RTL altitude', `RTL_ALT_M = ${P.RTL_ALT_M} m. The tallest obstacle on the way home is about ${tall.toFixed(0)} m above home${P.RTL_ALT_M < tall + 5 ? '. Increase RTL_ALT_M so the drone clears it on return.' : '.'}`);
    // battery
    const tmin = routeLen() / Math.min(17, P.WP_SPD) / 60 + (maxAGL / P.WP_SPD_UP + maxAGL / P.WP_SPD_DN) / 60 + 0.5, used = tmin / ENDURANCE_MIN * 100 * 1.15;
    add(S.battery - used >= 30 ? 'ok' : 'warn', 'Battery', `Estimated flight time: ${tmin.toFixed(1)} min (~${used.toFixed(0)} %). Land with at least 30 % remaining.`);
    return R;
  }
  function renderCheck() {
    const R = preflight(), icon = { ok: '✅', warn: '⚠️', fail: '❌' };
    $('#checkList').innerHTML = R.map(r => `<div class="chk ${r.lvl}"><span>${icon[r.lvl]}</span><div><b>${r.title}</b><br>${r.text}</div></div>`).join('');
    const f = R.filter(r => r.lvl === 'fail').length, w = R.filter(r => r.lvl === 'warn').length;
    $('#checkSum').textContent = f ? `${f} problem(s) to fix. ${w} warning(s).` : w ? `Ready. ${w} warning(s) to review.` : 'All checks passed.';
    emit('check', { fails: f, warns: w }); return { fails: f, warns: w, R };
  }
  $('#bCheck').onclick = renderCheck;

  // ---- files: Mission Planner / QGC WPL 110
  const fmt = (...a) => a.join('\t');
  function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click(); }
  $('#bExport').onclick = () => {
    const [hl, ho] = fromLocal(S.home.x, S.home.z), hmsl = homeGround() + world.base0;
    const L = ['QGC WPL 110', fmt(0, 1, 0, 16, 0, 0, 0, 0, hl.toFixed(8), ho.toFixed(8), hmsl.toFixed(2), 1)]; let n = 1, spd = null;
    L.push(fmt(n++, 0, 3, 22, 0, 0, 0, 0, 0, 0, Math.min(S.wp[0]?.alt ?? 20, 30), 1));
    for (const w of S.wp) { const [la, lo] = fromLocal(w.x, w.z); if (w.speed !== spd) { L.push(fmt(n++, 0, 3, 178, 1, w.speed, -1, 0, 0, 0, 0, 1)); spd = w.speed; } L.push(fmt(n++, 0, 3, 16, 0, 0, 0, 0, la.toFixed(8), lo.toFixed(8), w.alt.toFixed(1), 1)); }
    if (S.endAction === 'rth') L.push(fmt(n++, 0, 3, 20, 0, 0, 0, 0, 0, 0, 0, 1)); else if (S.endAction === 'land') L.push(fmt(n++, 0, 3, 21, 0, 0, 0, 0, 0, 0, 0, 1));
    download('ljungbyhed-mission.waypoints', L.join('\n') + '\n'); emit('export');
  };
  $('#bFenceExport').onclick = () => { // MAV_CMD_NAV_FENCE_* items (5001 inclusion vertex, 5002 exclusion vertex, 5003 inclusion circle)
    const L = ['QGC WPL 110']; let n = 0;
    for (const p of S.fence.incl) { const [la, lo] = fromLocal(...p); L.push(fmt(n++, 0, 0, 5001, S.fence.incl.length, 0, 0, 0, la.toFixed(8), lo.toFixed(8), 0, 1)); }
    for (const ex of S.fence.excl) for (const p of ex) { const [la, lo] = fromLocal(...p); L.push(fmt(n++, 0, 0, 5002, ex.length, 0, 0, 0, la.toFixed(8), lo.toFixed(8), 0, 1)); }
    download('ljungbyhed-fence.waypoints', L.join('\n') + '\n');
  };
  $('#bRallyExport').onclick = () => { // MAV_CMD_NAV_RALLY_POINT (5100), altitude relative to home
    const L = ['QGC WPL 110']; S.rally.forEach((r, i) => { const [la, lo] = fromLocal(r.x, r.z); L.push(fmt(i, 0, 3, 5100, 0, 0, 0, 0, la.toFixed(8), lo.toFixed(8), r.alt, 1)); });
    download('ljungbyhed-rally.waypoints', L.join('\n') + '\n');
  };
  $('#bImport').onclick = () => $('#wpFile').click();
  $('#wpFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return; const txt = await f.text(); e.target.value = '';
    if (/^[A-Z_0-9]+[,\s]+-?[\d.]+\s*$/m.test(txt) && !txt.startsWith('QGC')) { // .param file
      let n = 0; for (const line of txt.split(/\r?\n/)) { const m = line.match(/^([A-Z_0-9]+)[,\s]+(-?[\d.]+)/); if (m && PDEF[m[1]]) { P[m[1]] = +m[2]; n++; } } changed(); renderParams(); return say(`Loaded ${n} parameters`);
    }
    const rows = txt.split(/\r?\n/).filter(l => l.trim() && !l.startsWith('QGC')).map(l => l.trim().split(/\s+/).map(Number));
    const wp = [], incl = [], excl = {}, rally = []; let spd = Math.min(17, P.WP_SPD), end = 'hover', homeMsl = null, skipped = 0;
    const inside = (x, z) => Math.abs(x) < W / 2 - 15 && Math.abs(z) < H / 2 - 15;
    rows.forEach((r, idx) => {
      const [seq, , frame, cmd, p1, p2, , , lat, lon, alt] = r; const [x, z] = toLocal(lat, lon);
      if (seq === 0 && cmd === 16 && idx === 0) { homeMsl = alt; if (inside(x, z) && S.mode === 'DISARMED') { S.home.set(x, 0, z); resetToHome(); } return; }
      if (cmd === 178 && p2 > 0) spd = Math.min(17, p2);
      else if (cmd === 16 || cmd === 82) { if (!inside(x, z)) { skipped++; return; } wp.push({ x, z, alt: Math.round((frame === 0 && homeMsl != null ? alt - homeMsl : alt) * 10) / 10, speed: spd }); }
      else if (cmd === 20) end = 'rth'; else if (cmd === 21) end = 'land';
      else if (cmd === 5001) incl.push([x, z]); else if (cmd === 5002) { (excl[p1 + ':' + Math.floor(idx / 1)] ||= []); const key = Object.keys(excl).find(k => excl[k].length < +k.split(':')[0]) || (p1 + ':' + idx); (excl[key] ||= []).push([x, z]); }
      else if (cmd === 5100) rally.push({ x, z, alt: Math.round(alt) });
    });
    if (wp.length) { S.wp = wp; S.endAction = end; $('#wpEnd').value = end; }
    if (incl.length || Object.keys(excl).length) { S.fence.incl = incl; S.fence.excl = Object.values(excl).filter(a => a.length >= 3); }
    if (rally.length) S.rally = rally;
    changed(); say(`Imported ${wp.length} waypoints, ${incl.length} fence corners, ${rally.length} rally points` + (skipped ? ` (${skipped} outside the area skipped)` : ''));
  };

  // ---------------------------------------------------------------- parts tour labels (M300 model)
  const PARTS = [
    { n: 'Propellers (2110)', p: [3.82, 2.75, 3.16], d: 'Four two-blade propellers. Diagonal pairs spin the same way; neighbours spin opposite ways so their torques cancel.' },
    { n: 'Motors', p: [-3.75, 2.45, 3.17], d: 'Brushless motors under each propeller. Changing their speeds is the only way the drone controls attitude.' },
    { n: 'Folding arms', p: [-1.9, 2.55, -1.6], d: 'Carbon-fibre arms that fold for transport. Check the arm locks are fully closed before every flight.' },
    { n: 'Front arm LEDs (red)', p: [4.1, 3.1, 3.35], d: 'Steady red at the front so you can tell the nose from the tail at a distance.' },
    { n: 'Rear status LEDs (green)', p: [-3.7, 3.1, -3.3], d: 'Rear status lights. A flashing green light is required for flying at night in Sweden.' },
    { n: 'Gimbal camera (payload)', p: [0.45, 1.15, 2.1], d: 'Stabilised payload camera on the gimbal connector below the nose (e.g. a Zenmuse H20). Stays level while the drone tilts.' },
    { n: 'Vision & ToF sensors', p: [0.0, 3.2, 2.2], d: 'Stereo vision and time-of-flight sensors on six sides for obstacle sensing and precise hovering.' },
    { n: 'TB60 batteries (2)', p: [0.4, 4.4, -0.6], d: 'Two hot-swappable batteries. The M300 weighs about 6.3 kg with both fitted; maximum take-off mass is 9 kg.' },
    { n: 'GNSS / RTK antennas', p: [0.0, 4.85, 0.6], d: 'Satellite positioning on top. RTK corrections give centimetre-level position; plain GNSS hovers to about ±1.5 m.' },
    { n: 'Landing gear', p: [1.6, 0.25, 1.3], d: 'Keeps the gimbal camera clear of the ground on take-off and landing.' },
  ];
  const labelsBox = $('#partLabels'); let partsOn = false, partsWanted = false;
  function showParts(on) {
    partsWanted = on; partsOn = on && !!drone.userData.modelToLocal; labelsBox.hidden = !partsOn; labelsBox.innerHTML = '';
    if (!partsOn) return;
    PARTS.forEach((p, i) => { const el = document.createElement('div'); el.className = 'plabel'; el.innerHTML = `<b>${i + 1}</b> ${p.n}`; el.title = p.d; el.onclick = () => { say(`${i + 1}. ${p.n}: ${p.d}`, 10); emit('part', { i }); }; labelsBox.appendChild(el); p.el = el; });
  }
  const _pp = new V3();
  function placeLabels() {
    if (partsWanted && !partsOn && drone.userData.modelToLocal) showParts(true); // the model finished loading
    if (!partsOn) return;
    for (const p of PARTS) { _pp.copy(drone.userData.modelToLocal(...p.p)); drone.localToWorld(_pp); _pp.project(camera);
      const vis = _pp.z < 1 && Math.abs(_pp.x) < 1.1 && Math.abs(_pp.y) < 1.1; p.el.style.display = vis ? '' : 'none';
      p.el.style.transform = `translate(${(_pp.x + 1) / 2 * innerWidth}px, ${(1 - _pp.y) / 2 * innerHeight}px)`; }
  }

  // ---------------------------------------------------------------- public API
  const api = {
    get active() { return S.active; }, state: S, params: P, events, emit, preflight, renderCheck, setParam, setTab, setCam, showParts, PARTS, attitude, relH, agl, fenceState, bldDist,
    get armed() { return S.armed; }, get mode() { return S.mode; }, get tab() { return tab; }, PARAMS, CLASSES, SUBS, syncEasa,
    showAxes(v) { axes.visible = v; }, pilotInfo, losTo, setStick, holdOrResume, pickMode, warnings, eyePos: () => eyePos(new V3()), pilot,
    setVR(on) { S.vr = on; if (on) setCam('pilot'); else setCam('chase'); }, toggleMap, say, takeoff, land, rth, startMission, armStick, disarmStick, cycleCam, dropPayload, demoMission() { demoMission(); changed(); }, changed,
    resetAll() { for (const p of PARAMS) P[p.n] = p.def; S.fence = { incl: [], excl: [] }; S.rally = []; demoMission(); S.battery = 100; resetToHome(); changed(); },
    start() {
      if (S.active) return; S.active = true; drone.scale.setScalar(1); resetToHome(); resetPayload();
      groupOps.visible = true; $('#simhud').hidden = false; toggleMap(true); view.s = 2.2; view.cx = S.home.x; view.cz = S.home.z; setTab(tab); changed(); setCam('chase');
      say('On the pad at home, disarmed. T takes off, G flies the mission, M shows the map.', 6);
    },
    stop() {
      if (!S.active) return; S.active = false; showParts(false); axes.visible = false; drone.scale.setScalar(3); drone.rotation.set(0, 0, 0); camera.up.set(0, 1, 0); camera.fov = 50; camera.updateProjectionMatrix();
      groupOps.visible = false; mark.hidden = true; pilot.visible = true; $('#simhud').hidden = true; map.hidden = true; collapsed = false; map.classList.remove('collapsed'); controls.enabled = true; controls.minDistance = 6; controls.target.copy(S.pos);
      resetPayload();
    },
    update(dt) {
      if (!S.active) return; S.msgT -= dt; step(dt);
      if (S.cam === 'inspect') { controls.update(); } else camStep(dt);
      placeLabels(); placeMark();
      if (isOpen() && (api._t = (api._t || 0) + dt) > 0.1) { api._t = 0; drawMap(); }
      hud();
    },
  };
  return api;
}
