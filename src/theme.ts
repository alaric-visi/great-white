import * as THREE from 'three';
import { LIGHT_SCALE } from './setup';
import { lerp } from './util/math';
import type { Bubbles } from './world/bubbles';
import type { ParticlePool } from './world/particles';
import type { createRays } from './world/rays';
import type { SandUniforms } from './world/sand';
import type { createSnow } from './world/snow';
import type { Surface } from './world/surface';
import { water } from './world/water';

// Day and night looks, blended smoothly when the colour scheme changes: [day, night].
const COLORS = {
  hemiSky: ['#cdeeff', '#5a7bb2'], hemiGround: ['#3f6f7c', '#0a1828'], key: ['#fff1d6', '#aac6ff'], rim: ['#8fe3ff', '#55d0ff'],
  waterTop: ['#74c9e2', '#1d4166'], waterMid: ['#196f98', '#0a2743'], waterDeep: ['#07344f', '#020c18'], glow: ['#4f8f98', '#25466b'],
  sand: ['#cdbb90', '#46536b'], sandDark: ['#8f7f5c', '#262f43'], ray: ['#d8f6ff', '#6f95d8'], snow: ['#e6fbff', '#7ef9ff'],
  sky: ['#f4fdff', '#8fa7d6'], refl: ['#62b8d8', '#163454'], sun: ['#fffbe8', '#dce8ff'],
  blood: ['#8e0f17', '#5e0810'], foam: ['#ffffff', '#cfe2ff'], bubble: ['#ffffff', '#cfe6ff'], spark: ['#7ef9ff', '#7ef9ff'],
} as const satisfies Record<string, readonly [string, string]>;

const NUMBERS = {
  hemiI: [0.85, 0.8], keyI: [1.25, 0.62], rimI: [0.3, 0.36], causticI: [0.62, 0.34], rayI: [0.26, 0.14],
  snowI: [0.3, 0.9], twinkle: [0, 1], bloodI: [0.6, 0.75], spark: [0, 1], shadow: [0.35, 0.15],
} as const satisfies Record<string, readonly [number, number]>;

type ColorKey = keyof typeof COLORS;
type NumberKey = keyof typeof NUMBERS;

export interface ThemeTargets {
  hemi: THREE.HemisphereLight;
  key: THREE.DirectionalLight;
  rim: THREE.DirectionalLight;
  sand: SandUniforms;
  rays: ReturnType<typeof createRays>;
  snow: ReturnType<typeof createSnow>;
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
export function createTheme({ hemi, key, rim, sand, rays, snow, bubbles, surface, blood, foam, sparks }: ThemeTargets) {
  /** m: current blend (0 = day, 1 = night); target: where it is heading. */
  const state = { m: 0, target: 0, ready: false };

  // Which colour or number in the palette drives what.
  const colorTargets: Array<[THREE.Color, ColorKey]> = [
    [hemi.color, 'hemiSky'], [hemi.groundColor, 'hemiGround'], [key.color, 'key'], [rim.color, 'rim'],
    [water.uWaterTop.value, 'waterTop'], [water.uWaterMid.value, 'waterMid'], [water.uWaterDeep.value, 'waterDeep'], [water.uGlow.value, 'glow'],
    [sand.uSand.value, 'sand'], [sand.uSandDark.value, 'sandDark'], [rays.uniforms.uColor.value, 'ray'], [snow.uniforms.uColor.value, 'snow'],
    [surface.uniforms.uSky.value, 'sky'], [surface.uniforms.uRefl.value, 'refl'], [surface.uniforms.uSun.value, 'sun'],
    [blood.uniforms.uColor.value, 'blood'], [foam.uniforms.uColor.value, 'foam'], [bubbles.uniforms.uColor.value, 'bubble'], [sparks.uniforms.uColor.value, 'spark'],
  ];
  const numberTargets: Array<[{ value: number }, NumberKey]> = [
    [water.uCausticStrength, 'causticI'], [rays.uniforms.uOpacity, 'rayI'], [snow.uniforms.uOpacity, 'snowI'], [snow.uniforms.uTwinkle, 'twinkle'],
    [blood.uniforms.uOpacity, 'bloodI'], [sparks.uniforms.uOpacity, 'spark'],
  ];
  const lights: Array<[THREE.Light, NumberKey]> = [[hemi, 'hemiI'], [key, 'keyI'], [rim, 'rimI']];
  const palette = Object.fromEntries(
    Object.entries(COLORS).map(([name, [day, night]]) => [name, [new THREE.Color(day), new THREE.Color(night)]]),
  ) as Record<ColorKey, [THREE.Color, THREE.Color]>;

  const mixN = (n: NumberKey, m: number): number => lerp(NUMBERS[n][0], NUMBERS[n][1], m);

  function read(): void {
    const cs = getComputedStyle(document.documentElement);
    state.target = (parseFloat(cs.getPropertyValue('--mode')) || 0) > 0.5 ? 1 : 0;
    if (!state.ready) {
      state.m = state.target;
      state.ready = true;
    }
  }

  let applied = -1;
  function apply(): void {
    const { m } = state;
    if (Math.abs(m - applied) < 1e-5) return; // nothing to do between changes of theme
    applied = m;
    for (const [out, name] of colorTargets) out.lerpColors(palette[name][0], palette[name][1], m);
    for (const [out, name] of numberTargets) out.value = mixN(name, m);
    for (const [light, name] of lights) light.intensity = mixN(name, m) * LIGHT_SCALE;
    water.uKey.value.copy(key.color).multiplyScalar(mixN('keyI', m));
  }

  const darkQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
  darkQuery?.addEventListener('change', read);
  new MutationObserver(read).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });

  return { state, read, apply, mixN };
}
