/**
 * atmosphere.js — Sun disc sprite
 * A bright billboard sprite that tracks the directional light.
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

  /* ── public API ─────────────────────────────────────────── */
  return {

    /** Call when sun / time-of-day changes */
    onLight(elevation, nightF, overcast) {
      const t = THREE.MathUtils.clamp;

      // Sun disc — bright at low angles, fade at high noon and below horizon
      const sunVis = t(elevation, -2, 6) * (1 - t(elevation, 25, 55) * 0.7) * (overcast ? 0.15 : 1);
      sunDisc.material.opacity = sunVis;
      sunDisc.scale.setScalar(300 + 200 * t(6 - elevation, 0, 10) / 10);

      // Sun disc color: warm near horizon, white high
      const warmth = t((10 - elevation) / 12, 0, 1);
      sunDisc.material.color.setRGB(
        1,
        THREE.MathUtils.lerp(1, 0.85, warmth),
        THREE.MathUtils.lerp(0.95, 0.5, warmth)
      );
    },

    /** Call every frame */
    update(dt, cam) {
      sunDisc.position.copy(cam.position).addScaledVector(SUN_DIR, 4000);
    },

    /** Call instead of renderer.render(scene, camera) */
    render() {
      renderer.render(scene, camera);
    },

    /** No-op — kept for API compat */
    resize(w, h) {},

    sunDisc
  };
}
