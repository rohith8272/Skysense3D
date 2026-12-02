// vr.js — WebXR mode for Meta Quest (and other WebXR headsets).
// You stand at the remote pilot's position next to the home pad and fly the M300 by sight (VLOS),
// with the Touch controllers acting as a Mode 2 radio and a small telemetry screen on the left controller.
//
//   Left stick   up/down = climb/descend, left/right = yaw      Right stick  up/down = forward/back, left/right = sideways
//   Right A      take off (when disarmed) · hold / resume mission    Right B  RTL
//   Left X       LAND                                                Left Y   fly the planned mission
//   Right trigger (hold) fast mode   Left grip  drone marker ring on/off   Right grip  turn to face the drone
//   Left stick press  hide/show the controller screen

export function initVR({ THREE, renderer, camera, scene, sim, enterSim, quality }) {
  const xr = renderer.xr; xr.enabled = true;
  const rig = new THREE.Group(); rig.name = 'vr-rig'; scene.add(rig);
  const st = { on: false, session: null, prev: {}, evI: 0, panelT: 0, panelOn: true, saved: null };
  const _v = new THREE.Vector3(), _w = new THREE.Vector3();

  // ---- the Enter VR button (only shown when the browser offers immersive VR)
  const btn = document.createElement('button'); btn.id = 'vrBtn'; btn.textContent = 'Enter VR (Quest)'; btn.hidden = true;
  btn.title = 'Stand at the pilot position and fly the M300 by sight with your VR controllers';
  document.querySelector('#hud .btns')?.appendChild(btn);
  navigator.xr?.isSessionSupported?.('immersive-vr').then(ok => { btn.hidden = !ok; }).catch(() => {});
  btn.onclick = async () => {
    if (st.session) { st.session.end(); return; }
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
      xr.setReferenceSpaceType('local-floor'); xr.setFoveation?.(1);
      session.addEventListener('end', onEnd);
      await xr.setSession(session); st.session = session; onStart();
    } catch (e) { console.warn('VR session failed', e); sim?.say?.('Could not start VR: ' + e.message, 6, 'err'); }
  };

  // ---- controllers: simple grip shapes, plus the telemetry screen on the left one
  const gripMat = new THREE.MeshStandardMaterial({ color: '#2a2f35', roughness: 0.6 });
  const grips = [0, 1].map(i => {
    const g = xr.getControllerGrip(i); rig.add(g);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.08, 4, 10), gripMat); body.rotation.x = Math.PI / 2 - 0.35; body.position.set(0, -0.01, 0.03); g.add(body);
    g.addEventListener('connected', e => { g.userData.hand = e.data.handedness; if (e.data.handedness === 'left') g.add(panel); });
    g.addEventListener('disconnected', () => { if (panel.parent === g) g.remove(panel); });
    return g;
  });

  const pc = document.createElement('canvas'); pc.width = 768; pc.height = 480; const pg = pc.getContext('2d');
  const ptex = new THREE.CanvasTexture(pc); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = 4;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.192, 0.12), new THREE.MeshBasicMaterial({ map: ptex, toneMapped: false, fog: false }));
  panel.position.set(0, 0.075, -0.045); panel.rotation.x = -0.75; panel.renderOrder = 10;

  // ---- drone marker ring (constant size on screen; a training aid, like B on the desktop)
  const ringTex = (col) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.strokeStyle = col; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const ringOk = ringTex('#59f0ff'), ringBad = ringTex('#ff4d3d');
  const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringOk, depthTest: false, transparent: true, sizeAttenuation: false, fog: false }));
  ring.scale.setScalar(0.05); ring.renderOrder = 999; ring.visible = false; scene.add(ring);

  function facePoint(x, z) { // turn the rig so that, with the headset at its start pose, you face (x, z)
    const p = rig.position; rig.rotation.set(0, Math.atan2(-(x - p.x), -(z - p.z)), 0);
  }
  function placeRig() { const p = sim.pilot.position; rig.position.set(p.x, p.y, p.z); }

  function onStart() {
    st.on = true; enterSim(); sim.setVR(true);
    st.saved = { near: camera.near, far: camera.far, parent: camera.parent, pos: camera.position.clone(), quat: camera.quaternion.clone() };
    camera.near = 0.1; camera.far = 4000; camera.updateProjectionMatrix();
    camera.parent?.remove(camera); rig.add(camera); camera.position.set(0, 0, 0); camera.quaternion.identity();
    placeRig(); const s = sim.state; facePoint(s.home.x, s.home.z);
    st.evI = sim.events.length; quality?.(true); btn.textContent = 'Exit VR';
    sim.say('VR: you are the remote pilot. Right A takes off, left stick climbs and yaws, right stick flies. Left grip toggles the drone ring.', 8);
  }
  function onEnd() {
    st.on = false; st.session = null; ring.visible = false; btn.textContent = 'Enter VR (Quest)';
    sim.setStick({ fwd: 0, right: 0, up: 0, yaw: 0, fast: false }); sim.setVR(false);
    const s = st.saved; rig.remove(camera); s.parent?.add(camera);
    camera.position.copy(s.pos); camera.quaternion.copy(s.quat); camera.near = s.near; camera.far = s.far; camera.updateProjectionMatrix();
    quality?.(false);
  }

  // ---- input: Touch controller sticks as a Mode 2 radio
  const dz = v => Math.abs(v) < 0.12 ? 0 : Math.sign(v) * (Math.abs(v) - 0.12) / 0.88;
  function pressed(hand, i, gp) { const k = hand + i, now = !!gp.buttons[i]?.pressed, was = st.prev[k]; st.prev[k] = now; return now && !was; }
  function pulse(hand, v = 0.6, ms = 120) { for (const s of st.session?.inputSources || []) if ((!hand || s.handedness === hand) && s.gamepad?.hapticActuators?.[0]) s.gamepad.hapticActuators[0].pulse(v, ms).catch(() => {}); }
  function readInput() {
    const stick = { fwd: 0, right: 0, up: 0, yaw: 0, fast: false };
    for (const src of st.session.inputSources) {
      const gp = src.gamepad; if (!gp) continue; const h = src.handedness, ax = gp.axes, x = dz(ax[2] ?? ax[0] ?? 0), y = dz(ax[3] ?? ax[1] ?? 0);
      if (h === 'left') {
        stick.yaw = x; stick.up = -y;
        if (pressed(h, 4, gp)) sim.land();
        if (pressed(h, 5, gp)) sim.startMission();
        if (pressed(h, 1, gp)) { sim.state.mark = !sim.state.mark; sim.say(`Drone marker ${sim.state.mark ? 'on' : 'off'}`, 2); }
        if (pressed(h, 3, gp)) st.panelOn = !st.panelOn;
      } else if (h === 'right') {
        stick.right = x; stick.fwd = -y; stick.fast = (gp.buttons[0]?.value ?? 0) > 0.5;
        if (pressed(h, 4, gp)) { if (sim.mode === 'DISARMED') sim.takeoff(); else sim.holdOrResume(); }
        if (pressed(h, 5, gp)) sim.rth();
        if (pressed(h, 1, gp)) faceDrone();
      }
    }
    sim.setStick(stick);
  }
  function faceDrone() { // snap-turn the world so the drone is straight ahead of where you are looking now
    const xc = xr.getCamera(); xc.getWorldDirection(_v); const s = sim.state.pos; _w.set(s.x - rig.position.x, 0, s.z - rig.position.z);
    const a = Math.atan2(_v.x, _v.z), b = Math.atan2(_w.x, _w.z); rig.rotation.y += b - a;
  }

  // ---- the controller screen (like the screen on a DJI RC Plus)
  function drawPanel() {
    const s = sim.state, W = pc.width, H = pc.height, g = pg;
    g.fillStyle = '#0d1216'; g.fillRect(0, 0, W, H); g.strokeStyle = '#3b4650'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
    const mode = s.mode === 'AUTO' ? `AUTO ${s.wpi + 1}/${s.wp.length}` : s.mode.replace('_', ' ');
    const mc = { DISARMED: '#9aa7b0', LOITER: '#7cf29a', ALT_HOLD: '#a6e86b', AUTO: '#6bc5ff', RTL: '#ffcf6b', SMART_RTL: '#ffcf6b', LAND: '#ffcf6b', BRAKE: '#ffcf6b', TAKEOFF: '#6bc5ff', CRASHED: '#ff6b5b' }[s.mode] || '#fff';
    g.fillStyle = mc; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(mode, 22, 56);
    const bat = s.battery, bc = bat < 20 ? '#ff6b5b' : bat < 35 ? '#ffcf6b' : '#7cf29a';
    g.strokeStyle = '#9aa7b0'; g.lineWidth = 3; g.strokeRect(W - 190, 22, 140, 40); g.fillRect(W - 50, 34, 8, 16);
    g.fillStyle = bc; g.fillRect(W - 186, 26, 132 * Math.max(0, bat) / 100, 32); g.fillStyle = '#fff'; g.font = 'bold 26px system-ui'; g.textAlign = 'center'; g.fillText(bat.toFixed(0) + '%', W - 120, 52);
    const dH = Math.hypot(s.pos.x - s.home.x, s.pos.z - s.home.z), hs = Math.hypot(s.vel.x, s.vel.z), pv = sim.pilotInfo(), at = sim.attitude();
    const rows = [['ALT', sim.relH().toFixed(1), 'm'], ['AGL', sim.agl().toFixed(1), 'm'], ['DIST', dH.toFixed(0), 'm'], ['GS', hs.toFixed(1), 'm/s'], ['VS', s.vel.y.toFixed(1), 'm/s'], ['HDG', String(Math.round(at.hdg) % 360).padStart(3, '0'), '°']];
    g.textAlign = 'left'; rows.forEach(([k, v, u], i) => { const x = 22 + (i % 3) * 170, y = 118 + Math.floor(i / 3) * 70; g.fillStyle = '#8796a1'; g.font = '22px system-ui'; g.fillText(k, x, y - 26); g.fillStyle = '#fff'; g.font = 'bold 40px ui-monospace, monospace'; g.fillText(v, x, y + 12); const vw = g.measureText(v).width; g.fillStyle = '#8796a1'; g.font = '20px system-ui'; g.fillText(u, x + vw + 6, y + 12); });
    const adi = document.getElementById('adi'); if (adi) g.drawImage(adi, W - 205, 78, 180, 180);
    g.font = '24px system-ui'; g.fillStyle = pv.noseIn ? '#ffcf6b' : '#b9c4cc'; g.fillText(`${pv.dist.toFixed(0)} m from you · ${pv.aspect}`, 22, 290);
    const warn = sim.warnings(); let y = 330; g.font = 'bold 24px system-ui';
    for (const w of warn.slice(0, 3)) { g.fillStyle = '#ff6b5b'; g.fillText('⚠ ' + w, 22, y, W - 44); y += 32; }
    if (s.msgT > 0 && s.msg) { g.fillStyle = '#ffd23a'; g.font = '22px system-ui'; g.fillText(s.msg, 22, y, W - 44); }
    g.fillStyle = '#5f6d77'; g.font = '19px system-ui'; g.fillText('A take off / hold · B RTL · X land · Y mission · grip: ring / face drone', 22, H - 18, W - 44);
    ptex.needsUpdate = true;
  }

  return {
    rig,
    get active() { return st.on; },
    viewerPosition(out) { return xr.getCamera().getWorldPosition(out); }, // the headset's position in the scene
    update(dt) {
      if (!st.on || !st.session) return;
      placeRig(); readInput();
      for (; st.evI < sim.events.length; st.evI++) { const t = sim.events[st.evI].type; if (t === 'crash') pulse(null, 1, 400); else if (t === 'breach' || t === 'prearm_fail') pulse(null, 0.7, 200); else if (t === 'wp_reached') pulse('left', 0.3, 60); }
      const s = sim.state; ring.visible = !!s.mark; ring.position.copy(s.pos); ring.material.map = s.los.blocked ? ringBad : ringOk;
      panel.visible = st.panelOn; st.panelT -= dt; if (panel.visible && st.panelT <= 0) { st.panelT = 0.15; drawPanel(); }
    },
  };
}
