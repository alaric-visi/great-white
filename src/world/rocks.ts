import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, smoothstep } from '../util/math';
import { fbm } from '../util/noise';
import { scenery } from '../util/random';
import { sandAt } from './terrain';
import { underwater } from './water';

export interface Rock {
  /** Centre, in world space. */
  p: THREE.Vector3;
  /** Rough bounding radius, used for avoidance. */
  r: number;
  mesh: THREE.Mesh;
}

// Weathered stone: broad stains, cracks, algae on top, pink crust on the sides, barnacles.
const SURFACE = /* glsl */ `
  vec4 broad = noise3Way(vWorld * 0.09, wN);
  vec4 mid = noise3Way(vWorld * 0.31 + 0.21, wN);
  vec4 fine = noise3Way(vWorld * 1.15, wN);
  float crack = mix(1.0, smoothstep(0.0, 0.035, abs(mid.r - 0.5)), smoothstep(0.42, 0.6, broad.g) * 0.7);
  float layers = 0.5 + 0.5 * sin(vWorld.y * 7.0 + broad.r * 16.0);
  float up = wN.y;
  wN = bump(wN, vWorld, mid.r * 0.34 + fine.r * 0.09 + fine.a * 0.006 + crack * 0.02 + layers * 0.025);
  vec3 col = mix(vec3(0.24, 0.25, 0.26), vec3(0.58, 0.56, 0.52), smoothstep(0.25, 0.75, broad.r * 0.55 + fine.r * 0.45));
  col *= 0.82 + 0.18 * layers;
  col = mix(col, vec3(0.6, 0.33, 0.38), smoothstep(0.56, 0.64, mid.r + 0.1 * (fine.r - 0.5)) * smoothstep(0.85, 0.3, up) * 0.75);
  float algae = smoothstep(0.35, 0.8, up + (mid.r - 0.5) * 1.3);
  col = mix(col, mix(vec3(0.15, 0.19, 0.1), vec3(0.42, 0.42, 0.2), fine.r * 0.7 + mid.g * 0.4), algae * 0.85);
  col = mix(col, vec3(0.86, 0.84, 0.78), smoothstep(0.66, 0.72, fine.r) * smoothstep(0.52, 0.62, broad.r) * 0.45);
  col *= mix(0.55, 1.0, crack) * (0.7 + 0.6 * mid.r);
  diffuseColor.rgb = col * vColor.rgb;`;

function rockGeometry(r: number, seed: number): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, 17);
  ball.deleteAttribute('normal');
  ball.deleteAttribute('uv');
  const geo = mergeVertices(ball); // share vertices so the shading has no seams
  const pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const swell =
      Math.sin(v.x * 2.1 + seed) * Math.cos(v.y * 2.7 - seed * 0.7) * 0.5 +
      Math.sin(v.z * 3.3 + v.x * 1.7 + seed * 1.3) * 0.3;
    const lumps = fbm(v.x * 1.8 + seed * 9, v.y * 1.8, v.z * 1.8, 4) - 0.5;
    const ridges = 1 - Math.abs(fbm(v.x * 2.6, v.y * 2.6 + seed * 7, v.z * 2.6, 3) * 2 - 1);
    v.multiplyScalar(r * (0.9 + 0.17 * swell + 0.5 * lumps + 0.24 * (ridges - 0.7)));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  // darker toward the base, where little light reaches
  const shade = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) shade.fill(0.4 + 0.6 * smoothstep(-0.35, 0.5, pos.getY(i) / r), i * 3, i * 3 + 3);
  return geo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
}

// x, z, radius, scale x, scale y, scale z
const ROCKS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [-11, -9, 2.6, 1.3, 0.8, 1.1], [-6.5, -13, 3.2, 1.4, 0.75, 1], [9.5, -10, 2.8, 1.2, 0.85, 1.1],
  [3, -17, 3.6, 1.5, 0.7, 1.2], [-14, -18, 3.4, 1.3, 0.8, 1], [15, -19, 3.8, 1.2, 0.8, 1.1],
  [-2.5, -9.5, 1.3, 1.3, 0.7, 1], [5.5, -7.5, 1.1, 1.2, 0.8, 1], [-8.5, -4.5, 1.6, 1.3, 0.75, 1.1], [12, -3.5, 1.9, 1.2, 0.8, 1],
];

export function createRocks(scene: THREE.Scene): Rock[] {
  const material = underwater(new THREE.MeshLambertMaterial({ vertexColors: true }), { surface: SURFACE });
  return ROCKS.map(([x, z, r, sx, sy, sz], i) => {
    const mesh = new THREE.Mesh(rockGeometry(r, i * 1.7 + 0.3), material);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.y = scenery.rr(0, TAU);
    mesh.position.set(x, sandAt(x, z) + r * sy * 0.25, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return { p: mesh.position, r: r * Math.max(sx, sy, sz) * 1.05, mesh };
  });
}
