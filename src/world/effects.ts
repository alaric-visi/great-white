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
      foam.spawn({
        x: x + Math.cos(a) * r, y: -0.05, z: z + Math.sin(a) * r, vx: Math.cos(a) * sp, vy: 0, vz: Math.sin(a) * sp,
        life: rr(2.5, 5.5), s0: rr(0.3, 0.6), s1: rr(1.2, 2.6) * power, a: rr(0.5, 0.9), drag: 1.1, rise: 0,
      });
    }
    for (let i = 0; i < nb; i++) {
      const a = rand() * TAU, r = Math.sqrt(rand()) * 1.5 * power;
      bubbles.spawn(tmp.set(x + Math.cos(a) * r, rr(-2.4, -0.15) * power, z + Math.sin(a) * r), rr(0.04, 0.15),
        Math.cos(a) * rr(0, 1.4), rr(-2.2, 0.4), Math.sin(a) * rr(0, 1.4));
    }
  }

  function bleed(p: THREE.Vector3, n: number, power: number): void {
    for (let i = 0; i < n; i++) {
      const size = 0.6 + 0.4 * power;
      blood.spawn({
        x: p.x + rr(-0.25, 0.25) * power, y: p.y + rr(-0.2, 0.2) * power, z: p.z + rr(-0.25, 0.25) * power,
        vx: rr(-1, 1) * power, vy: rr(-0.5, 0.8) * power, vz: rr(-1, 1) * power,
        life: rr(7, 13), s0: rr(0.25, 0.5) * size, s1: rr(1.6, 3.2) * size, a: rr(0.3, 0.55), drag: 0.9, rise: 0.03,
      });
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
