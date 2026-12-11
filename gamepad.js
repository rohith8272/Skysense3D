// gamepad.js — fly the drone with a game controller, or with an RC transmitter in USB joystick mode (Gamepad API).
//
// Game controllers (Xbox, PlayStation, Switch Pro … with the browser's "standard" mapping) fly in Mode 2 by default:
//   left stick  = climb/descend + yaw        right stick = forward/back + left/right
//   A take off (armed: hold/resume) · B land · X start the mission · Y RTL · LB hold for fast mode · RB drop payload
//   View/Back change camera · Menu/Start planner · D-pad ↑↓ tilt the gimbal, ← ALT HOLD, → LOITER
// RC transmitters (EdgeTX/OpenTX radios as a USB joystick) use the channel order AETR or TAER. Their throttle does not
// spring back, so — as in ArduPilot LOITER — the centre holds the height, and the throttle stick does not take over an
// AUTO mission. Arm with throttle down + yaw right (1.5 s); disarm on the ground with throttle down + yaw left.
// The browser shows a controller only after you press one of its buttons or move a stick.

const PROFILES = {
  gamepad2: { name: 'Gamepad, Mode 2', axes: { yaw: 0, thr: 1, roll: 2, pitch: 3 }, inv: { thr: true, pitch: true }, rests: false },
  gamepad1: { name: 'Gamepad, Mode 1', axes: { yaw: 0, pitch: 1, roll: 2, thr: 3 }, inv: { thr: true, pitch: true }, rests: false },
  aetr: { name: 'RC transmitter, AETR (EdgeTX default)', axes: { roll: 0, pitch: 1, thr: 2, yaw: 3 }, inv: {}, rests: true },
  taer: { name: 'RC transmitter, TAER', axes: { thr: 0, roll: 1, pitch: 2, yaw: 3 }, inv: {}, rests: true },
};
const CH = [['roll', 'Roll'], ['pitch', 'Pitch'], ['thr', 'Throttle'], ['yaw', 'Yaw']];
const KEY = 'skysense-gamepad';

export function initGamepad({ sim, host }) {
  if (!('getGamepads' in navigator)) { if (host) host.innerHTML = '<div class="mrow" style="color:#7a8a98">This browser cannot read game controllers.</div>'; return null; }
  const cfg = Object.assign({ profile: 'auto', dz: 0.06, inv: {} }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch {} };
  let padIndex = null, prevBtn = [], gesture = { arm: 0, disarm: 0 }, live = { roll: 0, pitch: 0, thr: 0, yaw: 0 }, uiT = 0, wasActive = false;

  const pads = () => [...navigator.getGamepads()].filter(Boolean);
  const pad = () => (padIndex != null && navigator.getGamepads()[padIndex]) || pads()[0] || null;
  const profileOf = gp => PROFILES[cfg.profile] || (gp?.mapping === 'standard' ? PROFILES.gamepad2 : PROFILES.aetr);
  const dz = v => { const a = Math.abs(v); return a < cfg.dz ? 0 : Math.sign(v) * (a - cfg.dz) / (1 - cfg.dz); };

  addEventListener('gamepadconnected', e => { padIndex = e.gamepad.index; prevBtn = []; sim.say?.(`Controller connected: ${short(e.gamepad.id)}`, 3); render(); });
  addEventListener('gamepaddisconnected', e => {
    if (e.gamepad.index === padIndex) { padIndex = null; sim.setStick({ fwd: 0, right: 0, up: 0, yaw: 0, fast: false, gimbal: 0 }); sim.say?.('Controller disconnected.', 3); }
    render();
  });

  function read(gp) {
    const P = profileOf(gp), out = {};
    for (const [c] of CH) {
      let v = gp.axes[P.axes[c]] ?? 0;
      if (P.inv[c]) v = -v; if (cfg.inv[c]) v = -v;
      out[c] = dz(Math.max(-1, Math.min(1, v)));
    }
    return { P, ...out };
  }

  function update(dt) {
    const gp = pad();
    if (!gp) return;
    const r = read(gp); live = r;
    if ((uiT += dt) > 0.1) { uiT = 0; meters(); }
    if (!sim.active || sim.state.vr) { if (wasActive) { sim.setStick({ fwd: 0, right: 0, up: 0, yaw: 0, fast: false, gimbal: 0 }); wasActive = false; } prevBtn = gp.buttons.map(b => b.pressed); return; }
    wasActive = true;
    const b = i => !!gp.buttons[i]?.pressed, edge = i => b(i) && !prevBtn[i];
    const std = gp.mapping === 'standard', mode = sim.state.mode;
    // a resting RC throttle only counts where the pilot flies the height (LOITER, ALT HOLD), as in ArduPilot
    const pilotHeight = mode === 'LOITER' || mode === 'ALT_HOLD';
    sim.setStick({ fwd: r.pitch, right: r.roll, yaw: r.yaw, up: r.P.rests && !pilotHeight ? 0 : r.thr, throttleRests: r.P.rests,
                   fast: std && b(4), gimbal: std ? (b(12) ? -1 : 0) + (b(13) ? 1 : 0) : 0 });
    // stick gestures: throttle down + yaw right arms, throttle down + yaw left disarms (on the ground)
    const low = r.thr < -0.85;
    gesture.arm = low && r.yaw > 0.85 ? gesture.arm + dt : 0; gesture.disarm = low && r.yaw < -0.85 ? gesture.disarm + dt : 0;
    if (gesture.arm > 1.5) { gesture.arm = -10; sim.armStick(); }
    if (gesture.disarm > 1.5) { gesture.disarm = -10; sim.disarmStick(); }
    if (std) {
      if (edge(0)) { if (mode === 'DISARMED') sim.takeoff(); else sim.holdOrResume(); }
      if (edge(1)) sim.land();
      if (edge(2)) sim.startMission();
      if (edge(3)) sim.rth();
      if (edge(5)) sim.dropPayload();
      if (edge(8)) sim.cycleCam();
      if (edge(9)) sim.toggleMap();
      if (edge(14)) sim.pickMode('ALT_HOLD');
      if (edge(15)) sim.pickMode('LOITER');
    }
    prevBtn = gp.buttons.map(x => x.pressed);
  }

  // ---- Settings tab: status, profile, inversion and live stick meters
  // Chrome: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)"; Firefox: "045e-0b13-Xbox Wireless Controller"
  function short(id) { return id.replace(/\s*\([^)]*(STANDARD GAMEPAD|Vendor:)[^)]*\)/gi, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').replace(/\s+/g, ' ').trim().slice(0, 48) || 'Controller'; }
  function render() {
    if (!host) return;
    const gp = pad(), P = profileOf(gp);
    host.innerHTML = `
      <div class="mrow"><b>Controller</b></div>
      <div class="mrow" id="padStatus" style="color:${gp ? '#7cf29a' : '#7a8a98'}">${gp ? `🎮 ${short(gp.id)} · ${gp.axes.length} axes, ${gp.buttons.length} buttons` : 'No controller found. Connect a gamepad or an RC transmitter (USB joystick mode), then press a button or move a stick.'}</div>
      <div class="mrow"><label>Layout <select id="padProfile">
        <option value="auto">Automatic (${gp ? P.name : 'gamepad Mode 2 or RC AETR'})</option>
        ${Object.entries(PROFILES).map(([k, p]) => `<option value="${k}"${cfg.profile === k ? ' selected' : ''}>${p.name}</option>`).join('')}
      </select></label></div>
      <div class="padMeters">${CH.map(([c, n]) => `<div class="padCh"><span>${n}</span><i><b data-ch="${c}"></b></i><label title="Reverse this stick"><input type="checkbox" data-inv="${c}"${cfg.inv[c] ? ' checked' : ''}> rev</label></div>`).join('')}</div>
      <div class="mrow" style="color:#7a8a98;font-size:11px;line-height:1.5">${P.rests
        ? 'RC transmitter: throttle centre holds the height. Arm with throttle down + yaw right for 1.5 s; disarm on the ground with throttle down + yaw left. If a stick moves the wrong way, tick rev.'
        : 'Gamepad: A take off (armed: hold or resume) · B land · X start the mission · Y RTL · LB fast · RB drop payload · View camera · Menu planner · D-pad ↑↓ gimbal, ← ALT HOLD, → LOITER.'}</div>`;
    host.querySelector('#padProfile').onchange = e => { cfg.profile = e.target.value; save(); render(); };
    host.querySelectorAll('[data-inv]').forEach(cb => cb.onchange = () => { cfg.inv[cb.dataset.inv] = cb.checked; save(); });
    meters();
  }
  function meters() {
    if (!host) return;
    host.querySelectorAll('[data-ch]').forEach(el => { const v = live[el.dataset.ch] || 0; el.style.left = v < 0 ? `${50 + v * 50}%` : '50%'; el.style.width = `${Math.abs(v) * 50}%`; });
  }
  render();
  // the browser does not always send gamepadconnected for a controller that was already there; look again now and then
  setInterval(() => { const has = !!pad(); if (has !== !!host?.querySelector('#padStatus')?.textContent.startsWith('🎮')) render(); }, 1500);

  return { update, get connected() { return !!pad(); }, get id() { return pad()?.id || null; }, get name() { const gp = pad(); return gp ? short(gp.id) : null; },
    get kind() { const gp = pad(); return gp ? (profileOf(gp).rests ? 'rc' : 'gamepad') : null; } };
}
