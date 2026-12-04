// plane-sim.js — player-controlled fixed-wing flight for Slop Ljungbyhed.
// Not part of the Drone Academy. The player takes off from the runway and flies
// the light aircraft with keyboard controls.

export function initPlaneSim({ THREE, camera, controls, scene, world }) {
  const V3 = THREE.Vector3, rad = Math.PI / 180;
  const plane = world.plane;
  if (!plane) return null;

  const rw = world.rw; // { A:[x,z], u:[ux,uz], L }
  const gy = world.gy;

  // ---- state
  const S = {
    active: false,
    pos: new V3(),
    vel: new V3(),
    yaw: 0,
    pitch: 0,
    roll: 0,
    throttle: 0,
    speed: 0,
    airborne: false,
    crashed: false,
    agl: 0,
    msg: '', msgT: 0,
  };

  // ---- physics (light single-engine prop, loosely Cessna 172-ish)
  const MASS = 1100;
  const WING_AREA = 16;
  const CL_ALPHA = 5.0;
  const CL_MAX = 1.5;
  const CD0 = 0.03;
  const CD_I = 0.045;
  const THRUST_MAX = 5500;
  const STALL_SPEED = 20;
  const ROT_SPEED = 28;
  const PITCH_RATE = 25 * rad;
  const YAW_RATE = 15 * rad;
  const G = 9.81;
  const RHO = 1.225;
  const GEAR_H = 1.6;

  // ---- keyboard
  const keys = {};
  function onKey(e) {
    if (!S.active || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    keys[e.key.toLowerCase()] = e.type === 'keydown';
  }
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKey);

  const ax = (pos, neg) => {
    let v = 0;
    for (const k of pos) if (keys[k]) v += 1;
    for (const k of neg) if (keys[k]) v -= 1;
    return v;
  };

  // ---- HUD
  const hud = document.createElement('div');
  hud.id = 'planehud';
  hud.hidden = true;
  hud.innerHTML = `
    <div class="row"><div id="planedata"></div><div id="planemsg"></div></div>
    <details><summary>Keys</summary>W increase throttle · S decrease throttle<br>
    ↑/↓ pitch (nose up/down) · ←/→ or A/D roll (bank)<br>
    Q/E yaw (rudder) · Shift faster · C camera (side/chase/pilot) · F or Esc exit</details>
  `;
  hud.style.cssText = 'position:fixed;bottom:16px;left:16px;background:rgba(14,20,26,.82);color:#d0d4d8;padding:10px 14px;border-radius:8px;font:12px/1.5 system-ui,sans-serif;z-index:30;max-width:440px;backdrop-filter:blur(6px)';
  document.body.appendChild(hud);

  function say(msg, dur = 4) { S.msg = msg; S.msgT = dur; }

  // ---- start / stop
  function start() {
    if (S.active) return;
    S.active = true;
    S.crashed = false;

    const { A, u, L } = rw;
    const f = 0.08;
    const sx = A[0] + u[0] * L * f;
    const sz = A[1] + u[1] * L * f;
    const sy = gy(sx, sz) + GEAR_H;

    S.pos.set(sx, sy, sz);
    S.yaw = Math.atan2(u[0], u[1]);
    S.pitch = 0;
    S.roll = 0;
    S.throttle = 0;
    S.speed = 0;
    S.airborne = false;
    S.vel.set(0, 0, 0);

    plane.position.copy(S.pos);
    plane.rotation.set(0, 0, 0);
    plane.lookAt(sx + u[0] * 10, sy, sz + u[1] * 10);

    world.skipPlane(null);

    // initial camera: side of runway looking at the plane
    const n = [-u[1], u[0]];
    camera.position.set(sx + n[0] * 40, sy + 5, sz + n[1] * 40);
    controls.target.copy(S.pos);
    controls.enabled = false;
    camera.fov = 55;
    camera.updateProjectionMatrix();
    camMode = 'side';
    camTarget.copy(S.pos);

    hud.hidden = false;
    say('On the runway. W = throttle up, rotate at ~100 km/h, pull nose up with ↑', 8);
  }

  function stop() {
    if (!S.active) return;
    S.active = false;
    hud.hidden = true;
    controls.enabled = true;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    world.resyncPlane();
    Object.keys(keys).forEach(k => delete keys[k]);
  }

  // ---- physics
  function step(dt) {
    if (S.crashed) return;

    // throttle
    const tIn = ax(['w'], ['s']);
    S.throttle = THREE.MathUtils.clamp(S.throttle + tIn * dt * 0.5, 0, 1);

    // control inputs
    const pitchIn = ax(['arrowup'], ['arrowdown']);
    const rollIn = ax(['arrowright', 'd'], ['arrowleft', 'a']);
    const yawIn = ax(['e'], ['q']);
    const fast = keys['shift'] ? 1.5 : 1;

    // orientation
    S.pitch = THREE.MathUtils.clamp(S.pitch + pitchIn * PITCH_RATE * fast * dt, -40 * rad, 40 * rad);
    if (!S.airborne) S.pitch = Math.max(S.pitch, -5 * rad); // can't nose-dive on the ground

    // roll
    const rollTarget = rollIn * 55 * rad * fast;
    S.roll = THREE.MathUtils.lerp(S.roll, rollTarget, 3 * dt);
    if (Math.abs(rollIn) < 0.1) S.roll = THREE.MathUtils.lerp(S.roll, 0, 2 * dt);
    if (!S.airborne) S.roll = THREE.MathUtils.lerp(S.roll, 0, 8 * dt); // wings level on ground

    // yaw: rudder + bank-induced turn
    S.yaw += yawIn * YAW_RATE * dt;
    if (S.airborne && Math.abs(S.roll) > 2 * rad) {
      S.yaw += G * Math.tan(S.roll) / Math.max(S.speed, 15) * dt;
    }

    // forward direction (horizontal + pitch)
    const cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
    const sy = Math.sin(S.yaw), cy = Math.cos(S.yaw);
    const fwd = new V3(sy * cp, sp, cy * cp).normalize();

    // thrust
    const thrust = THRUST_MAX * S.throttle;

    // aerodynamics
    const q = 0.5 * RHO * S.speed * S.speed;
    let CL = Math.min(CL_ALPHA * S.pitch, CL_MAX);
    if (S.pitch < 0) CL = Math.max(CL, -0.3); // slight negative lift when nose down
    if (S.speed < STALL_SPEED && S.airborne) CL *= (S.speed / STALL_SPEED);
    const lift = q * WING_AREA * CL;
    const CD = CD0 + CD_I * CL * CL;
    const drag = q * WING_AREA * CD;

    // acceleration
    const acc = new V3();
    acc.addScaledVector(fwd, thrust / MASS);
    acc.y += lift / MASS - G;

    if (S.speed > 0.5) {
      const dragDir = S.vel.clone().normalize();
      acc.addScaledVector(dragDir, -drag / MASS);
    }

    // ground friction
    if (!S.airborne) {
      const mu = S.speed < 0.5 ? 0.01 : 0.025;
      if (S.speed > 0.1) {
        const dragDir = S.vel.clone().normalize();
        acc.addScaledVector(dragDir, -mu * MASS * G / MASS);
      }
      // keep on the ground surface
      acc.y = Math.max(acc.y, 0);
    }

    // integrate velocity
    S.vel.addScaledVector(acc, dt);

    // on ground: project velocity onto horizontal plane
    if (!S.airborne) {
      S.vel.y = Math.max(S.vel.y, 0);
      S.speed = Math.sqrt(S.vel.x * S.vel.x + S.vel.z * S.vel.z);
    } else {
      S.speed = S.vel.length();
    }

    // integrate position
    S.pos.addScaledVector(S.vel, dt);

    // ground interaction
    const gnd = gy(S.pos.x, S.pos.z) + GEAR_H;
    S.agl = S.pos.y - gnd;

    if (!S.airborne) {
      S.pos.y = gnd;
      // check for takeoff
      if (S.speed > ROT_SPEED && S.pitch > 3 * rad) {
        S.airborne = true;
        say('Airborne! Use ↑↓ for pitch, ←→ for bank', 4);
      }
    } else if (S.pos.y < gnd) {
      // contact with ground while airborne
      const vDown = -S.vel.y;
      const tooFast = S.speed > 25;
      const tooSteep = Math.abs(S.pitch) > 12 * rad || Math.abs(S.roll) > 20 * rad;
      const hardLanding = vDown > 4;
      if (tooFast || tooSteep || hardLanding) {
        S.crashed = true;
        S.vel.set(0, 0, 0); S.speed = 0; S.throttle = 0;
        S.pos.y = gnd;
        say('Crash! Press F or Esc to exit, or F again to retry.', 20);
      } else {
        S.pos.y = gnd;
        S.vel.y = 0;
        S.airborne = false;
        say('Touchdown! Use S to brake.', 4);
      }
    }

    // keep in terrain bounds
    const mx = 2400, mz = 1200;
    if (Math.abs(S.pos.x) > mx || Math.abs(S.pos.z) > mz) {
      S.pos.x = THREE.MathUtils.clamp(S.pos.x, -mx, mx);
      S.pos.z = THREE.MathUtils.clamp(S.pos.z, -mz, mz);
      say('Turning back — edge of the terrain', 2);
      // nudge velocity back inward
      if (S.pos.x >= mx) S.vel.x = Math.min(S.vel.x, -5);
      if (S.pos.x <= -mx) S.vel.x = Math.max(S.vel.x, 5);
      if (S.pos.z >= mz) S.vel.z = Math.min(S.vel.z, -5);
      if (S.pos.z <= -mz) S.vel.z = Math.max(S.vel.z, 5);
    }
    // altitude cap
    if (S.pos.y > 600) { S.pos.y = 600; S.vel.y = Math.min(S.vel.y, 0); }
  }

  // ---- visual update
  function updateVisual(dt) {
    plane.position.copy(S.pos);

    // build orientation from yaw → pitch → roll
    plane.quaternion.setFromEuler(new THREE.Euler(0, S.yaw, 0, 'YXZ'));
    plane.rotateX(S.pitch);
    plane.rotateZ(-S.roll);

    // prop spin
    const propChild = plane.children.find(c => c.geometry?.parameters?.width === 2 && c.position.z > 4);
    if (propChild) propChild.rotation.z += dt * 60 * (0.25 + S.throttle * 0.75);

    // strobe
    const strobeChild = plane.children.find(c => c.material?.type === 'MeshBasicMaterial');
    if (strobeChild) strobeChild.visible = (performance.now() / 1000 % 1.2) < 0.08;
  }

  // ---- camera
  let camMode = 'side'; // side | chase | pilot
  const camTarget = new V3();
  const camQ = new THREE.Quaternion(); // smoothed pilot-view quaternion

  function updateCamera(dt) {
    camTarget.lerp(S.pos, 5 * dt);

    if (camMode === 'side') {
      // from the side of the runway, tracking the plane
      const n = [-rw.u[1], rw.u[0]];
      const side = new V3(S.pos.x + n[0] * 40, Math.max(S.pos.y + 3, gy(S.pos.x, S.pos.z) + 6), S.pos.z + n[1] * 40);
      camera.position.lerp(side, 2 * dt);
      camera.lookAt(camTarget);
      camera.up.set(0, 1, 0);
    } else if (camMode === 'chase') {
      const behind = new V3(-Math.sin(S.yaw), 0, -Math.cos(S.yaw));
      const target = S.pos.clone().addScaledVector(behind, 25).add(new V3(0, 10, 0));
      target.y = Math.max(target.y, gy(target.x, target.z) + 3);
      camera.position.lerp(target, 3 * dt);
      camera.lookAt(camTarget);
      camera.up.set(0, 1, 0);
    } else if (camMode === 'pilot') {
      // Static pilot view — like a flight simulator cockpit cam.
      // Camera is fixed inside the aircraft, looking forward through
      // the windscreen, and tilts with the plane's orientation so the
      // pilot feels roll, pitch and yaw exactly as in a real cockpit.

      // Pilot eye position: slightly above and behind the plane origin
      const eyeOffset = new V3(0, 1.4, 1.8); // up 1.4m, forward 1.8m from CG
      eyeOffset.applyQuaternion(plane.quaternion);
      camera.position.copy(S.pos).add(eyeOffset);

      // Look direction: forward along aircraft axis, slightly down
      // (pilots look slightly below the horizon to see instruments/runway)
      const lookFwd = new V3(0, -0.08, 5);
      lookFwd.applyQuaternion(plane.quaternion);
      const lookAt = camera.position.clone().add(lookFwd);

      // Up vector follows the aircraft's local up — this gives the
      // banked-horizon effect that makes it feel like a real cockpit
      const up = new V3(0, 1, 0).applyQuaternion(plane.quaternion);
      camera.up.copy(up);
      camera.lookAt(lookAt);

      // Wider FOV in pilot view for peripheral vision
      if (camera.fov !== 70) { camera.fov = 70; camera.updateProjectionMatrix(); }
    }
  }

  // ---- HUD display
  function updateHud(dt) {
    const kmh = Math.round(S.speed * 3.6);
    const alt = Math.round(S.agl);
    const thr = Math.round(S.throttle * 100);
    const hdg = Math.round(((S.yaw / rad * (180 / Math.PI) + 360) % 360));
    // simpler heading calc
    const hdgDeg = Math.round(((S.yaw * 180 / Math.PI) % 360 + 360) % 360);

    const data = document.getElementById('planedata');
    if (data) {
      const status = S.crashed ? ' <span style="color:#ff4040">✕ CRASHED</span>' :
                     S.airborne ? ' ✈ AIRBORNE' : ' ON GROUND';
      data.innerHTML = `<b>${kmh}</b> km/h &nbsp; AGL <b>${Math.max(0, alt)}</b> m &nbsp; THR <b>${thr}</b>% &nbsp; HDG <b>${hdgDeg}°</b>${status}`;
    }

    S.msgT -= dt;
    const msg = document.getElementById('planemsg');
    if (msg) msg.textContent = S.msgT > 0 ? S.msg : '';
  }

  // ---- main update
  function update(dt) {
    if (!S.active) return;
    step(dt);
    updateVisual(dt);
    updateCamera(dt);
    updateHud(dt);
  }

  return {
    get active() { return S.active; },
    start,
    stop,
    update,
    state: S,
    cycleCam() {
      const modes = ['side', 'chase', 'pilot'];
      const prev = camMode;
      camMode = modes[(modes.indexOf(camMode) + 1) % modes.length];
      // restore FOV when leaving pilot view
      if (prev === 'pilot' && camMode !== 'pilot') {
        camera.fov = 55; camera.updateProjectionMatrix();
        camera.up.set(0, 1, 0);
      }
      const labels = { side: 'Side view', chase: 'Chase cam', pilot: 'Pilot view' };
      say(labels[camMode] || camMode, 2);
    },
  };
}
