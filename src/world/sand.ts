import * as THREE from 'three';
import { paint } from '../util/geometry';
import { smoothstep } from '../util/math';
import type { Rock } from './rocks';
import { sandAt } from './terrain';
import { underwater } from './water';

const SURFACE = /* glsl */ `
  vec2 q = vWorld.xz;
  float broad = texture2D(uNoise, q * 0.03).r;
  vec4 mid = texture2D(uNoise, q * 0.13 + 0.37);
  float grain = texture2D(uNoise, q * 0.9).a;
  // wave-made ripples that wander, merge and die out in patches
  float phase = (q.y * 0.95 + q.x * 0.3) * 9.0 + broad * 26.0 + mid.r * 7.0;
  float crest = pow(0.5 + 0.5 * sin(phase), 1.6);
  float patchy = smoothstep(0.32, 0.62, texture2D(uNoise, q * 0.045 + 0.7).r);
  float h = crest * 0.07 * patchy + mid.r * 0.12 + grain * 0.012;
  wN = bump(wN, vWorld, h);
  vec3 col = mix(uSandDark, uSand, 0.25 + 0.75 * smoothstep(0.25, 0.75, broad * 0.5 + mid.r * 0.5));
  col *= 0.72 + 0.36 * mix(0.6, crest, patchy);
  col *= 0.9 + 0.2 * grain;
  col = mix(col, uSandDark * 0.45, smoothstep(0.66, 0.8, mid.r) * 0.45);        // drifts of debris
  col = mix(col, vec3(0.93, 0.9, 0.84), smoothstep(0.84, 0.9, grain) * 0.4);     // broken shell
  diffuseColor.rgb *= col * (1.0 - uShadow.z * (1.0 - smoothstep(0.0, uShadow.w, length(q - uShadow.xy))));`;

export type SandUniforms = ReturnType<typeof createSand>['uniforms'];

/** Rippled seabed, darkened where it meets the rocks. */
export function createSand(scene: THREE.Scene, rocks: Rock[]) {
  const uniforms = {
    uSand: { value: new THREE.Color() },
    uSandDark: { value: new THREE.Color() },
    /** Soft shadow under the shark when shadow maps are off. xy: centre, z: strength, w: radius. */
    uShadow: { value: new THREE.Vector4(0, 0, 0, 1) },
  };
  const geometry = new THREE.PlaneGeometry(2, 2, 150, 150);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  const spread = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1.7) * 62; // finer near the middle
  for (let i = 0; i < pos.count; i++) {
    const x = spread(pos.getX(i)), z = spread(pos.getZ(i)) - 14;
    pos.setXYZ(i, x, sandAt(x, z), z);
  }
  geometry.computeVertexNormals();
  paint(geometry, (c, p) => {
    let shade = 1;
    for (const r of rocks) shade *= 0.35 + 0.65 * smoothstep(0.55, 1.25, Math.hypot(p.x - r.p.x, p.z - r.p.z) / r.r);
    c.setScalar(shade);
  });
  const material = underwater(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    uniforms,
    fragmentHead: 'uniform vec3 uSand;\nuniform vec3 uSandDark;\nuniform vec4 uShadow;',
    surface: SURFACE,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { uniforms };
}
