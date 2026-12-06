/**
 * atmosphere.js — Sun disc, floating particles, and low ground fog
 * Subtle atmospheric touches: a sun sprite, dust/pollen particles,
 * and dawn/dusk ground fog.
 *
 * Usage:
 *   import { initAtmosphere } from './atmosphere.js';
 *   const atmo = initAtmosphere({ THREE, renderer, scene, camera, sun, SUN_DIR });
 *   // in frame loop:   atmo.update(dt, camera);
 *   // instead of renderer.render(scene, camera):   atmo.render();
 *   // on light change:   atmo.onLight(elevation, nightF, overcast);
 */

export function initAtmosphere({ THREE, renderer, scene, camera, sun, SUN_DIR }) {

  /* ── sun disc ────────────────────────────────────────────── */
  // A bright billboard sprite that tracks the directional light
  const sunTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 60);
    r.addColorStop(0,    'rgba(255,255,240,1)');
    r.addColorStop(0.15, 'rgba(255,248,220,0.95)');
    r.addColorStop(0.4,  'rgba(255,230,180,0.3)');
    r.addColorStop(0.7,  'rgba(255,210,140,0.08)');
    r.addColorStop(1,    'rgba(255,200,120,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();

  const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({
    map: sunTex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    fog: false,
    toneMapped: false
  }));
  sunDisc.renderOrder = 999;
  sunDisc.scale.setScalar(400);
  scene.add(sunDisc);

  /* ── floating particles — dust / pollen in the air ───────── */
  const NPART = 600;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new Float32Array(NPART * 3);
  const pAlpha = new Float32Array(NPART);
  const SPREAD = 500, HEIGHT = 120;

  for (let i = 0; i < NPART; i++) {
    pPos[i * 3]     = (Math.random() - 0.5) * SPREAD;
    pPos[i * 3 + 1] = Math.random() * HEIGHT + 2;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * SPREAD;
    pAlpha[i] = Math.random();
  }
  pGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));

  const pMat = new THREE.PointsMaterial({
    size: 1.8,
    color: '#e8ddd0',
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true
  });
  const particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  scene.add(particles);

  /* ── low fog plane — ground-hugging mist at dawn/dusk ───── */
  const fogTex = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    // Soft radial noise pattern for the fog plane
    for (let i = 0; i < 80; i++) {
      const x = Math.random() * 256, y = Math.random() * 256;
      const r = 20 + Math.random() * 60;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(255,255,255,${0.02 + Math.random() * 0.04})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  })();

  const lowFog = new THREE.Mesh(
    new THREE.PlaneGeometry(5000, 2500),
    new THREE.MeshBasicMaterial({
      map: fogTex,
      color: '#d8dce0',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      fog: true
    })
  );
  lowFog.rotation.x = -Math.PI / 2;
  lowFog.position.y = 3;
  lowFog.renderOrder = -1;
  scene.add(lowFog);

  /* ── state ──────────────────────────────────────────────── */
  let elev = 40, night = 0, oc = false;

  /* ── public API ─────────────────────────────────────────── */
  return {

    /** Call when sun / time-of-day changes */
    onLight(elevation, nightF, overcast) {
      elev = elevation; night = nightF; oc = overcast;

      // Sun disc — bright at low angles, fade at high noon and below horizon
      const t = THREE.MathUtils.clamp;
      const sunVis = t(elevation, -2, 6) * (1 - t(elevation, 25, 55) * 0.7) * (overcast ? 0.15 : 1);
      sunDisc.material.opacity = sunVis;
      sunDisc.scale.setScalar(300 + 200 * t(6 - elevation, 0, 10) / 10); // bigger near horizon

      // Sun disc color: warm near horizon, white high
      const warmth = t((10 - elevation) / 12, 0, 1);
      sunDisc.material.color.setRGB(
        1,
        THREE.MathUtils.lerp(1, 0.85, warmth),
        THREE.MathUtils.lerp(0.95, 0.5, warmth)
      );

      // Particle visibility — most visible in golden light, invisible at night
      const partVis = t(elevation, -3, 5) * (1 - night) * (overcast ? 0.4 : 1);
      pMat.opacity = partVis * 0.3;
      pMat.color.set(elevation < 5 ? '#f0c8a0' : '#e8ddd0'); // warm tint at golden hour

      // Low fog — appears at dawn/dusk and early morning
      const fogVis = Math.max(
        t((6 - Math.abs(elevation - 3)) / 6, 0, 1),  // peak at ~3° elevation (dawn/dusk)
        t((10 - elevation) / 12, 0, 1) * 0.3            // slight haze at low sun
      ) * (overcast ? 1.3 : 1) * (1 - night * 0.5);
      lowFog.material.opacity = THREE.MathUtils.clamp(fogVis * 0.18, 0, 0.25);
      lowFog.material.color.set(elevation < 3 ? '#c8a888' : '#d8dce0');
    },

    /** Call every frame */
    update(dt, cam) {
      // Position sun disc far from camera in sun direction
      sunDisc.position.copy(cam.position).addScaledVector(SUN_DIR, 4000);

      // Animate particles — gentle drift around the camera
      const pos = pGeo.attributes.position;
      const cx = cam.position.x, cz = cam.position.z;
      for (let i = 0; i < NPART; i++) {
        const ix = i * 3, iy = ix + 1, iz = ix + 2;
        // Slow upward drift + horizontal wander
        pos.array[iy] += dt * (0.3 + pAlpha[i] * 0.4);
        pos.array[ix] += dt * Math.sin(pAlpha[i] * 6.28 + pos.array[iy] * 0.1) * 0.6;
        pos.array[iz] += dt * Math.cos(pAlpha[i] * 4.17 + pos.array[iy] * 0.08) * 0.5;

        // Re-centre around camera when too far
        const dx = pos.array[ix] - cx, dz = pos.array[iz] - cz;
        if (dx * dx + dz * dz > SPREAD * SPREAD * 0.25 || pos.array[iy] > HEIGHT) {
          pos.array[ix] = cx + (Math.random() - 0.5) * SPREAD;
          pos.array[iy] = 2 + Math.random() * 10;
          pos.array[iz] = cz + (Math.random() - 0.5) * SPREAD;
        }
      }
      pos.needsUpdate = true;

      // Animate low fog UV scrolling
      fogTex.offset.x += dt * 0.003;
      fogTex.offset.y += dt * 0.001;
    },

    /** Call instead of renderer.render(scene, camera) — no post-processing */
    render() {
      renderer.render(scene, camera);
    },

    /** Call on window resize (no-op without post-processing, kept for API compat) */
    resize(w, h) {},

    // expose for external access
    sunDisc,
    particles,
    lowFog
  };
}
