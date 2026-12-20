import * as THREE from 'three';
import { TAU, smoothstep } from '../util/math';
import { rand, rr } from '../util/random';
import { sandAt } from './terrain';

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

/** All bubbles in one Points cloud, each one drawn procedurally in the shader. */
export function createBubbles(scene: THREE.Scene) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX * 3), size = new Float32Array(MAX), alpha = new Float32Array(MAX);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  const uniforms = { uScale: { value: 300 }, uColor: { value: new THREE.Color('#ffffff') } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uScale;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
        vA = aAlpha;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r = length(uv);
        if (r > 1.0 || vA <= 0.0) discard;
        float rim = smoothstep(0.62, 0.92, r) * (1.0 - smoothstep(0.92, 1.0, r));
        float hl = 1.0 - smoothstep(0.0, 0.3, length(uv - vec2(-0.34, -0.36)));
        float a = clamp(rim * 0.85 + hl * 0.95 + 0.12 * (1.0 - r), 0.0, 1.0);
        gl_FragColor = vec4(uColor, a * vA);
      }`,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  scene.add(points);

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
    const top = SURFACE_Y;
    for (let i = 0; i < MAX; i++) {
      const b = bubbles[i];
      if (!b.on) { alpha[i] = 0; size[i] = 0; continue; }
      b.age += dt;
      b.v.y = Math.min(b.v.y + 1.1 * dt, 0.75 + b.s * 3);
      b.v.x *= Math.exp(-1.5 * dt);
      b.v.z *= Math.exp(-1.5 * dt);
      b.p.x += (b.v.x + Math.sin(b.age * 7 + b.ph) * 0.12) * dt;
      b.p.y += b.v.y * dt;
      b.p.z += (b.v.z + Math.cos(b.age * 6 + b.ph) * 0.08) * dt;
      if (b.age > b.life || b.p.y > top) { b.on = false; alpha[i] = 0; size[i] = 0; continue; }
      pos[i * 3] = b.p.x;
      pos[i * 3 + 1] = b.p.y;
      pos[i * 3 + 2] = b.p.z;
      size[i] = b.s * (1 + 0.15 * Math.min(b.age, 3) / 3) * (1 + 0.06 * Math.sin(b.age * 12 + b.ph));
      alpha[i] = smoothstep(0, 0.15, b.age) * (1 - smoothstep(top - 0.5, top, b.p.y)) * (1 - smoothstep(b.life - 1, b.life, b.age));
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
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
