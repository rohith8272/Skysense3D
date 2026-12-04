// plane-sim.js — player-controlled fixed-wing flight for Slop Ljungbyhed.
// Not part of the Drone Academy. The player takes off from the runway and flies
// the light aircraft with keyboard controls.

export function initPlaneSim({ THREE, camera, controls, scene, world }) {
  const V3 = THREE.Vector3;
  const DEG = Math.PI / 180;
  const plane = world.plane;
  if (!plane) { console.warn('plane-sim: no plane in world'); return null; }

  const rw = world.rw; // { A:[x,z], u:[ux,uz], L }
  if (!rw) { console.warn('plane-sim: no runway data'); return null; }
  const gy = world.gy;

  /* ---------------------------------------------------------------- state */
  const S = {
    active: false,
    pos: new V3(),
    vel: new V3(),
    yaw: 0,       // rad, 0 = +z direction, increases CW (looking down)
    pitch: 0,     // rad, positive = nose up
    roll: 0,      // rad, positive = right wing down
    throttle: 0,
    speed: 0,     // m/s, ground speed on ground, airspeed in air
    airborne: false,
    crashed: false,
    agl: 0,
    msg: '', msgT: 0,
  };

  /* ---------------------------------------------------------------- physics constants */
  const MASS       = 1100;   // kg
  const WING_AREA  = 16;     // m²
  const CL_ALPHA   = 5.0;    // lift slope per radian
  const CL_MAX     = 1.5;
  const CD0        = 0.03;   // parasitic drag coefficient
  const CD_I_K     = 0.045;  // induced drag factor
  const THRUST_MAX = 5500;   // N
  const STALL_IAS  = 20;     // m/s
  const ROT_SPEED  = 28;     // m/s, speed at which you can rotate
  const PITCH_RATE = 30 * DEG; // rad/s
  const ROLL_RATE  = 60 * DEG; // rad/s
  const YAW_RATE   = 20 * DEG; // rad/s
  const G          = 9.81;
  const RHO        = 1.225;  // kg/m³
  const GEAR_H     = 1.6;    // m above ground surface for gear clearance

  /* ---------------------------------------------------------------- input */
  const keys = {};
  function onKeyDown(e) {
    if (!S.active) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    keys[k] = true;
    // prevent browser scroll on arrow keys and space while flying
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
  }
  function onKeyUp(e) {
    if (!S.active) return;
    keys[e.key.toLowerCase()] = false;
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  /** axis helper: returns +1, -1 or 0 */
  function axis(posKeys, negKeys) {
    let v = 0;
    for (const k of posKeys) if (keys[k]) v += 1;
    for (const k of negKeys) if (keys[k]) v -= 1;
    return THREE.MathUtils.clamp(v, -1, 1);
  }

  /* ---------------------------------------------------------------- HUD */
  const hud = document.createElement('div');
  hud.id = 'planehud';
  hud.hidden = true;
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

  function say(msg, dur = 4) { S.msg = msg; S.msgT = dur; }

  /* ---------------------------------------------------------------- start */
  function start() {
    if (S.active) return;
    S.active = true;
    S.crashed = false;

    // Position on the runway at ~8% from threshold A
    const { A, u, L } = rw;
    const startFrac = 0.08;
    const sx = A[0] + u[0] * L * startFrac;
    const sz = A[1] + u[1] * L * startFrac;
    const sy = gy(sx, sz) + GEAR_H;

    S.pos.set(sx, sy, sz);
    S.yaw = Math.atan2(u[0], u[1]); // heading along the runway
    S.pitch = 0;
    S.roll = 0;
    S.throttle = 0;
    S.speed = 0;
    S.airborne = false;
    S.vel.set(0, 0, 0);

    // stop the auto-flight path
    world.skipPlane(null);

    // position the 3D model
    plane.position.copy(S.pos);
    applyOrientation();

    // set up the fixed pilot station (RC pilot standing beside the runway)
    initPilotStation();

    // start in pilot view — camera at the pilot station looking at the aircraft
    camera.position.copy(pilotPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(S.pos);
    controls.enabled = false;
    camera.fov = 55;
    camera.updateProjectionMatrix();

    camMode = 'pilot';
    camTarget.copy(S.pos);

    // clear key state
    for (const k of Object.keys(keys)) delete keys[k];

    hud.hidden = false;
    say('On the runway — W to increase throttle, rotate at ~100 km/h, pull up with ↑', 8);
  }

  /* ---------------------------------------------------------------- stop */
  function stop() {
    if (!S.active) return;
    S.active = false;
    hud.hidden = true;
    controls.enabled = true;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    for (const k of Object.keys(keys)) delete keys[k];
    // restore auto-flight
    world.resyncPlane();
  }

  /* ---------------------------------------------------------------- physics step */
  function step(dt) {
    if (S.crashed) return;
    dt = Math.min(dt, 0.05); // cap substep

    // --- throttle
    const tIn = axis(['w'], ['s']);
    S.throttle = THREE.MathUtils.clamp(S.throttle + tIn * dt * 0.5, 0, 1);

    // --- control inputs
    const pitchIn = axis(['arrowup'], ['arrowdown']); // up arrow = pitch up (nose up)
    const rollIn  = axis(['arrowright', 'd'], ['arrowleft', 'a']);
    const yawIn   = axis(['e'], ['q']);

    // --- orientation rates
    S.pitch += pitchIn * PITCH_RATE * dt;
    S.pitch = THREE.MathUtils.clamp(S.pitch, -30 * DEG, 35 * DEG);
    if (!S.airborne) S.pitch = THREE.MathUtils.clamp(S.pitch, -3 * DEG, 15 * DEG);

    // roll
    if (Math.abs(rollIn) > 0.1) {
      S.roll += rollIn * ROLL_RATE * dt;
    } else {
      // auto-level when no input
      S.roll *= Math.max(0, 1 - 2.5 * dt);
    }
    S.roll = THREE.MathUtils.clamp(S.roll, -60 * DEG, 60 * DEG);
    if (!S.airborne) S.roll *= Math.max(0, 1 - 10 * dt); // flatten on ground

    // yaw: rudder + bank-induced turn
    S.yaw += yawIn * YAW_RATE * dt;
    if (S.airborne && Math.abs(S.roll) > 2 * DEG && S.speed > 5) {
      const turnRate = G * Math.tan(S.roll) / Math.max(S.speed, 10);
      S.yaw += turnRate * dt;
    }

    // --- forward direction from yaw + pitch
    const cosP = Math.cos(S.pitch), sinP = Math.sin(S.pitch);
    const sinY = Math.sin(S.yaw), cosY = Math.cos(S.yaw);
    const fwd = new V3(sinY * cosP, sinP, cosY * cosP);

    // --- forces
    const thrust = THRUST_MAX * S.throttle;
    const q = 0.5 * RHO * S.speed * S.speed; // dynamic pressure

    // lift: proportional to angle of attack (≈ pitch for simple model)
    let CL = CL_ALPHA * S.pitch;
    CL = THREE.MathUtils.clamp(CL, -0.3, CL_MAX);
    // stall: reduce lift at low speeds
    if (S.speed < STALL_IAS) CL *= (S.speed / STALL_IAS) * (S.speed / STALL_IAS);
    const lift = q * WING_AREA * CL;

    // drag
    const CD = CD0 + CD_I_K * CL * CL;
    const drag = q * WING_AREA * CD;

    // --- acceleration
    const acc = new V3();

    // thrust along forward direction
    acc.addScaledVector(fwd, thrust / MASS);

    // lift acts upward (perpendicular to wings, simplified as world-up)
    acc.y += lift / MASS;

    // gravity
    acc.y -= G;

    // drag opposes velocity
    if (S.speed > 0.5) {
      const dragDir = S.vel.clone().normalize();
      acc.addScaledVector(dragDir, -drag / MASS);
    }

    // ground: rolling friction, no sinking
    if (!S.airborne) {
      const friction = 0.025 * G; // rolling friction deceleration
      if (S.speed > 0.3) {
        const dragDir = S.vel.clone().normalize();
        acc.addScaledVector(dragDir, -friction);
      }
      // no sinking through the ground
      if (acc.y < 0) acc.y = 0;
    }

    // --- integrate
    S.vel.addScaledVector(acc, dt);

    if (!S.airborne) {
      // on the ground: keep velocity horizontal
      S.vel.y = Math.max(S.vel.y, 0);
      // prevent rolling backwards
      const headingDot = S.vel.x * sinY + S.vel.z * cosY;
      if (headingDot < -0.1) {
        S.vel.set(0, 0, 0);
      }
    }

    S.speed = S.airborne ? S.vel.length() : Math.sqrt(S.vel.x * S.vel.x + S.vel.z * S.vel.z);

    // --- integrate position
    S.pos.addScaledVector(S.vel, dt);

    // --- ground interaction
    const groundY = gy(S.pos.x, S.pos.z) + GEAR_H;
    S.agl = S.pos.y - groundY;

    if (!S.airborne) {
      S.pos.y = groundY;
      // takeoff: enough speed + nose pitched up
      if (S.speed > ROT_SPEED && S.pitch > 4 * DEG) {
        S.airborne = true;
        S.vel.y = S.speed * Math.sin(S.pitch) * 0.5; // initial climb rate
        say('Airborne! ↑/↓ pitch · ←/→ bank · C to change camera', 5);
      }
    } else if (S.pos.y <= groundY) {
      // landing / crash detection
      const sinkRate = -S.vel.y; // positive = descending
      const tooHard  = sinkRate > 5;
      const tooTilted = Math.abs(S.roll) > 25 * DEG || S.pitch < -10 * DEG;
      const tooFast   = S.speed > 45; // ~162 km/h

      if (tooHard || tooTilted) {
        S.crashed = true;
        S.vel.set(0, 0, 0);
        S.speed = 0;
        S.throttle = 0;
        S.pos.y = groundY;
        say('Crash! Press F to retry or Esc to exit.', 30);
      } else {
        // survived landing
        S.pos.y = groundY;
        S.vel.y = 0;
        S.airborne = false;
        S.pitch = THREE.MathUtils.clamp(S.pitch, -3 * DEG, 10 * DEG);
        say('Touchdown! Brake with S.', 4);
      }
    }

    // --- stay in terrain bounds
    const BX = 2400, BZ = 1200;
    if (Math.abs(S.pos.x) > BX || Math.abs(S.pos.z) > BZ) {
      S.pos.x = THREE.MathUtils.clamp(S.pos.x, -BX, BX);
      S.pos.z = THREE.MathUtils.clamp(S.pos.z, -BZ, BZ);
      // reflect velocity inward
      if (S.pos.x >=  BX) S.vel.x = -Math.abs(S.vel.x) * 0.5;
      if (S.pos.x <= -BX) S.vel.x =  Math.abs(S.vel.x) * 0.5;
      if (S.pos.z >=  BZ) S.vel.z = -Math.abs(S.vel.z) * 0.5;
      if (S.pos.z <= -BZ) S.vel.z =  Math.abs(S.vel.z) * 0.5;
      say('Edge of terrain — turning back', 2);
    }
    if (S.pos.y > 600) { S.pos.y = 600; S.vel.y = Math.min(S.vel.y, 0); }
  }

  /* ---------------------------------------------------------------- visual update */
  function applyOrientation() {
    // The plane model has +Z forward (nose), +X right (starboard wing), +Y up.
    // Build quaternion: yaw around world Y, then pitch around local X, then roll around local Z.
    const euler = new THREE.Euler(S.pitch, S.yaw, -S.roll, 'YXZ');
    plane.quaternion.setFromEuler(euler);
  }

  function updateVisual(dt) {
    plane.position.copy(S.pos);
    applyOrientation();

    // prop spin — the prop is the BoxGeometry child near the nose
    for (const child of plane.children) {
      if (child.isMesh && child.geometry?.parameters?.width === 2) {
        child.rotation.z += dt * 60 * (0.3 + S.throttle * 0.7);
        break;
      }
    }

    // strobe — the MeshBasicMaterial child (red light)
    for (const child of plane.children) {
      if (child.isMesh && child.material?.color?.r > 0.9 && child.material?.color?.g < 0.2) {
        child.visible = (performance.now() / 1000 % 1.2) < 0.08;
        break;
      }
    }
  }

  /* ---------------------------------------------------------------- camera */
  let camMode = 'pilot'; // 'pilot' | 'chase' | 'cockpit'
  const camTarget = new V3();
  const pilotPos = new V3(); // fixed ground position — set once at start()

  function initPilotStation() {
    // The pilot stands beside the runway near the start position,
    // like an RC model flying club — fixed on the ground, eye height ~1.7 m.
    // Perpendicular to the runway, offset to the side.
    const { A, u, L } = rw;
    const along = 0.06 * L; // slightly behind the aircraft start position
    const perp = [-u[1], u[0]]; // perpendicular to runway
    const px = A[0] + u[0] * along + perp[0] * 25; // 25 m off the runway edge
    const pz = A[1] + u[1] * along + perp[1] * 25;
    const py = gy(px, pz) + 1.7; // standing eye height
    pilotPos.set(px, py, pz);
  }

  function updateCamera(dt) {
    // smooth tracking target (the aircraft)
    camTarget.lerp(S.pos, Math.min(1, 8 * dt));

    if (camMode === 'pilot') {
      // ---- MODEL FLYING CLUB PILOT VIEW ----
      // The pilot stands at a FIXED spot on the ground beside the runway.
      // Camera never moves — only rotates to track the aircraft, exactly
      // like an RC pilot at a flying club watching their model.
      camera.position.copy(pilotPos); // locked in place
      camera.up.set(0, 1, 0);
      camera.lookAt(camTarget);

    } else if (camMode === 'chase') {
      // Third-person chase cam behind and above
      const behind = new V3(-Math.sin(S.yaw), 0, -Math.cos(S.yaw));
      const chasePos = S.pos.clone().addScaledVector(behind, 28).add(new V3(0, 10, 0));
      chasePos.y = Math.max(chasePos.y, gy(chasePos.x, chasePos.z) + 4);
      camera.position.lerp(chasePos, Math.min(1, 3.5 * dt));
      camera.up.set(0, 1, 0);
      camera.lookAt(camTarget);

    } else if (camMode === 'cockpit') {
      // First-person cockpit view — locked inside the aircraft
      const eyeLocal = new V3(0, 1.5, 2.0);
      eyeLocal.applyQuaternion(plane.quaternion);
      camera.position.copy(S.pos).add(eyeLocal);

      const lookLocal = new V3(0, 0, 100);
      lookLocal.applyQuaternion(plane.quaternion);
      const lookPos = camera.position.clone().add(lookLocal);

      const upDir = new V3(0, 1, 0).applyQuaternion(plane.quaternion);
      camera.up.copy(upDir);
      camera.lookAt(lookPos);

      if (Math.abs(camera.fov - 72) > 0.5) {
        camera.fov = 72;
        camera.updateProjectionMatrix();
      }
    }
  }

  /* ---------------------------------------------------------------- HUD */
  function updateHud(dt) {
    const kmh = Math.round(S.speed * 3.6);
    const alt = Math.max(0, Math.round(S.agl));
    const thr = Math.round(S.throttle * 100);
    const hdgDeg = Math.round(((S.yaw * 180 / Math.PI) % 360 + 360) % 360);

    const el = document.getElementById('planedata');
    if (el) {
      const status = S.crashed
        ? '<span style="color:#ff4040;font-weight:700"> ✕ CRASHED</span>'
        : S.airborne
          ? '<span style="color:#6be0ff"> ✈ AIRBORNE</span>'
          : '<span style="color:#a9b6bf"> ▬ GROUND</span>';
      el.innerHTML =
        `SPD <b>${kmh}</b> km/h &nbsp; ALT <b>${alt}</b> m &nbsp; THR <b>${thr}</b>% &nbsp; HDG <b>${hdgDeg}°</b>${status}`;
    }

    S.msgT -= dt;
    const msgEl = document.getElementById('planemsg');
    if (msgEl) msgEl.textContent = S.msgT > 0 ? S.msg : '';
  }

  /* ---------------------------------------------------------------- update (called each frame) */
  function update(dt) {
    if (!S.active) return;
    step(dt);
    updateVisual(dt);
    updateCamera(dt);
    updateHud(dt);
  }

  /* ---------------------------------------------------------------- public API */
  return {
    get active() { return S.active; },
    start,
    stop,
    update,
    state: S,
    cycleCam() {
      const modes = ['pilot', 'chase', 'cockpit'];
      const prev = camMode;
      camMode = modes[(modes.indexOf(camMode) + 1) % modes.length];
      // restore FOV when leaving cockpit view
      if (prev === 'cockpit' && camMode !== 'cockpit') {
        camera.fov = 55;
        camera.updateProjectionMatrix();
        camera.up.set(0, 1, 0);
      }
      const labels = { pilot: 'Pilot view (ground)', chase: 'Chase cam', cockpit: 'Cockpit' };
      say(labels[camMode], 2);
    },
  };
}
