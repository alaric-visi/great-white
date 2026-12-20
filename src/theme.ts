import * as THREE from 'three';
import { LIGHT_SCALE } from './setup';
import { lerp } from './util/math';
import { MOTION } from './util/motion';
import type { Bubbles } from './world/bubbles';
import type { ParticlePool } from './world/particles';
import type { SunRay } from './world/rays';
import type { SandUniforms } from './world/sand';
import type { Surface } from './world/surface';

interface Palette {
  fog: THREE.Color; hemiSky: THREE.Color; hemiGround: THREE.Color; hemiI: number;
  key: THREE.Color; keyI: number; rim: THREE.Color; rimI: number;
  sand: THREE.Color; sandDark: THREE.Color; caustic: THREE.Color; causticI: number; ray: THREE.Color; rayI: number;
  snow: THREE.Color; snowI: number; twinkle: number; sky: THREE.Color; refl: THREE.Color; surfFog: THREE.Color; sun: THREE.Color;
  blood: THREE.Color; bloodI: number; foam: THREE.Color; bubble: THREE.Color; spark: number; shadow: number;
}

type KeysOf<T> = { [K in keyof Palette]: Palette[K] extends T ? K : never }[keyof Palette];
type ColorKey = KeysOf<THREE.Color>;
type NumberKey = KeysOf<number>;

const c = (hex: string) => new THREE.Color(hex);

// Day and night palettes, blended smoothly when the colour scheme changes.
function makePalettes(): { day: Palette; night: Palette } {
  return {
    day: {
      fog: c('#1f6a8c'), hemiSky: c('#c4ecff'), hemiGround: c('#24546b'), hemiI: 0.95, key: c('#fff4de'), keyI: 0.95, rim: c('#8fe3ff'), rimI: 0.4,
      sand: c('#c7b68c'), sandDark: c('#9c8b66'), caustic: c('#eafcff'), causticI: 0.35, ray: c('#e2f8ff'), rayI: 0.9,
      snow: c('#e6fbff'), snowI: 0.3, twinkle: 0, sky: c('#f4fdff'), refl: c('#62b8d8'), surfFog: c('#2a7da3'), sun: c('#fffbe8'),
      blood: c('#8e0f17'), bloodI: 0.6, foam: c('#ffffff'), bubble: c('#ffffff'), spark: 0, shadow: 0.35,
    },
    night: {
      fog: c('#071c30'), hemiSky: c('#5a7bb2'), hemiGround: c('#050f1b'), hemiI: 0.75, key: c('#aac6ff'), keyI: 0.5, rim: c('#55d0ff'), rimI: 0.55,
      sand: c('#3a465e'), sandDark: c('#232b3e'), caustic: c('#9ecbff'), causticI: 0.1, ray: c('#7fa2e0'), rayI: 0.35,
      snow: c('#7ef9ff'), snowI: 0.9, twinkle: 1, sky: c('#8fa7d6'), refl: c('#163454'), surfFog: c('#0b2440'), sun: c('#dce8ff'),
      blood: c('#5e0810'), bloodI: 0.75, foam: c('#cfe2ff'), bubble: c('#cfe6ff'), spark: 1, shadow: 0.15,
    },
  };
}

export interface ThemeTargets {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  fog: THREE.Fog;
  sand: SandUniforms;
  rays: SunRay[];
  snow: { uniforms: { uColor: { value: THREE.Color }; uOpacity: { value: number }; uTwinkle: { value: number } } };
  bubbles: Bubbles;
  surface: Surface;
  blood: ParticlePool;
  foam: ParticlePool;
  sparks: ParticlePool;
}

export type Theme = ReturnType<typeof createTheme>;

/**
 * Follows the page's colour scheme (the --mode CSS variable, which tracks
 * prefers-color-scheme and an optional data-theme attribute on <html>) and
 * blends the scene between its day and night looks.
 */
export function createTheme(targets: ThemeTargets) {
  const PAL = makePalettes();
  /** m: current blend (0 = day, 1 = night); target: where it is heading. */
  const state = { m: 0, target: 0, ready: false };

  const mixC = (out: THREE.Color, n: ColorKey, m: number) => out.copy(PAL.day[n]).lerp(PAL.night[n], m);
  const mixN = (n: NumberKey, m: number) => lerp(PAL.day[n], PAL.night[n], m);

  function read(): void {
    const cs = getComputedStyle(document.documentElement);
    state.target = (parseFloat(cs.getPropertyValue('--mode')) || 0) > 0.5 ? 1 : 0;
    if (!state.ready) {
      state.m = state.target;
      state.ready = true;
    }
  }

  function apply(t: number): void {
    const m = state.m;
    const { hemi, key, rim, fog, sand, rays, snow, bubbles, surface, blood, foam, sparks } = targets;
    mixC(hemi.color, 'hemiSky', m);
    mixC(hemi.groundColor, 'hemiGround', m);
    hemi.intensity = mixN('hemiI', m) * LIGHT_SCALE;
    mixC(key.color, 'key', m);
    key.intensity = mixN('keyI', m) * LIGHT_SCALE;
    mixC(rim.color, 'rim', m);
    rim.intensity = mixN('rimI', m) * LIGHT_SCALE;
    mixC(fog.color, 'fog', m);
    mixC(sand.uSand.value, 'sand', m);
    mixC(sand.uSandDark.value, 'sandDark', m);
    mixC(sand.uCaustic.value, 'caustic', m);
    sand.uCausticStrength.value = mixN('causticI', m);
    const rayI = mixN('rayI', m);
    for (const r of rays) {
      mixC(r.mesh.material.color, 'ray', m);
      r.mesh.material.opacity = r.base * rayI * (0.6 + 0.4 * Math.sin(t * r.sp + r.ph));
      r.mesh.rotation.z = r.rot + Math.sin(t * 0.15 + r.ph) * 0.03 * MOTION;
    }
    mixC(snow.uniforms.uColor.value, 'snow', m);
    snow.uniforms.uOpacity.value = mixN('snowI', m);
    snow.uniforms.uTwinkle.value = mixN('twinkle', m);
    mixC(bubbles.uniforms.uColor.value, 'bubble', m);
    const su = surface.uniforms;
    mixC(su.uSky.value, 'sky', m);
    mixC(su.uRefl.value, 'refl', m);
    mixC(su.uFog.value, 'surfFog', m);
    mixC(su.uSun.value, 'sun', m);
    mixC(blood.uniforms.uColor.value, 'blood', m);
    blood.uniforms.uOpacity.value = mixN('bloodI', m);
    mixC(foam.uniforms.uColor.value, 'foam', m);
    sparks.uniforms.uOpacity.value = mixN('spark', m);
  }

  const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
  darkQuery?.addEventListener('change', read);
  new MutationObserver(read).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });

  return { state, read, apply, mixN };
}
