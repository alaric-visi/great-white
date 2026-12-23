import * as THREE from 'three';
import { lerp, smoothstep } from '../util/math';
import { createSprites } from './sprites';
import { water } from './water';

interface Particle {
  on: boolean;
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  s0: number;
  s1: number;
  a: number;
  drag: number;
  rise: number;
}

export interface ParticleSpec {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Seconds. */
  life: number;
  /** Size at the start and end of its life, in world units. */
  s0: number;
  s1: number;
  /** Peak alpha. */
  a: number;
  /** How quickly its velocity decays, and how fast it accelerates upward. */
  drag: number;
  rise: number;
}

interface PoolOptions {
  count: number;
  additive?: boolean;
  renderOrder: number;
  /** How ragged the puffs are: 0 is a smooth round glow. */
  wisps?: number;
}

/** A ring buffer of soft particles (blood clouds, surface foam, night sparks). */
export class ParticlePool {
  readonly uniforms = { uColor: { value: new THREE.Color() }, uOpacity: { value: 0.9 } };
  private readonly sprites: ReturnType<typeof createSprites>;
  private readonly particles: Particle[];
  private cursor = 0;

  constructor(scene: THREE.Scene, { count, additive, renderOrder, wisps = 0 }: PoolOptions) {
    this.sprites = createSprites(scene, {
      count, additive, renderOrder,
      uniforms: { ...this.uniforms, uNoise: water.uNoise },
      fragmentHead: 'uniform vec3 uColor;\nuniform float uOpacity;\nuniform sampler2D uNoise;',
      shade: /* glsl */ `
        float puff = exp(-r2 * 2.6) * (1.0 - r2);
        float smoke = texture2D(uNoise, uv * 0.16 + vWorld.xy * 0.13 + vWorld.z * 0.21).r;
        puff *= mix(1.0, smoothstep(0.3, 0.7, smoke) * 1.7, ${wisps.toFixed(2)});
        return vec4(uColor, puff * uOpacity);`,
    });
    this.particles = Array.from({ length: count }, () => ({
      on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, s0: 0, s1: 1, a: 1, drag: 1, rise: 0,
    }));
  }

  spawn({ x, y, z, vx, vy, vz, ...rest }: ParticleSpec): void {
    const q = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.particles.length;
    q.p.set(x, y, z);
    q.v.set(vx, vy, vz);
    Object.assign(q, rest, { on: true, age: 0 });
  }

  update(dt: number): void {
    const { pos, size, alpha, flush, hide } = this.sprites;
    let alive = 0;
    this.particles.forEach((q, i) => {
      if (!q.on) return;
      q.age += dt;
      if (q.age >= q.life) {
        q.on = false;
        hide(i);
        return;
      }
      alive++;
      drift(q, dt);
      const k = q.age / q.life;
      q.p.toArray(pos, i * 3);
      size[i] = lerp(q.s0, q.s1, 1 - (1 - k) * (1 - k));
      alpha[i] = q.a * smoothstep(0, 0.06, k) * Math.pow(1 - k, 1.4);
    });
    flush(alive);
  }
}

/** Slows and lifts a particle, and spreads it along the surface when it gets there. */
function drift({ p, v, drag, rise }: Particle, dt: number): void {
  v.multiplyScalar(Math.exp(-drag * dt));
  v.y += rise * dt;
  p.addScaledVector(v, dt);
  if (p.y > -0.04) {
    p.y = -0.04;
    v.y = Math.min(v.y, 0);
  }
}
