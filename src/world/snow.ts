import * as THREE from 'three';
import { MOTION } from '../util/motion';
import { rand, rr } from '../util/random';
import { SAND_Y } from './terrain';

const COUNT = 520;

/** Drifting specks of marine snow (plankton that twinkles at night). */
export function createSnow(scene: THREE.Scene) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(COUNT * 3), size = new Float32Array(COUNT), phase = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    pos[i * 3] = rr(-18, 18);
    pos[i * 3 + 1] = rr(SAND_Y, 0);
    pos[i * 3 + 2] = rr(-24, 9);
    size[i] = rr(0.025, 0.07);
    phase[i] = rand();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPh', new THREE.BufferAttribute(phase, 1));
  const uniforms = {
    uTime: { value: 0 },
    uScale: { value: 300 },
    uColor: { value: new THREE.Color('#ffffff') },
    uOpacity: { value: 0.34 },
    uTwinkle: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aPh;
      uniform float uTime;
      uniform float uScale;
      uniform float uTwinkle;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = max(-mv.z, 0.1);
        gl_PointSize = max(aSize * uScale / d, 1.0);
        float tw = mix(1.0, 0.3 + 0.7 * (0.5 + 0.5 * sin(uTime * (0.7 + aPh) + aPh * 40.0)), uTwinkle);
        vA = tw * (1.0 - smoothstep(14.0, 30.0, d)) * smoothstep(0.5, 2.0, d);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0) discard;
        gl_FragColor = vec4(uColor, exp(-r2 * 3.5) * vA * uOpacity);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  scene.add(points);

  function update(dt: number, t: number): void {
    for (let i = 0; i < COUNT; i++) {
      const ph = phase[i];
      let y = pos[i * 3 + 1] - (0.04 + 0.05 * ph) * dt * MOTION;
      pos[i * 3] += Math.sin(t * 0.25 + ph * 20) * 0.06 * dt * MOTION;
      if (y < SAND_Y) y -= SAND_Y;
      pos[i * 3 + 1] = y;
    }
    geo.attributes.position.needsUpdate = true;
    uniforms.uTime.value = t;
  }

  return { uniforms, update };
}
