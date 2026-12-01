// instructor.js — an animated robot instructor with a voice, for Drone Academy.
// Model: RobotExpressive by Tomás Laulhé (Quaternius), CC0 1.0, with face morphs by Don McCurdy (from the three.js examples).
// Voice: the browser's built-in speech synthesis (Web Speech API), so no audio files or servers are needed.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SAY = [ // make written text sound right when read aloud
  [/<[^>]+>/g, ' '], [/&amp;/g, 'and'], [/&lt;/g, 'less than'], [/&gt;/g, 'more than'], [/&nbsp;/g, ' '],
  [/←/g, 'left arrow'], [/→/g, 'right arrow'], [/↑/g, 'up arrow'], [/↓/g, 'down arrow'], [/[▶✅⚠️❌⬜☰]/g, ''],
  [/≈/g, 'about'], [/×/g, ' by '], [/−/g, 'minus '], [/–|—/g, ', '], [/(\d)\s*°/g, '$1 degrees'],
  [/(\d)\s*m\/s\b/g, '$1 metres per second'], [/(\d)\s*km\b/g, '$1 kilometres'], [/(\d)\s*kg\b/g, '$1 kilos'], [/(\d)\s*mm\b/g, '$1 millimetres'], [/(\d)\s*ms\b/g, '$1 milliseconds'], [/(\d)\s*m\b/g, '$1 metres'], [/(\d)\s*g\b/g, '$1 grams'], [/(\d)\s*px\b/g, '$1 pixels'], [/(\d)\s*min\b/g, '$1 minutes'], [/(\d) s\b/g, '$1 seconds'],
  [/\be\.g\./gi, 'for example'], [/\bi\.e\./gi, 'that is'], [/\bVLOS\b/g, 'V-loss'], [/\bRTL\b/g, 'R T L'], [/\bAGL\b/g, 'A G L'], [/\bATC\b/g, 'A T C'], [/\bEASA\b/g, 'Easa'], [/\bSITL\b/g, 'sittle'], [/\bGNSS\b/g, 'G N S S'], [/\bRTK\b/g, 'R T K'], [/\bHUD\b/g, 'hud'], [/\bNOTAMs?\b/g, 'notams'], [/\bWP\b/g, 'waypoint'], [/\bLFV\b/g, 'L F V'], [/\bESTL\b/g, 'E S T L'], [/\bTFHS\b/g, 'T F H S'], [/\bM300\b/g, 'M 300'], [/\bDrönarkarta\b/g, 'drone map'], [/\bdrönarkort\b/gi, 'drone-card'],
  [/\b([A-Z]+)_([A-Z_]+)\b/g, (m) => m.toLowerCase().replace(/_/g, ' ')], [/\s+/g, ' '],
];
export const speakable = html => SAY.reduce((t, [a, b]) => t.replace(a, b), ' ' + html + ' ').trim();

export function initInstructor(THREE) {
  const KEY = 'ljb-instructor';
  let prefs = { muted: false, hidden: false, rate: 1.0 }; try { Object.assign(prefs, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
  const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };

  // ---- DOM: a small stage beside the academy panel
  const wrap = document.createElement('div'); wrap.id = 'instructor'; wrap.hidden = true;
  wrap.innerHTML = `<canvas width="340" height="440"></canvas><div class="bubble" hidden></div>
    <div class="ibar"><button data-a="mute" title="Voice on/off"></button><button data-a="repeat" title="Say it again">↻</button><button data-a="stop" title="Stop talking">■</button><button data-a="hide" title="Hide the instructor">–</button></div>`;
  document.body.appendChild(wrap);
  const cv = wrap.querySelector('canvas'), bubble = wrap.querySelector('.bubble');
  const btn = a => wrap.querySelector(`[data-a="${a}"]`);
  const syncBtns = () => { btn('mute').textContent = prefs.muted ? '🔇' : '🔊'; btn('mute').title = prefs.muted ? 'Voice off (click to turn on)' : 'Voice on (click to mute)'; };
  syncBtns();

  // ---- three.js stage
  const renderer = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true }); renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, cv.width / cv.height, 0.1, 100);
  camera.position.set(1.2, 3.1, 11); camera.lookAt(0, 2.35, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.2)); const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(3, 8, 6); scene.add(sun);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0b6e8a, transparent: true, opacity: 0.18 })); scene.add(disc);

  let model = null, mixer = null, face = null, actions = {}, base = null, ready = false;
  const clock = { last: performance.now(), elapsedTime: 0, getDelta() { const n = performance.now(), d = (n - this.last) / 1000; this.last = n; this.elapsedTime += d; return d; } };
  new GLTFLoader().load('./models/RobotExpressive.glb', g => {
    model = g.scene; model.rotation.y = -0.15; scene.add(model);
    { const bb = new THREE.Box3().setFromObject(model), c = bb.getCenter(new THREE.Vector3()), sz = bb.getSize(new THREE.Vector3());
      const d = (sz.y * 0.62) / Math.tan(camera.fov * Math.PI / 360); camera.position.set(c.x + d * 0.12, c.y + sz.y * 0.1, c.z + d); camera.lookAt(c.x, c.y + sz.y * 0.04, c.z);
      disc.position.y = bb.min.y + 0.01; disc.scale.setScalar(sz.x / 3); }
    mixer = new THREE.AnimationMixer(model);
    for (const clip of g.animations) actions[clip.name] = mixer.clipAction(clip);
    for (const n of ['Jump', 'Yes', 'No', 'Wave', 'Punch', 'ThumbsUp', 'Death']) { const a = actions[n]; if (a) { a.clampWhenFinished = true; a.loop = THREE.LoopOnce; } }
    model.traverse(o => { if (o.morphTargetDictionary && o.morphTargetDictionary.Surprised != null) face = o; });
    base = actions.Idle; base.play();
    mixer.addEventListener('finished', () => { if (cur && cur !== base) { cur.fadeOut(0.3); base.reset().fadeIn(0.3).play(); cur = base; } });
    ready = true; if (pending) { emote(pending); pending = null; }
  }, undefined, e => { console.warn('Instructor model failed to load', e); wrap.classList.add('nomodel'); });

  let cur = null, pending = null;
  function emote(name) {
    if (!ready) { pending = name; return; }
    const a = actions[name]; if (!a) return;
    if (name === 'Idle' || name === 'Dance' || name === 'Standing') { // looping states
      if (cur && cur !== a) cur.fadeOut(0.4); base = a; a.reset().fadeIn(0.4).play(); cur = a; if (name === 'Dance') setTimeout(() => emote('Idle'), 4000); return;
    }
    (cur || base).fadeOut(0.2); a.reset().setEffectiveTimeScale(1).fadeIn(0.2).play(); cur = a;
  }

  // ---- voice
  const synth = window.speechSynthesis; let voice = null, talking = false, lastText = '', queue = 0;
  function pickVoice() {
    const vs = synth?.getVoices() || []; if (!vs.length) return;
    const score = v => (/^en(-|_)?(GB|IE|AU|US)/i.test(v.lang) ? 10 : /^en/i.test(v.lang) ? 5 : 0) + (/natural|neural|online|google/i.test(v.name) ? 4 : 0) + (/female|libby|sonia|samantha|aria|jenny|serena|kate|karen|moira|tessa/i.test(v.name) ? 1 : 0) + (v.localService ? 0 : 1);
    voice = vs.slice().sort((a, b) => score(b) - score(a))[0] || null;
  }
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }
  function stop() { if (synth) synth.cancel(); talking = false; queue = 0; }
  function say(html, { emote: em, show = true } = {}) {
    const text = speakable(html); if (!text) return; lastText = text;
    if (em) emote(em);
    if (show) { bubble.textContent = text.length > 170 ? text.slice(0, 167).replace(/\s\S*$/, '') + '…' : text; bubble.hidden = false; clearTimeout(say._t); say._t = setTimeout(() => bubble.hidden = true, Math.max(4000, text.length * 65)); }
    if (!synth || prefs.muted || wrap.hidden) return;
    stop();
    // Chrome stops long utterances after ~15 s, so speak sentence by sentence
    const parts = text.match(/[^.!?:;]+[.!?:;]*\s*/g) || [text], gen = ++say._gen;
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.trim()); if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = 'en-GB';
      u.rate = prefs.rate; u.pitch = 1.05;
      u.onstart = () => { if (say._gen === gen) talking = true; };
      u.onend = u.onerror = () => { if (say._gen === gen && i === parts.length - 1) talking = false; };
      synth.speak(u);
    });
    queue = parts.length;
  }
  say._gen = 0;

  btn('mute').onclick = () => { prefs.muted = !prefs.muted; savePrefs(); syncBtns(); if (prefs.muted) stop(); else say('Voice on.', { show: false }); };
  btn('repeat').onclick = () => { const m = prefs.muted; prefs.muted = false; say(lastText); prefs.muted = m; };
  btn('stop').onclick = () => { stop(); bubble.hidden = true; };
  btn('hide').onclick = () => { prefs.hidden = true; savePrefs(); hide(); showTab.hidden = false; };
  const showTab = document.createElement('button'); showTab.id = 'instructorTab'; showTab.textContent = '🤖 Instructor'; showTab.hidden = true; document.body.appendChild(showTab);
  showTab.onclick = () => { prefs.hidden = false; savePrefs(); show(); };

  // ---- render loop (only while visible)
  let raf = 0;
  function loop() {
    raf = requestAnimationFrame(loop); const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime;
    if (mixer) mixer.update(dt);
    if (face) { // a simple "talking" face and nod while the voice is speaking
      const i = face.morphTargetDictionary.Surprised, s = face.morphTargetDictionary.Sad;
      const k = talking ? 0.25 + 0.25 * Math.abs(Math.sin(t * 11)) * (0.6 + 0.4 * Math.sin(t * 3.7)) : 0;
      face.morphTargetInfluences[i] += (k - face.morphTargetInfluences[i]) * 0.35;
      if (s != null) face.morphTargetInfluences[s] *= 0.95;
      face.rotation.x = talking ? Math.sin(t * 2.3) * 0.05 : face.rotation.x * 0.9;
    }
    renderer.render(scene, camera);
  }
  function show() { if (prefs.hidden) { showTab.hidden = false; return; } wrap.hidden = false; showTab.hidden = true; if (!raf) { clock.getDelta(); loop(); } }
  function hide() { wrap.hidden = true; stop(); cancelAnimationFrame(raf); raf = 0; }

  return { say, emote, stop, show, close() { hide(); showTab.hidden = true; }, get muted() { return prefs.muted; }, speakable };
}
