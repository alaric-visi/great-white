import * as THREE from 'three';
import { TAU } from '../util/math';
import { rand, rr } from '../util/random';
import type { Bubbles } from './bubbles';
import type { ParticlePool } from './particles';
import type { Surface } from './surface';

export type Effects = ReturnType<typeof createEffects>;

/** One-shot effects built from the particle systems: splashes, blood and bubble bursts. */
export function createEffects(deps: { surface: Surface; bubbles: Bubbles; foam: ParticlePool; blood: ParticlePool }) {
  const { surface, bubbles, foam, blood } = deps;
  const tmp = new THREE.Vector3();

  function surfaceSplash(x: number, z: number, power: number): void {
    surface.addRipple(x, z, 0.8 * power);
    const nf = Math.round(70 * power), nb = Math.round(120 * power);
    for (let i = 0; i < nf; i++) {
      const a = rand() * TAU, r = Math.sqrt(rand()) * 1.2 * power, sp = rr(0.3, 1.8) * power;
      foam.spawn(x + Math.cos(a) * r, -0.05, z + Math.sin(a) * r, Math.cos(a) * sp, 0, Math.sin(a) * sp,
        rr(2.5, 5.5), rr(0.3, 0.6), rr(1.2, 2.6) * power, rr(0.5, 0.9), 1.1, 0);
    }
    for (let i = 0; i < nb; i++) {
      const a = rand() * TAU, r = Math.sqrt(rand()) * 1.5 * power;
      bubbles.spawn(tmp.set(x + Math.cos(a) * r, rr(-2.4, -0.15) * power, z + Math.sin(a) * r), rr(0.04, 0.15),
        Math.cos(a) * rr(0, 1.4), rr(-2.2, 0.4), Math.sin(a) * rr(0, 1.4));
    }
  }

  function bleed(p: THREE.Vector3, n: number, power: number): void {
    for (let i = 0; i < n; i++) {
      blood.spawn(p.x + rr(-0.25, 0.25) * power, p.y + rr(-0.2, 0.2) * power, p.z + rr(-0.25, 0.25) * power,
        rr(-1, 1) * power, rr(-0.5, 0.8) * power, rr(-1, 1) * power,
        rr(7, 13), rr(0.25, 0.5) * (0.6 + 0.4 * power), rr(1.6, 3.2) * (0.6 + 0.4 * power), rr(0.3, 0.55), 0.9, 0.03);
    }
  }

  function bubbleBurst(p: THREE.Vector3, n: number, spread: number, up: number): void {
    for (let i = 0; i < n; i++) {
      bubbles.spawn(tmp.set(p.x + rr(-spread, spread), p.y + rr(-spread, spread), p.z + rr(-spread, spread)),
        rr(0.04, 0.12), rr(-0.8, 0.8), rr(0, up), rr(-0.8, 0.8));
    }
  }

  return { surfaceSplash, bleed, bubbleBurst };
}
