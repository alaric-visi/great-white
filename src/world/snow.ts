import * as THREE from 'three';
import { scenery } from '../util/random';
import { spriteScale } from './sprites';
import { SAND_Y } from './terrain';
import { water } from './water';

const COUNT = 1300;

/** Drifting specks of marine snow (plankton that twinkles at night), moved entirely by the vertex shader. */
export function createSnow(scene: THREE.Scene) {
  const { rand, rr } = scenery;
  const pos = new Float32Array(COUNT * 3), info = new Float32Array(COUNT * 2);
  for (let i = 0; i < COUNT; i++) {
    pos.set([rr(-20, 20), rr(SAND_Y, 0), rr(-26, 9.5)], i * 3);
    info.set([0.02 + 0.06 * Math.pow(rand(), 2.5), rand()], i * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 2));
  const uniforms = {
    uTime: water.uTime,
    uScale: spriteScale,
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0.34 },
    uTwinkle: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec2 aInfo; // size, phase
      uniform float uTime;
      uniform float uScale;
      uniform float uTwinkle;
      varying float vA;
      varying float vSoft;
      void main() {
        float ph = aInfo.y;
        vec3 p = position;
        p.y = ${SAND_Y.toFixed(1)} + mod(p.y - ${SAND_Y.toFixed(1)} - uTime * (0.04 + 0.05 * ph), ${(-SAND_Y).toFixed(1)});
        p.xz += vec2(sin(uTime * 0.25 + ph * 20.0), cos(uTime * 0.21 + ph * 31.0)) * 0.24;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = max(-mv.z, 0.1);
        float blur = 1.0 + 2.2 * (1.0 - smoothstep(1.0, 5.0, d)); // out of focus close to the lens
        gl_PointSize = max(aInfo.x * uScale * blur / d, 1.0);
        float tw = mix(1.0, 0.3 + 0.7 * (0.5 + 0.5 * sin(uTime * (0.7 + ph) + ph * 40.0)), uTwinkle);
        vA = tw * (1.0 - smoothstep(14.0, 32.0, d)) * smoothstep(0.5, 2.0, d) / (blur * blur);
        vSoft = blur;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vA;
      varying float vSoft;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0) discard;
        float speck = exp(-r2 * 3.5), disc = (1.0 - smoothstep(0.6, 1.0, r2)) * 0.8;
        gl_FragColor = vec4(uColor, mix(speck, disc, clamp(vSoft - 1.0, 0.0, 1.0)) * vA * uOpacity);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  scene.add(points);
  return { uniforms };
}
