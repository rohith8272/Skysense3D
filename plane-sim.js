// plane-sim.js — player-controlled fixed-wing flight for Slop Ljungbyhed.
// Arcade flight model: quaternion orientation, thrust + lift + drag + gravity.
// Takeoff speed ≈ 12 m/s (~43 km/h).

export function initPlaneSim({ THREE, camera, controls, scene, world }) {
  const V3 = THREE.Vector3, DEG = Math.PI / 180;
  const plane = world.plane;
  if (!plane) { console.warn('plane-sim: no plane in world'); return null; }
  const rw = world.rw;
  if (!rw) { console.warn('plane-sim: no runway data'); return null; }
  const gy = world.gy;

  // 180° Y quaternion — model nose is +Z, physics forward is −Z
  const FLIP = new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), Math.PI);

  /* ---- state ---- */
  const q   = new THREE.Quaternion();   // physics orientation (−Z = forward)
  const pos = new V3();
  const vel = new V3();
  let throttle = 0, airborne = false, crashed = false, active = false;
  let speed = 0, agl = 0, msg = '', msgT = 0;

  /* ---- tuning ---- */
  const THRUST     = 5;       // m/s² — low for LOS RC-style flying
  const BASE_LIFT  = 0.025;   // 1 g at ~20 m/s level flight (400·0.025 ≈ 9.8)
  const AOA_LIFT   = 0.18;    // takeoff at 12 m/s needs ~15° pitch
  const DRAG_K     = 0.012;   // high drag → top speed ≈ 20 m/s (72 km/h)
  const STALL_AOA  = 20 * DEG; // stall limit — lift drops above this
  const PITCH_RATE = 2.2;     // rad/s — snappy for tight circuits
  const ROLL_RATE  = 3.5;     // rad/s
  const YAW_RATE   = 1.0;     // rad/s
  const GEAR_H     = 1.6;     // m clearance
  const TAKEOFF_V  = 12;      // m/s

  /* ---- input ---- */
  const keys = {};
  function onKD(e) {
    if (!active) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
  }
  function onKU(e) { if (!active) return; keys[e.key.toLowerCase()] = false; }
  window.addEventListener('keydown', onKD);
  window.addEventListener('keyup', onKU);

  function ax(p, n) {
    let v = 0;
    for (const k of p) if (keys[k]) v += 1;
    for (const k of n) if (keys[k]) v -= 1;
    return THREE.MathUtils.clamp(v, -1, 1);
  }

  /* ---- HUD ---- */
  const hud = document.createElement('div');
  hud.id = 'planehud'; hud.hidden = true;
  hud.style.cssText = 'position:fixed;bottom:16px;left:16px;background:rgba(14,20,26,.85);' +
    'color:#d0d4d8;padding:10px 14px;border-radius:8px;font:12px/1.5 system-ui,sans-serif;' +
    'z-index:30;max-width:460px;backdrop-filter:blur(6px)';
  hud.innerHTML = `
    <div id="planedata" style="font:12px/1.5 ui-monospace,Menlo,Consolas,monospace"></div>
    <div id="planemsg" style="color:#ffcf6b;min-height:1.2em"></div>
    <details style="color:#a9b6bf;margin-top:4px"><summary style="cursor:pointer">Controls</summary>
    W/S throttle &nbsp; ↑/↓ pitch &nbsp; ←/→ or A/D roll &nbsp; Q/E rudder<br>
    C cycle camera (pilot / chase / cockpit) &nbsp; F or Esc exit</details>`;
  document.body.appendChild(hud);

  function say(m, d = 4) { msg = m; msgT = d; }

  /* ---- pilot station (fixed ground position beside the runway) ---- */
  const pilotPos = new V3();
  function initPilotStation() {
    const { A, u, L } = rw;
    const perp = [-u[1], u[0]];
    const px = A[0] + u[0] * L * 0.06 + perp[0] * 25;
    const pz = A[1] + u[1] * L * 0.06 + perp[1] * 25;
    pilotPos.set(px, gy(px, pz) + 1.7, pz);
  }

  /* ---- start / stop ---- */
  function start() {
    if (active) return;
    active = true; crashed = false; airborne = false;

    const { A, u, L } = rw;
    const sx = A[0] + u[0] * L * 0.08;
    const sz = A[1] + u[1] * L * 0.08;
    pos.set(sx, gy(sx, sz) + GEAR_H, sz);
    vel.set(0, 0, 0);
    throttle = 0; speed = 0;

    // initial heading: −Z (physics forward) → runway direction
    q.setFromUnitVectors(new V3(0, 0, -1), new V3(rw.u[0], 0, rw.u[1]).normalize());

    world.skipPlane(null);
    applyVisual();

    initPilotStation();
    camMode = 'pilot';
    camTarget.copy(pos);
    camera.position.copy(pilotPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(pos);
    controls.enabled = false;
    camera.fov = 55; camera.updateProjectionMatrix();

    for (const k of Object.keys(keys)) delete keys[k];
    hud.hidden = false;
    say('On the runway — W for throttle, pitch up with ↑ at ~45 km/h to lift off', 8);
  }

  function stop() {
    if (!active) return;
    active = false; hud.hidden = true;
    controls.enabled = true;
    camera.fov = 50; camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    for (const k of Object.keys(keys)) delete keys[k];
    world.resyncPlane();
  }

  /* ---- physics step ---- */
  function step(dt) {
    if (crashed) return;
    dt = Math.min(dt, 0.05);

    // ---- inputs
    const pitchIn = ax(['arrowup'], ['arrowdown']);
    const rollIn  = ax(['arrowright', 'd'], ['arrowleft', 'a']);
    const yawIn   = ax(['e'], ['q']);
    const thrIn   = ax(['w'], ['s']);
    throttle = THREE.MathUtils.clamp(throttle + thrIn * 0.5 * dt, 0, 1);

    // ---- rotate orientation quaternion (arcade model)
    const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      -pitchIn * PITCH_RATE * dt,
       yawIn   * YAW_RATE   * dt,
       rollIn  * ROLL_RATE  * dt,
      'YXZ'
    ));
    q.multiply(dq);
    q.normalize();

    // on ground: clamp pitch and dampen roll via euler extraction
    if (!airborne) {
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      if (Math.abs(pitchIn) < 0.1) e.x *= Math.max(0, 1 - 3 * dt);
      e.x = THREE.MathUtils.clamp(e.x, -8 * DEG, 18 * DEG);
      if (Math.abs(rollIn) < 0.1) e.z *= Math.max(0, 1 - 8 * dt);
      e.z = THREE.MathUtils.clamp(e.z, -5 * DEG, 5 * DEG);
      q.setFromEuler(e);
    }

    // ---- derive direction vectors
    const fwd = new V3(0, 0, -1).applyQuaternion(q);
    const up  = new V3(0, 1, 0).applyQuaternion(q);

    // ---- speed & angle of attack
    speed = vel.length();
    const velDir = speed > 0.5 ? vel.clone().normalize() : fwd.clone();
    const aoa = Math.asin(THREE.MathUtils.clamp(-velDir.dot(up), -1, 1));

    // ---- forces (as accelerations, matching the arcade snippet)
    // thrust along forward
    const thrustAcc = fwd.clone().multiplyScalar(throttle * THRUST);
    // lift along aircraft up — clamp AoA at stall angle, cap total lift
    const aoaEff = Math.min(Math.abs(aoa), STALL_AOA);
    let liftMag = speed * speed * (BASE_LIFT + aoaEff * AOA_LIFT);
    // stall: drop lift past the stall angle
    if (Math.abs(aoa) > STALL_AOA) liftMag *= Math.max(0, 1 - (Math.abs(aoa) - STALL_AOA) / (15 * DEG));
    liftMag = THREE.MathUtils.clamp(liftMag, 0, 16); // cap at ~1.6 g
    const liftAcc = up.clone().multiplyScalar(liftMag);
    // drag opposing velocity
    const dragAcc = vel.clone().multiplyScalar(-speed * DRAG_K);
    // gravity
    const grav = new V3(0, -9.8, 0);
    // ground friction
    const fric = new V3();
    if (!airborne && speed > 0.2) fric.copy(vel).normalize().multiplyScalar(-0.4);

    // sum & integrate velocity
    const acc = new V3().add(thrustAcc).add(liftAcc).add(dragAcc).add(grav).add(fric);
    vel.addScaledVector(acc, dt);

    // on ground: keep horizontal, prevent rolling backwards
    if (!airborne) {
      vel.y = Math.max(vel.y, 0);
      const headDot = vel.x * fwd.x + vel.z * fwd.z;
      if (headDot < -0.1) vel.set(0, 0, 0);
    }

    speed = vel.length();

    // integrate position
    pos.addScaledVector(vel, dt);

    // ---- ground interaction
    const gnd = gy(pos.x, pos.z) + GEAR_H;
    agl = pos.y - gnd;

    if (!airborne) {
      pos.y = gnd;
      // takeoff: lift exceeds gravity at sufficient speed
      if (liftMag > 9.8 && speed > TAKEOFF_V) {
        airborne = true;
        vel.y = speed * 0.15; // initial climb nudge
        say('Airborne! ↑/↓ pitch · ←/→ bank · C to change camera', 5);
      }
    } else if (pos.y <= gnd) {
      // contact while flying — crash or landing
      const sink = -vel.y;
      const tooHard = sink > 5;
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      const tooTilted = Math.abs(e.z) > 30 * DEG || e.x > 15 * DEG;
      if (tooHard || tooTilted) {
        crashed = true;
        vel.set(0, 0, 0); speed = 0; throttle = 0;
        pos.y = gnd;
        say('Crash! Press F to retry or Esc to exit.', 30);
      } else {
        pos.y = gnd; vel.y = 0; airborne = false;
        say('Touchdown! Brake with S.', 4);
      }
    }

    // bounds — keep within LOS range of the pilot station
    const BX = 800, BZ = 500;
    if (Math.abs(pos.x) > BX || Math.abs(pos.z) > BZ) {
      pos.x = THREE.MathUtils.clamp(pos.x, -BX, BX);
      pos.z = THREE.MathUtils.clamp(pos.z, -BZ, BZ);
      if (pos.x >=  BX) vel.x = -Math.abs(vel.x) * 0.5;
      if (pos.x <= -BX) vel.x =  Math.abs(vel.x) * 0.5;
      if (pos.z >=  BZ) vel.z = -Math.abs(vel.z) * 0.5;
      if (pos.z <= -BZ) vel.z =  Math.abs(vel.z) * 0.5;
      say('Edge of terrain — turning back', 2);
    }
    if (pos.y > 150) { pos.y = 150; vel.y = Math.min(vel.y, 0); say('Altitude limit', 2); }
  }

  /* ---- visual ---- */
  function applyVisual() {
    plane.position.copy(pos);
    // model nose = +Z, physics forward = −Z → flip 180° around Y
    plane.quaternion.copy(q).multiply(FLIP);
  }

  function updateVisual(dt) {
    applyVisual();
    // prop spin
    for (const c of plane.children) {
      if (c.isMesh && c.geometry?.parameters?.width === 2) {
        c.rotation.z += dt * 60 * (0.3 + throttle * 0.7); break;
      }
    }
    // strobe
    for (const c of plane.children) {
      if (c.isMesh && c.material?.type === 'MeshBasicMaterial') {
        c.visible = (performance.now() / 1000 % 1.2) < 0.08; break;
      }
    }
  }

  /* ---- camera ---- */
  let camMode = 'pilot';
  const camTarget = new V3();

  function updateCamera(dt) {
    camTarget.lerp(pos, Math.min(1, 8 * dt));

    if (camMode === 'pilot') {
      // MODEL FLYING CLUB: fixed ground position, only rotates to track the aircraft
      camera.position.copy(pilotPos);
      camera.up.set(0, 1, 0);
      camera.lookAt(camTarget);

    } else if (camMode === 'chase') {
      // chase cam: 16 m behind (−Z = fwd, so +Z is behind), 5 m above
      const chaseOff = new V3(0, 5, 16).applyQuaternion(q).add(pos);
      chaseOff.y = Math.max(chaseOff.y, gy(chaseOff.x, chaseOff.z) + 3);
      camera.position.lerp(chaseOff, Math.min(1, 0.08));
      camera.up.set(0, 1, 0);
      camera.lookAt(camTarget);

    } else if (camMode === 'cockpit') {
      // first-person inside the aircraft (forward in physics = −Z)
      const eyeOff = new V3(0, 1.4, -2).applyQuaternion(q);
      camera.position.copy(pos).add(eyeOff);
      const lookOff = new V3(0, 0, -80).applyQuaternion(q);
      camera.lookAt(camera.position.clone().add(lookOff));
      camera.up.copy(new V3(0, 1, 0).applyQuaternion(q));
      if (Math.abs(camera.fov - 72) > 0.5) { camera.fov = 72; camera.updateProjectionMatrix(); }
    }
  }

  /* ---- HUD display ---- */
  function updateHud(dt) {
    const kmh = Math.round(speed * 3.6);
    const altM = Math.max(0, Math.round(agl));
    const thr = Math.round(throttle * 100);
    const fwdDir = new V3(0, 0, -1).applyQuaternion(q);
    const hdg = Math.round(((Math.atan2(fwdDir.x, fwdDir.z) * 180 / Math.PI) + 360) % 360);

    const el = document.getElementById('planedata');
    if (el) {
      const st = crashed ? '<span style="color:#ff4040;font-weight:700"> ✕ CRASHED</span>'
        : airborne ? '<span style="color:#6be0ff"> ✈ AIRBORNE</span>'
        : '<span style="color:#a9b6bf"> ▬ GROUND</span>';
      el.innerHTML = `SPD <b>${kmh}</b> km/h &nbsp; ALT <b>${altM}</b> m &nbsp; THR <b>${thr}</b>% &nbsp; HDG <b>${hdg}°</b>${st}`;
    }
    msgT -= dt;
    const m = document.getElementById('planemsg');
    if (m) m.textContent = msgT > 0 ? msg : '';
  }

  /* ---- frame ---- */
  function update(dt) {
    if (!active) return;
    step(dt);
    updateVisual(dt);
    updateCamera(dt);
    updateHud(dt);
  }

  return {
    get active() { return active; },
    start, stop, update,
    state: { get pos() { return pos; } },
    cycleCam() {
      const modes = ['pilot', 'chase', 'cockpit'];
      const prev = camMode;
      camMode = modes[(modes.indexOf(camMode) + 1) % modes.length];
      if (prev === 'cockpit' && camMode !== 'cockpit') {
        camera.fov = 55; camera.updateProjectionMatrix(); camera.up.set(0, 1, 0);
      }
      say({ pilot: 'Pilot view (ground)', chase: 'Chase cam', cockpit: 'Cockpit' }[camMode], 2);
    },
  };
}
