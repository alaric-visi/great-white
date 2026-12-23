import * as THREE from 'three';
import { TAU, smoothstep } from '../util/math';
import { rand, rr } from '../util/random';
import { createSprites } from './sprites';
import { sandAt } from './terrain';
import { WATER_GLSL, water } from './water';

const MAX = 700;
const SURFACE_Y = -0.06;

interface Bubble {
  on: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  s: number;
  age: number;
  life: number;
  ph: number;
}

export type Bubbles = ReturnType<typeof createBubbles>;

/** All bubbles in one cloud of sprites. */
export function createBubbles(scene: THREE.Scene) {
  const uniforms = { ...water, uColor: { value: new THREE.Color('#ffffff') } };
  const { pos, size, alpha, flush, hide } = createSprites(scene, {
    count: MAX,
    uniforms,
    fragmentHead: `uniform vec3 uColor;\n${WATER_GLSL}`,
    // a glassy ball: it mirrors the water above and below, brightest around its rim
    shade: /* glsl */ `
      float r = sqrt(r2);
      vec3 n = vec3(uv.x, -uv.y, sqrt(1.0 - r2));
      float rim = smoothstep(0.55, 0.93, r) * (1.0 - smoothstep(0.93, 1.0, r));
      float glint = 1.0 - smoothstep(0.0, 0.28, length(uv - vec2(-0.34, -0.38)));
      float bounce = (1.0 - smoothstep(0.0, 0.4, length(uv - vec2(0.3, 0.45)))) * 0.35;
      vec3 around = waterColor(normalize(vec3(n.x, n.y * 1.4, -0.4)));
      vec3 col = mix(around * 1.5, uColor, clamp(rim * (0.45 + 0.55 * max(n.y, 0.0)) + glint + bounce, 0.0, 1.0));
      return vec4(col, clamp(rim * 0.85 + glint + bounce + 0.16, 0.0, 1.0));`,
  });

  const bubbles: Bubble[] = Array.from({ length: MAX }, () => ({
    on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, age: 0, life: 0, ph: 0,
  }));
  let cursor = 0;

  function spawn(p: THREE.Vector3, s: number, vx: number, vy: number, vz: number): void {
    for (let k = 0; k < MAX; k++) {
      const i = (cursor + k) % MAX, b = bubbles[i];
      if (b.on) continue;
      b.on = true;
      b.p.copy(p);
      b.v.set(vx, vy, vz);
      b.s = s;
      b.age = 0;
      b.life = rr(5, 9);
      b.ph = rand() * TAU;
      cursor = (i + 1) % MAX;
      return;
    }
  }

  function update(dt: number): void {
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      const b = bubbles[i];
      if (!b.on) { hide(i); continue; }
      b.age += dt;
      b.v.y = Math.min(b.v.y + 1.1 * dt, 0.75 + b.s * 3);
      b.v.x *= Math.exp(-1.5 * dt);
      b.v.z *= Math.exp(-1.5 * dt);
      b.p.x += (b.v.x + Math.sin(b.age * 7 + b.ph) * 0.12) * dt;
      b.p.y += b.v.y * dt;
      b.p.z += (b.v.z + Math.cos(b.age * 6 + b.ph) * 0.08) * dt;
      if (b.age > b.life || b.p.y > SURFACE_Y) { b.on = false; hide(i); continue; }
      alive++;
      pos[i * 3] = b.p.x;
      pos[i * 3 + 1] = b.p.y;
      pos[i * 3 + 2] = b.p.z;
      size[i] = b.s * (1 + 0.15 * Math.min(b.age, 3) / 3) * (1 + 0.06 * Math.sin(b.age * 12 + b.ph));
      alpha[i] = smoothstep(0, 0.15, b.age) * (1 - smoothstep(SURFACE_Y - 0.5, SURFACE_Y, b.p.y)) * (1 - smoothstep(b.life - 1, b.life, b.age));
    }
    flush(alive);
  }

  return { uniforms, spawn, update };
}

/** Seeps in the sand that release bursts of bubbles every few seconds. */
export function createVents(bubbles: Bubbles) {
  const vents = [
    { x: -7.5, z: -10, t: 1.0, burst: 0 },
    { x: 6.5, z: -13, t: 3.0, burst: 0 },
  ].map((v) => ({ ...v, y: sandAt(v.x, v.z) + 0.05 }));
  const tmp = new THREE.Vector3();

  function update(dt: number): void {
    for (const v of vents) {
      v.t -= dt;
      if (v.t > 0) continue;
      if (v.burst > 0) {
        bubbles.spawn(tmp.set(v.x + rr(-0.05, 0.05), v.y, v.z + rr(-0.05, 0.05)), rr(0.035, 0.08), 0, 0.2, 0);
        v.burst--;
        v.t = rr(0.06, 0.18);
      } else {
        v.burst = 4 + Math.floor(rand() * 7);
        v.t = rr(2.5, 6);
      }
    }
  }

  return { update };
}
