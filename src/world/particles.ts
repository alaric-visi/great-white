import * as THREE from 'three';
import { lerp, smoothstep } from '../util/math';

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

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  varying float vA;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 900.0);
    vA = aAlpha;
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vA;
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0 || vA <= 0.0) discard;
    gl_FragColor = vec4(uColor, exp(-r2 * 2.6) * (1.0 - r2) * vA * uOpacity);
  }`;

/** A ring buffer of soft round particles (blood clouds, surface foam, night sparks). */
export class ParticlePool {
  readonly uniforms: {
    uScale: { value: number };
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
  };
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly particles: Particle[];
  private cursor = 0;

  constructor(scene: THREE.Scene, private readonly n: number, color: string, opacity: number, additive: boolean, renderOrder: number) {
    this.pos = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.uniforms = { uScale: { value: 300 }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const points = new THREE.Points(this.geo, material);
    points.frustumCulled = false;
    points.renderOrder = renderOrder;
    scene.add(points);
    this.particles = Array.from({ length: n }, () => ({
      on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, s0: 0, s1: 1, a: 1, drag: 1, rise: 0,
    }));
  }

  /**
   * @param life seconds
   * @param s0 starting size, @param s1 final size (world units)
   * @param a peak alpha
   * @param drag velocity decay rate, @param rise upward acceleration
   */
  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, s0: number, s1: number, a: number, drag: number, rise: number,
  ): void {
    const q = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.n;
    q.on = true;
    q.p.set(x, y, z);
    q.v.set(vx, vy, vz);
    q.age = 0;
    q.life = life;
    q.s0 = s0;
    q.s1 = s1;
    q.a = a;
    q.drag = drag;
    q.rise = rise;
  }

  update(dt: number): void {
    const { pos, size, alpha } = this;
    for (let i = 0; i < this.n; i++) {
      const q = this.particles[i];
      if (q.on) {
        q.age += dt;
        if (q.age >= q.life) q.on = false;
        else {
          q.v.multiplyScalar(Math.exp(-q.drag * dt));
          q.v.y += q.rise * dt;
          q.p.addScaledVector(q.v, dt);
          if (q.p.y > -0.04) {
            q.p.y = -0.04;
            if (q.v.y > 0) q.v.y = 0;
          }
        }
      }
      const k = q.age / q.life;
      pos[i * 3] = q.p.x;
      pos[i * 3 + 1] = q.p.y;
      pos[i * 3 + 2] = q.p.z;
      size[i] = q.on ? lerp(q.s0, q.s1, 1 - (1 - k) * (1 - k)) : 0;
      alpha[i] = q.on ? q.a * smoothstep(0, 0.06, k) * Math.pow(1 - k, 1.4) : 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}
