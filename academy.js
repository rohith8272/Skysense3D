// academy.js — "Drone Academy": a tutorial series for the Ljungbyhed drone simulator.
// Introductory UAS operations within the EASA 'open' category: aircraft, attitude, missions, geofence, rally points.
// Each lesson is a list of steps. A step can show text, run a setup, wait for a task to be done in the sim, or ask a quiz question.

const KEY = 'ljb-academy-v1';
const k = s => `<kbd>${s}</kbd>`;
const tabBtn = (t, label) => `<button data-tab="${t}">${label}</button>`;

export function initAcademy({ sim, enterSim, exitSim, instructor: ins = null }) {
  // spoken version of a step: paragraphs, lists and tips, without the tables (they are for reading)
  const spoken = (html = '') => { const d = document.createElement('div'); d.innerHTML = html; d.querySelectorAll('table').forEach(t => t.remove()); d.querySelectorAll('li').forEach(li => li.append('. ')); d.querySelectorAll('h3,h4').forEach(e => e.append('. ')); d.querySelectorAll('p,div').forEach(e => e.append(' ')); return d.textContent.replace(/\.\s*\./g, '.'); };
  function speakStep() {
    if (!ins) return; const st = L?.steps[si];
    if (!st) return ins.say('Welcome. I am your drone instructor. Select a lesson. I will guide you through it.', { emote: 'Wave' });
    let t = '';
    if (st.html) t += spoken(st.html);
    if (st.quiz) t += ' Quick check. ' + st.quiz.q + ' ' + st.quiz.opts.map((o, i) => `Option ${'ABCDE'[i]}: ${o}.`).join(' ');
    if (st.task) t += ' Your task: ' + spoken(st.task);
    ins.say(t, { emote: si === 0 ? 'Wave' : undefined });
  }
  const $ = s => document.querySelector(s), box = $('#academy');
  const S = sim.state, P = sim.params;
  let store = { done: {}, quiz: {} }; try { store = Object.assign(store, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };

  // per-step context: events since the step started, plus scratch values
  let L = null, si = 0, ctx = null, evI = 0, timer = null, openFlag = false;
  const evs = type => ctx.ev.filter(e => e.type === type);
  const fresh = () => { ctx = { ev: [], v: {} }; evI = sim.events.length; };
  const resetDrone = () => { if (S.armed) return; sim.resetAll(); };

  // ------------------------------------------------------------------ the lessons
  const LESSONS = [
    { id: 'open', title: 'The open category', sub: 'Rules for every drone flight', steps: [
      { html: `<h3>Welcome to Drone Academy</h3>
        <p>This series teaches you how to plan and fly a drone mission at Ljungbyhed. You use a 3D copy of the airfield and the village, built from laser-scan data.</p>
        <p>There are eight short lessons:</p>
        <ol><li>The open category (this lesson)</li><li>Classes and subcategories</li><li>Know your aircraft: the DJI M300 RTK</li><li>Attitude: roll, pitch and yaw</li><li>Plan and fly a mission</li><li>Geofence and its parameters</li><li>Rally points and RTL</li><li>Final exercise: an A3 operation</li></ol>
        <p>The autopilot uses <b>ArduPilot Copter</b> behaviour. Parameter names are the same as in <b>Mission Planner</b>. The rules follow the EASA <b>open category</b>, as applied in Sweden.</p>
        <div class="tip">This is a training tool, not legal advice. Before a real flight, check Transportstyrelsen, LFV Drönarkarta and the current NOTAMs.</div>` },
      { html: `<h3>Three categories</h3>
        <p>EU Regulation 2019/947 groups drone operations by risk level, not by commercial use:</p>
        <table><tr><th>Open</th><td>Low risk. No authorisation is necessary. You must obey fixed limits.</td></tr>
        <tr><th>Specific</th><td>Higher risk (for example, beyond visual line of sight). You need an authorisation or a standard scenario declaration.</td></tr>
        <tr><th>Certified</th><td>Highest risk, comparable to manned aviation (for example, transport of people).</td></tr></table>
        <h4>Open-category limits</h4>
        <ul><li>Take-off mass must be less than <b>25 kg</b>.</li><li>Maximum altitude is <b>120 m</b> from the nearest point of the ground.</li><li>You must keep the drone in <b>visual line of sight</b> (VLOS) at all times.</li><li>Do not fly over <b>assemblies of people</b>.</li><li>Do not carry dangerous goods. Do not drop objects from the drone.</li></ul>` },
      { quiz: { q: 'You fly along a slope that falls away below you. The 120 m limit applies to which reference?', opts: ['Height above the take-off point', 'Height above the nearest point of the ground below and around the drone', 'Height above sea level'], a: 1, why: 'The limit is 120 m from the nearest point of the earth surface. On a slope or over a valley, "120 m above take-off" can put you far above 120 m from the ground. The simulator shows both: Alt (above home) and AGL (above the ground below).' } },
      { html: `<h3>Before you fly in Sweden</h3>
        <ul><li><b>Operator registration:</b> Register with Transportstyrelsen if the drone has a mass of 250 g or more, or has a camera. Put your operator ID on the drone.</li>
        <li><b>Drönarkort</b> (proof of competence): The basic A1/A3 online test covers A1 and A3. A2 needs an extra exam and practical training.</li>
        <li><b>Minimum age:</b> Check the current rules at Transportstyrelsen. Sweden sets a lower age than the EU default of 16.</li>
        <li><b>Airspace:</b> Ljungbyhed (ESTL) is an airfield. Within 5 km of the runway you need permission from air traffic services. Check LFV Drönarkarta before every flight.</li>
        <li><b>Night flight:</b> The drone must show a flashing green light.</li></ul>
        <div class="rule">From 1 January 2026, Sweden applies new penalties for drone violations. This includes flight without a drönarkort.</div>` },
      { quiz: { q: 'Which of these operations is NOT permitted in the open category?', opts: ['A 900 g drone at 60 m altitude in your line of sight', 'A drone 2 km away while you watch the video feed only', 'A 6 kg drone far from people and buildings'], a: 1, why: 'VLOS means you see the drone with your eyes, not through a screen. Flight by video feed beyond your sight is a specific-category operation.' } },
    ] },

    { id: 'class', title: 'Classes and subcategories', sub: 'C0–C4, legacy drones, and A1, A2, A3', steps: [
      { enter() { enterSim(); sim.toggleMap(true); sim.setTab('easa'); }, html: `<h3>Class marks decide where you can fly</h3>
        <p>New drones sold in the EU have a class mark from C0 to C4. The class decides which <b>subcategory</b> applies:</p>
        <table><tr><th>Class</th><th>Mass</th><th>Subcategory</th></tr>
        <tr><td>C0</td><td>&lt; 250 g</td><td>A1 (A3)</td></tr><tr><td>C1</td><td>&lt; 900 g</td><td>A1 (A3)</td></tr><tr><td>C2</td><td>&lt; 4 kg</td><td>A2 (A3)</td></tr><tr><td>C3, C4</td><td>&lt; 25 kg</td><td>A3</td></tr>
        <tr><td>No class mark, on the market before 1 Jan 2024</td><td>&lt; 250 g</td><td>A1 (A3)</td></tr><tr><td>No class mark, on the market before 1 Jan 2024</td><td>250 g–25 kg</td><td>A3</td></tr></table>
        <p>A drone without a class mark that entered the market after 1 January 2024 cannot fly in the open category. Model-aircraft clubs are the exception.</p>
        <div class="tip">The planner <b>Operation</b> tab is now open on the right.</div>` },
      { html: `<h3>The three subcategories</h3>
        <table><tr><th>A1</th><td>Over people: C0 can fly over uninvolved people (but try to avoid it). C1 must keep it short. Never fly over assemblies.</td></tr>
        <tr><th>A2</th><td>Close to people: C2 must stay at least <b>30 m</b> from uninvolved people (5 m in low-speed mode). The <b>1:1 rule</b> applies: horizontal distance must be at least equal to altitude.</td></tr>
        <tr><th>A3</th><td>Far from people: No uninvolved people are at risk. Stay at least <b>150 m</b> from residential, commercial, industrial and recreational areas.</td></tr></table>`,
        task: 'In the Operation tab, select class <b>C2</b> and subcategory <b>A2</b>. Look at the orange 30 m buffer on the map.', check: () => S.easa.cls === 'C2' && S.easa.sub === 'A2' },
      { html: `<h3>The buffer on the map</h3>
        <p>The shaded area shows zones that are too close to buildings for the selected subcategory. The simulator uses every building as a place where uninvolved people can be.</p>
        <div class="tip">This is a simplification for training. On a real flight, check the actual area. A field can be full of people. A building can be empty.</div>`,
        task: 'Now select <b>No class mark, 250 g–25 kg</b> (the M300). The subcategory changes to A3. Compare the 150 m buffer. How much space is left?', check: () => S.easa.cls === 'L25' && S.easa.sub === 'A3' },
      { quiz: { q: 'The DJI M300 RTK has a mass of 6.3 kg with batteries and no class mark. It was on the market before 2024. Where can you fly it in the open category?', opts: ['A1, over people', 'A2, 30 m from people', 'A3, far from people and 150 m from built-up areas', 'Nowhere: it needs the specific category'], a: 2, why: 'Legacy drones (no class mark, on the market before 1 January 2024) from 250 g to 25 kg fly in A3. Flight closer to people needs the specific category.' } },
      { quiz: { q: 'You fly a C2 drone at 50 m altitude in A2, not in low-speed mode. How far must you stay from uninvolved people?', opts: ['5 m', '30 m', '50 m', '150 m'], a: 2, why: 'The minimum is 30 m. But the 1:1 rule says the horizontal distance must be at least equal to the altitude. At 50 m altitude you must keep 50 m away.' } },
    ] },

    { id: 'aircraft', title: 'Know your aircraft', sub: 'Parts of the M300 RTK and their functions', steps: [
      { enter() { enterSim(); resetDrone(); sim.toggleMap(false); sim.setCam('inspect'); sim.showParts(true); }, leave() { sim.showParts(false); sim.setCam('chase'); },
        html: `<h3>The DJI Matrice 300 RTK</h3>
        <p>This is an industrial quadcopter. It is the example A3 aircraft in this simulator. Drag to rotate the view. Scroll to zoom. Click a label to read about that part.</p>
        <table><tr><td>Mass</td><td>6.3 kg with two batteries (max take-off 9 kg)</td></tr><tr><td>Size</td><td>810 × 670 × 430 mm unfolded, without propellers</td></tr>
        <tr><td>Max speed</td><td>17 m/s (P mode), 23 m/s (S mode)</td></tr><tr><td>Flight time</td><td>Up to 55 min (no payload)</td></tr><tr><td>Wind limit</td><td>12 m/s</td></tr><tr><td>Weather</td><td>IP45</td></tr></table>`,
        task: 'Click at least <b>five</b> part labels on the drone.', check: () => new Set(evs('part').map(e => e.data.i)).size >= 5,
        fallback: 'Part labels need the M300 model file (models/matrice_300_rtk.glb). Without it you can skip this step.' },
      { html: `<h3>How a quadcopter controls itself</h3>
        <p>A quadcopter has no control surfaces. It steers only by changing the speed of its four motors:</p>
        <ul><li><b>Climb or descend:</b> All four motors run faster or slower.</li><li><b>Tilt (roll and pitch):</b> Motors on one side run faster. The other side runs slower. This points some thrust sideways. The drone moves in that direction.</li>
        <li><b>Turn (yaw):</b> Diagonal pairs spin in the same direction. Adjacent motors spin in opposite directions. Speed up one pair and slow the other. The body turns.</li></ul>
        <p>The flight controller (ArduPilot in this simulator, DJI on a real M300) does this hundreds of times per second. It uses gyros, accelerometers, a compass, a barometer and GNSS.</p>` },
      { quiz: { q: 'How does a quadcopter turn (yaw) on the spot?', opts: ['It tilts its propellers', 'It speeds up one diagonal pair of motors and slows the other pair', 'It uses a small tail rotor', 'It moves the battery'], a: 1, why: 'Each propeller applies a torque to the body. Diagonal pairs spin in the same direction. A change in the balance between pairs turns the body. Total lift stays the same.' } },
      { quiz: { q: 'Which part gives the autopilot the position of the drone over the ground?', opts: ['The gimbal camera', 'The GNSS/RTK antennas', 'The landing gear', 'The front LEDs'], a: 1, why: 'GNSS gives position data. RTK corrections make it accurate to centimetres. Vision sensors help when the drone hovers close to surfaces.' } },
      { html: `<h3>Before each flight: walk-around check</h3>
        <ul><li>Make sure the arms are locked. Check that all propellers are undamaged and on the correct motors.</li><li>Make sure the batteries are charged and secure. In cold weather, check battery temperature.</li><li>Make sure the gimbal and payload are secure. Clean the lens.</li><li>Check that sensors and antennas are clean and undamaged.</li><li>Check firmware, home point and return altitude in the app.</li></ul>` },
    ] },

    { id: 'attitude', title: 'Attitude: roll, pitch, yaw', sub: 'How the drone tilts and turns', steps: [
      { enter() { enterSim(); resetDrone(); sim.toggleMap(false); sim.setCam('chase'); sim.showAxes(true); }, leave() { sim.showAxes(false); },
        html: `<h3>Three axes</h3>
        <p>The coloured arrows on the drone show its three axes:</p>
        <ul><li><b style="color:#d42c22">Roll</b>: rotation around the nose-to-tail axis. The drone tilts left or right.</li><li><b style="color:#1f9e45">Pitch</b>: rotation around the left-to-right axis. The nose goes up or down.</li><li><b style="color:#0a6fe0">Yaw</b>: rotation around the vertical axis. This changes the heading.</li></ul>
        <p>The round instrument at the bottom left is the <b>attitude indicator</b>. Blue is sky. Brown is ground. The yellow symbol shows the drone. The number below is the heading.</p>`,
        task: `Press ${k('T')} to arm and take off. Wait until the mode shows LOITER.`, check: () => (S.mode === 'LOITER' || S.mode === 'ALT_HOLD') && sim.relH() > 3 },
      { html: `<h3>Pitch</h3><p>To fly forward, a multirotor tilts its nose down. Part of the thrust pushes the drone forward. Watch the attitude indicator and the green arrow.</p>`,
        task: `Hold ${k('W')} to fly forward. Wait until the pitch is about −15° (nose down). Release the key. Watch the drone pitch up to brake.`, check: () => (ctx.v.minP ?? 0) < -12 },
      { html: `<h3>Roll</h3><p>Sideways flight works the same way. The drone rolls towards the direction it moves.</p>`,
        task: `Use ${k('A')} or ${k('D')} to fly sideways. Wait until the roll is about 15°.`, check: () => (ctx.v.maxR ?? 0) > 12 },
      { html: `<h3>Yaw</h3><p>Yaw turns the nose without a tilt. Heading is measured clockwise from north. 090° is east. 180° is south.</p>`,
        task: `Turn with ${k('←')}/${k('→')} (or ${k('Q')}/${k('E')}) through at least <b>180°</b>.`, check: () => Math.abs(ctx.v.yawSum ?? 0) > Math.PI },
      { html: `<h3>Pilot view</h3><p>In the open category you fly in <b>visual line of sight</b>. You watch the drone with your eyes, not a screen. Press ${k('C')} until the camera shows <b>pilot view</b>. You now stand next to the pad. Your head follows the drone.</p>
        <ul><li>At 100 m the M300 is only a few pixels wide. The yellow ring is a training aid. Press ${k('B')} to hide it.</li>
        <li>Controls stay relative to the drone nose. When the nose points <b>at you</b> (nose-in), left and right are reversed.</li>
        <li>If trees or a building block your view of the drone, the HUD shows a warning.</li></ul>`,
        task: `Switch to pilot view. Fly more than 100 m away. Turn the drone so its nose points at you. Try left and right movements.`, check: () => S.cam === 'pilot' && sim.pilotInfo().dist > 100 && sim.pilotInfo().noseIn },
      { html: `<h3>Speed and tilt</h3><p>Hold ${k('Shift')} for fast mode. The drone tilts more (up to 30°) and flies faster. More tilt gives more speed, but leaves less thrust for climbing and for wind.</p>`,
        task: `Fly fast for a moment. Then press ${k('L')} to land. LAND mode descends slowly near the ground and disarms at touchdown.`, check: () => evs('landed').length > 0 },
      { quiz: { q: 'The drone hovers, facing north. You want it to move east without a turn. What does the drone do?', opts: ['Yaws right to 090°', 'Rolls right', 'Pitches nose down', 'Pitches nose up'], a: 1, why: 'East is to the right of the drone. It rolls right. Yaw would turn the nose but not move the drone.' } },
      { quiz: { q: 'In steady forward flight with wind, why does a multirotor keep its nose tilted down?', opts: ['To see the ground better', 'Part of the thrust must push forward against air drag', 'The battery is in front', 'To cool the motors'], a: 1, why: 'Thrust is the only force the drone can control. To balance drag, part of the thrust must point forward. In a strong headwind, the drone tilts more just to hold position.' } },
    ] },

    { id: 'mission', title: 'Plan and fly a mission', sub: 'Waypoints, altitude, speed, AUTO mode', steps: [
      { enter() { enterSim(); resetDrone(); sim.setCam('chase'); sim.toggleMap(true); sim.setTab('mission'); },
        html: `<h3>Missions in Mission Planner</h3>
        <p>A mission is a list of commands. The most common command is <b>WAYPOINT</b>: fly to a latitude, longitude and altitude. Other commands include TAKEOFF, DO_CHANGE_SPEED, RETURN_TO_LAUNCH and LAND.</p>
        <ul><li><b>Altitude</b> is relative to home (the take-off point), not above the ground at the waypoint. Over a hill or a tall tree the drone can be much closer to the ground than you expect.</li>
        <li><b>WP_SPD</b> sets the speed between waypoints. <b>WP_SPD_UP / WP_SPD_DN</b> set the climb and descent speeds.</li><li>A waypoint counts as reached when the drone is within <b>WP_RADIUS_M</b>.</li></ul>
        <p>Flight modes you will use: <b>AUTO</b> (flies the mission), <b>LOITER</b> (holds position; you fly with the keys), <b>RTL</b> (return to launch) and <b>LAND</b>.</p>` },
      { html: `<h3>Draw your mission</h3>
        <p>On the map: click to add a waypoint. Drag a waypoint to move it. Right-click to delete it. Scroll to zoom. Drag the background to pan. The yellow H is home (your position).</p>
        <p>Set the altitude before you click. Use "apply to all" to change every waypoint at once.</p>`,
        enter() { S.wp.length = 0; sim.changed(); sim.setTab('mission'); },
        task: 'Draw a mission with at least <b>four</b> waypoints at 40–60 m altitude. Stay within 400 m of home.', check: () => S.wp.length >= 4 },
      { html: `<h3>Pre-flight check</h3>
        <p>Open the <b>Pre-flight</b> tab. It checks your plan against open-category rules and aircraft limits. Checks include: altitude above the ground along the route, distance from built-up areas, obstacle clearance, line of sight, geofence and battery.</p>
        <div class="tip">The airspace warning stays on. It reminds you that this area needs ATC permission or local zone conditions.</div>`,
        task: `Open ${tabBtn('check', 'Pre-flight')} and correct the plan until there are <b>no red ❌ items</b>.`, check: () => evs('check').some(e => e.data.fails === 0) },
      { html: `<h3>Fly the mission</h3><p>Click <b>Take off &amp; fly mission</b> (or press ${k('G')}). The drone takes off and enters AUTO mode. Watch the waypoints and the HUD.</p>
        <ul><li>${k('Space')} pauses (LOITER) and resumes the mission.</li><li>Any movement key takes over in LOITER. The pilot always has authority.</li><li>${k('C')} changes the camera. Try the gimbal camera.</li></ul>`,
        task: 'Fly the full mission and land at home.', check: () => evs('mission_done').length > 0 && evs('landed').length > 0 },
      { html: `<h3>Export to Mission Planner</h3><p><b>Export .waypoints</b> saves the plan as a WPL 110 file with WGS84 coordinates. Open it in Mission Planner with <i>Plan → Load WP File</i>, or use it in your SITL setup.</p>`,
        task: 'Optional: export your mission.', check: () => evs('export').length > 0, optional: true },
      { quiz: { q: 'Your waypoint altitude is 50 m (relative to home). The ground at the waypoint is 20 m higher than at home. What is the altitude above the ground at that waypoint?', opts: ['50 m', '70 m', '30 m'], a: 2, why: 'Relative altitude is measured from home. 50 − 20 = 30 m above the ground at that point. Over a valley the reverse applies: you can exceed 120 m above the ground.' } },
    ] },

    { id: 'fence', title: 'Geofence', sub: 'FENCE_* parameters, polygons and breaches', steps: [
      { enter() { enterSim(); resetDrone(); sim.toggleMap(true); sim.setTab('fence'); document.querySelector('[data-pane="fence"] .paramSection')?.setAttribute('open',''); },
        html: `<h3>What a geofence does</h3>
        <p>A geofence is a virtual boundary. The autopilot enforces it. If the drone crosses the boundary, the autopilot takes control with a <b>fence action</b>. This protects against errors: a wrong waypoint, a wind gust or a loss of orientation.</p>
        <table><tr><td><code>FENCE_ENABLE</code></td><td>0 = off, 1 = on.</td></tr>
        <tr><td><code>FENCE_TYPE</code></td><td>Bitmask: 1 = max altitude, 2 = circle around home, 4 = polygons, 8 = min altitude. Default 7 = 1+2+4.</td></tr>
        <tr><td><code>FENCE_ALT_MAX</code></td><td>Ceiling above home (default 100 m).</td></tr><tr><td><code>FENCE_RADIUS</code></td><td>Circle radius (default 300 m).</td></tr>
        <tr><td><code>FENCE_MARGIN</code></td><td>Buffer distance from the fence line (default 2 m).</td></tr>
        <tr><td><code>FENCE_ACTION</code></td><td>0 = report only, 1 = RTL or land (default), 2 = always land, 3 = SmartRTL/RTL/land, 4 = brake or land, 5 = SmartRTL or land.</td></tr></table>`,
        task: 'In the Parameters section, set <b>FENCE_ENABLE = 1</b>.', check: () => P.FENCE_ENABLE === 1 },
      { html: `<h3>A ceiling below 120 m</h3><p>In the open category, a fence ceiling is a good safety measure for the 120 m rule. FENCE_ALT_MAX is measured from home. Leave margin for terrain that is higher than home.</p>`,
        task: 'Set <b>FENCE_ALT_MAX</b> to <b>80</b> m.', check: () => P.FENCE_ALT_MAX === 80 },
      { enter() { sim.setTab('fence'); },
        html: `<h3>Draw a polygon fence</h3>
        <p>The circle is centred on home. A polygon can follow the shape of your area. On the <b>Geofence</b> tab, select <b>Inclusion polygon</b> and click the corners. Use <b>Box around mission</b> for a quick start.</p>
        <p>An <b>exclusion zone</b> (red) is an area the drone must not enter. For example: a group of houses.</p>`,
        task: 'Draw an inclusion polygon with at least 3 corners around home. Keep it small enough to fly out of (a few hundred metres).', check: () => S.fence.incl.length >= 3 && sim.fenceState(S.home.x, S.home.z, 0).out.length === 0 },
      { html: `<h3>Test a breach</h3>
        <p>Now fly out of the fence on purpose. Watch what the autopilot does. With FENCE_ACTION = 1 it switches to <b>RTL</b> and returns home.</p>
        <p>After a breach the autopilot creates a backup fence 20 m further out. If the drone goes more than 100 m outside the fence, ArduPilot lands immediately.</p>`,
        task: `Press ${k('T')} to take off. Fly with ${k('W')} (hold ${k('Shift')} for more speed) across the green line or above 80 m. Let the drone return home and land.`, check: () => evs('breach').length > 0 && evs('landed').length > 0 },
      { quiz: { q: 'FENCE_ACTION = 0. What happens when the drone crosses the fence?', opts: ['It returns home', 'It lands', 'Nothing happens. The breach is only reported.', 'It refuses to arm'], a: 2, why: 'Action 0 only reports the breach to the ground station. It is useful for testing but gives no protection.' } },
      { quiz: { q: 'You set FENCE_TYPE = 3. Which fences are active?', opts: ['Polygons only', 'Max altitude and the circle around home', 'Max altitude, circle and polygons', 'Min and max altitude'], a: 1, why: '3 = 1 (max altitude) + 2 (circle). Polygons need bit 4. Min altitude needs bit 8.' } },
      { quiz: { q: 'The drone is on the ground, outside the polygon fence. FENCE_ENABLE = 1. What happens when you try to arm?', opts: ['It arms and returns into the fence', 'The autopilot refuses to arm. A pre-arm message appears.', 'It arms and lands again'], a: 1, why: 'ArduPilot does not arm while the vehicle is outside an enabled fence. Try it: move home outside your polygon and press T.' } },
    ] },

    { id: 'rally', title: 'Rally points and RTL', sub: 'Where the drone goes when it returns', steps: [
      { enter() { enterSim(); resetDrone(); sim.toggleMap(true); sim.setTab('rally'); document.querySelector('[data-pane="rally"] .paramSection')?.setAttribute('open',''); },
        html: `<h3>Return to launch (RTL)</h3>
        <p>RTL brings the drone back automatically. It activates after a command, a fence breach, a lost link or low battery. RTL has four phases:</p>
        <ol><li><b>Climb</b> to <code>RTL_ALT_M</code> (default 15 m above home), and at least <code>RTL_CLIMB_MIN_M</code>. The fence ceiling limits the climb.</li><li><b>Return</b> at <code>RTL_SPEED_MS</code> (0 = use WP_SPD).</li>
        <li><b>Loiter</b> for <code>RTL_LOIT_TIME</code> (5000 ms).</li><li><b>Land</b>, or stop at <code>RTL_ALT_FINAL_M</code> if it is above 0.</li></ol>
        <div class="tip">In ArduPilot 4.6 and older, the parameter names were RTL_ALT, RTL_CLIMB_MIN, RTL_SPEED and RTL_ALT_FINAL. Units were centimetres. The Parameters section shows both formats.</div>
        <p>15 m is lower than many trees and roofs at Ljungbyhed. Set RTL_ALT_M high enough to clear all obstacles.</p>`,
        task: 'Set <b>RTL_ALT_M</b> to at least <b>40</b> m.', check: () => P.RTL_ALT_M >= 40 },
      { enter() { sim.setTab('rally'); },
        html: `<h3>Rally points</h3>
        <p>Home is not always the best return destination. It can be far away, or people can be there. A <b>rally point</b> is an alternative landing place.</p>
        <p>On RTL the drone flies to the <b>nearest rally point</b> at the rally point altitude:</p>
        <ul><li><code>RALLY_INCL_HOME = 1</code> (default): Home counts as a rally point. If home is nearer, the drone goes home.</li><li><code>RALLY_LIMIT_KM</code> (default 0.3): If the nearest rally point is further than this distance, the drone goes home.</li></ul>`,
        task: 'On the Rally tab, place <b>two</b> rally points in open areas, a few hundred metres from home in different directions.', check: () => S.rally.length >= 2 },
      { html: `<h3>Test the choice</h3><p>Take off and fly towards one of your rally points, until it is nearer than home. Then press ${k('H')} for RTL. A message tells you the destination.</p>
        <div class="tip">If the drone goes home, check RALLY_LIMIT_KM (the dashed purple rings on the Rally tab show the limit). Set it to 0 to always use the nearest rally point.</div>`,
        task: `Trigger an RTL that goes to a <b>rally point</b>. Land there.`, check: () => evs('rtl').some(e => e.data.target === 'rally') && evs('landed').some(e => e.data.dHome > 30) },
      { quiz: { q: 'RALLY_INCL_HOME = 1. The drone is 250 m from home and 300 m from the nearest rally point. Where does RTL go?', opts: ['The rally point', 'Home', 'It lands at the current position'], a: 1, why: 'Home is included and is nearer than the rally point. The drone goes home.' } },
      { quiz: { q: 'The drone does RTL to a rally point. At what altitude does the drone fly?', opts: ['RTL_ALT_M', 'The altitude set for that rally point', 'The current altitude', 'FENCE_ALT_MAX'], a: 1, why: 'Each rally point has its own altitude. Set it high enough to clear obstacles on the way. RTL_ALT_M is for the return to home.' } },
      { quiz: { q: 'Where must rally points be, relative to the geofence?', opts: ['Outside, so the drone leaves the fence on RTL', 'Inside the inclusion fence and outside exclusion zones', 'It does not matter'], a: 1, why: 'A rally point outside the fence causes RTL to trigger a breach. Keep rally points inside the fence, in open areas away from people.' } },
    ] },

    { id: 'capstone', title: 'Final exercise: an A3 operation', sub: 'Plan, check, fly and debrief', steps: [
      { enter() { enterSim(); resetDrone(); sim.toggleMap(true); sim.setTab('easa'); S.wp.length = 0; sim.changed(); },
        html: `<h3>The task</h3>
        <p>You are the remote pilot of an M300 RTK (no class mark, A3). A client wants an overview of the fields next to the runway. Plan this operation so that it is legal and safe in the open category.</p>
        <p>The simulator is reset to ArduPilot defaults. You need:</p>
        <ol><li>Class and subcategory: <b>No class mark 250 g–25 kg, A3</b>.</li><li>A mission with at least 4 waypoints, at most 120 m above the ground, at least 150 m from buildings.</li><li>Geofence on, ceiling not more than 120 m, around your mission.</li><li>At least one rally point inside the fence. Set an RTL altitude that clears obstacles.</li><li>A pre-flight check with no red items.</li></ol>`,
        task: 'Set up all items above. The checklist below updates as you work.', check: () => capstoneReady().every(c => c[1]), live: () => capstoneReady() },
      { html: `<h3>Fly the operation</h3><p>Start the mission. Watch the HUD warnings: AGL, distance to buildings, the VLOS guide ring and the fence.</p>`,
        enter() { sim.setTab('mission'); },
        task: 'Fly the mission and land.', check: () => evs('mission_done').length > 0 && evs('landed').length > 0 },
      { html: '<h3>Debrief</h3>', live: debrief, end: true },
    ] },
  ];

  function capstoneReady() {
    const R = (() => { try { return sim.preflight(); } catch { return []; } })();
    const fails = R.filter(r => r.lvl === 'fail').length;
    return [
      ['Class L25 / A3', S.easa.cls === 'L25' && S.easa.sub === 'A3'],
      ['4+ waypoints', S.wp.length >= 4],
      ['Fence on, ceiling ≤ 120 m', P.FENCE_ENABLE === 1 && (P.FENCE_TYPE & 1) && P.FENCE_ALT_MAX <= 120],
      ['Fence polygon or circle around the mission', ((P.FENCE_TYPE & 4) && S.fence.incl.length >= 3) || (P.FENCE_TYPE & 2)],
      ['Rally point', S.rally.length >= 1],
      ['Pre-flight check: no red items', S.wp.length > 0 && fails === 0],
    ];
  }
  function debrief() {
    const st = S.stats || {}, rows = [
      ['Max altitude above ground', `${(st.maxAGL ?? 0).toFixed(0)} m`, (st.maxAGL ?? 0) <= 120],
      ['Nearest building (in flight)', st.minBld > 1e8 ? '–' : `${(st.minBld ?? 0).toFixed(0)} m`, !(st.maxBufViol > 0)],
      ['Max distance from you', `${(st.maxDist ?? 0).toFixed(0)} m`, !(st.vlosViol > 0)],
      ['Fence breaches', `${st.breaches ?? 0}`, !(st.breaches > 0)],
      ['Line of sight blocked', `${(st.losBlocked ?? 0).toFixed(0)} s`, !((st.losBlocked ?? 0) > 1)],
      ['Distance flown', `${((st.path ?? 0) / 1000).toFixed(2)} km`, true],
      ['Battery remaining', `${S.battery.toFixed(0)} %`, S.battery >= 30],
    ];
    const ok = rows.every(r => r[2]);
    return `<table>${rows.map(r => `<tr><td>${r[2] ? '✅' : '⚠️'} ${r[0]}</td><td><b>${r[1]}</b></td></tr>`).join('')}</table>
      <p>${ok ? 'All items passed. Good work.' : 'Review the ⚠️ items. What would you change in the plan?'}</p>
      <h4>Discussion questions</h4><ul><li>Which part of your plan was nearest to a limit? Why?</li><li>What conditions would make you cancel this flight (weather, people, airspace)?</li><li>What would change if you used a C2 drone in A2?</li></ul>
      <p>You have completed Drone Academy. Export the mission, fence and rally files. Open them in Mission Planner or SITL to continue.</p>`;
  }

  // ------------------------------------------------------------------ UI
  function render() {
    if (!L) return renderHome();
    const st = L.steps[si], n = L.steps.length;
    let body = st.html || '';
    if (st.quiz) body += quizHTML(st.quiz, L.id + ':' + si);
    if (st.task) body += `<div class="task ${ctx.v.ok ? 'ok' : ''}" id="acTask">${ctx.v.ok ? '✅ ' : '▶ '}${st.task}${st.optional ? ' <i>(optional)</i>' : ''}</div>`;
    if (st.fallback && !sim.PARTS?.[0]?.el && st.enter) body += `<div class="tip" id="acFallback" hidden>${st.fallback}</div>`;
    if (st.live) body += `<div id="acLive"></div>`;
    box.innerHTML = `<header><button id="acHome" title="All lessons">☰</button><b>${LESSONS.indexOf(L) + 1}. ${L.title}</b><button id="acClose" title="Close">✕</button></header>
      <div class="prog"><i style="width:${(si + 1) / n * 100}%"></i></div><div class="body">${body}</div>
      <div class="nav"><button id="acBack" ${si ? '' : 'disabled'}>Back</button><span>Step ${si + 1} of ${n}</span>${st.end ? `<button id="acFinish" class="primary">Finish</button>` : `<button id="acNext" class="primary">Next</button>`}</div>`;
    $('#acHome').onclick = () => go(null); $('#acClose').onclick = close;
    $('#acBack').onclick = () => go(L, si - 1);
    if ($('#acNext')) $('#acNext').onclick = () => go(L, si + 1);
    if ($('#acFinish')) $('#acFinish').onclick = () => { store.done[L.id] = true; save(); go(null); ins?.say('You completed Drone Academy. Good work.', { emote: 'Dance' }); };
    box.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { sim.toggleMap(true); sim.setTab(b.dataset.tab); });
    box.querySelectorAll('.quiz input').forEach(inp => inp.onchange = () => answer(st.quiz, L.id + ':' + si, +inp.value));
    updateGate(); tick();
  }
  function quizHTML(q, id) {
    const a = store.quiz[id];
    return `<h3>Quick check</h3><p>${q.q}</p><div class="quiz">${q.opts.map((o, i) => `<label class="${a != null && i === a ? (a === q.a ? 'right' : 'wrong') : ''}"><input type="radio" name="q" value="${i}" ${a === i ? 'checked' : ''}> ${o}</label>`).join('')}</div>
      <div id="acWhy">${a != null ? (a === q.a ? `<div class="task ok">✅ Correct. ${q.why}</div>` : `<div class="tip">That is not correct. Try again.</div>`) : ''}</div>`;
  }
  function answer(q, id, i) {
    store.quiz[id] = i; save(); render();
    if (ins) i === q.a ? ins.say('Correct. ' + q.why, { emote: 'ThumbsUp' }) : ins.say(`That is not correct. Option ${'ABCDE'[i]} is wrong. Try again.`, { emote: 'No' });
  }
  function updateGate() {
    const st = L?.steps[si], nx = $('#acNext'); if (!st || !nx) return;
    let ok = true;
    if (st.quiz) ok = store.quiz[L.id + ':' + si] === st.quiz.a;
    if (st.task && !st.optional) ok = ctx.v.ok || ctx.v.skip;
    nx.disabled = !ok;
    if (st.task && !st.optional && !ok && !$('#acSkip')) { const b = document.createElement('button'); b.id = 'acSkip'; b.textContent = 'Skip'; b.title = 'Skip this task'; b.onclick = () => { ctx.v.skip = true; updateGate(); b.remove(); }; nx.before(b); }
  }
  function renderHome() {
    const done = LESSONS.filter(l => store.done[l.id]).length;
    box.innerHTML = `<header><b>Drone Academy</b><button id="acClose" title="Close">✕</button></header><div class="prog"><i style="width:${done / LESSONS.length * 100}%"></i></div>
      <div class="body"><p>EASA open-category UAS operations at Ljungbyhed. Do the lessons in order, or select one.</p>
      <ul class="lessons">${LESSONS.map((l, i) => `<li data-l="${i}" class="${store.done[l.id] ? 'done' : ''}"><span class="num">${store.done[l.id] ? '✓' : i + 1}</span><div><b>${l.title}</b><small>${l.sub}</small></div></li>`).join('')}</ul>
      <p style="color:#68757e;font-size:12px">${done} of ${LESSONS.length} done. Progress is saved in this browser. <a href="#" id="acReset">Reset progress</a></p></div>`;
    $('#acClose').onclick = close;
    box.querySelectorAll('[data-l]').forEach(li => li.onclick = () => go(LESSONS[+li.dataset.l], 0));
    $('#acReset').onclick = e => { e.preventDefault(); store = { done: {}, quiz: {} }; save(); renderHome(); };
  }
  function go(lesson, i = 0) {
    const old = L?.steps[si]; if (old?.leave) old.leave();
    if (lesson && i >= lesson.steps.length) { store.done[lesson.id] = true; save(); const nx = LESSONS[LESSONS.indexOf(lesson) + 1]; lesson = nx || null; i = 0; }
    if (L && lesson === L && i < si) { /* going back: keep store, rerun enter */ }
    L = lesson; si = Math.max(0, i); fresh();
    const st = L?.steps[si]; if (st?.enter) st.enter();
    store.cur = L ? [L.id, si] : null; save(); render(); box.querySelector('.body')?.scrollTo(0, 0); speakStep();
  }
  function tick() {
    if (!openFlag || !L) return;
    for (; evI < sim.events.length; evI++) { const e = sim.events[evI]; ctx.ev.push(e); if (!ins) continue;
      if (e.type === 'crash') ins.say('That was a crash. Do not worry. You are back at home. Try again. Fly slower near obstacles.', { emote: 'Death' });
      else if (e.type === 'breach' && P.FENCE_ACTION !== 0) ins.say('Fence breach. Watch what the autopilot does now.', { emote: 'Jump' });
      else if (e.type === 'prearm_fail') ins.say('The autopilot refused to arm. Read the pre-arm message at the bottom left.', { emote: 'No' }); }
    if (sim.active && S.armed) { // attitude tracking for the attitude lesson
      const a = sim.attitude(); ctx.v.minP = Math.min(ctx.v.minP ?? 0, a.pitch); ctx.v.maxR = Math.max(ctx.v.maxR ?? 0, Math.abs(a.roll));
      if (ctx.v.lastYaw != null) { let d = S.yaw - ctx.v.lastYaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; ctx.v.yawSum = (ctx.v.yawSum ?? 0) + d; } ctx.v.lastYaw = S.yaw;
    }
    const st = L.steps[si];
    if (st.task && !ctx.v.ok && st.check?.()) { ctx.v.ok = true; const t = $('#acTask'); if (t) { t.classList.add('ok'); t.innerHTML = '✅ ' + st.task + (st.optional ? ' <i>(optional)</i>' : ''); } $('#acSkip')?.remove(); updateGate(); ins?.say(['Good work.', 'Task complete.', 'Done. Press Next when you are ready.'][Math.floor(Math.random() * 3)], { emote: 'Yes' }); }
    const fb = $('#acFallback'); if (fb) fb.hidden = !!document.querySelector('#partLabels .plabel');
    const lv = $('#acLive'); if (lv && st.live) { const r = st.live(); const html = Array.isArray(r) ? `<table>${r.map(c => `<tr><td>${c[1] ? '✅' : '⬜'} ${c[0]}</td></tr>`).join('')}</table>` : r; if (lv._h !== html) { lv.innerHTML = html; lv._h = html; } }
  }
  function open() {
    if (openFlag) return; openFlag = true; box.hidden = false; $('#hud').hidden = true;
    const cur = store.cur && LESSONS.find(l => l.id === store.cur[0]);
    ins?.show();
    if (cur) { L = cur; si = Math.min(store.cur[1], cur.steps.length - 1); fresh(); render(); speakStep(); } else go(null);
    timer = setInterval(tick, 200);
  }
  function close() {
    if (!openFlag) return; openFlag = false; box.hidden = true; $('#hud').hidden = false; clearInterval(timer); ins?.close();
    const st = L?.steps[si]; if (st?.leave) st.leave();
  }
  // When a lesson is resumed from storage, rerun its setup the first time the sim is shown
  const _open = open;
  return { open() { _open(); const st = L?.steps[si]; if (st?.enter) st.enter(); }, close, get lessons() { return LESSONS; }, go: (i, s = 0) => go(LESSONS[i], s), state: () => ({ L: L?.id, si, ctx }) };
}
