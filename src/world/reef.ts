import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU } from '../util/math';
import { MOTION } from '../util/motion';
import { noise3 } from '../util/noise';
import { scenery } from '../util/random';
import type { Rock } from './rocks';
import { sandAt } from './terrain';
import { type WaterSurface, underwater } from './water';

const { rand, rr } = scenery;
const UP = new THREE.Vector3(0, 1, 0);

const strip = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
  geo.deleteAttribute('uv');
  return geo.index ? geo.toNonIndexed() : geo;
};

function pebble(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1), pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).multiplyScalar(0.7 + 0.6 * noise3(pos.getX(i) * 1.6 + 5, pos.getY(i) * 1.6 + 5, pos.getZ(i) * 1.6 + 5));
    pos.setXYZ(i, v.x, v.y * 0.65, v.z);
  }
  geo.computeVertexNormals();
  return strip(geo);
}

function urchin(): THREE.BufferGeometry {
  const parts = [strip(new THREE.SphereGeometry(0.45, 8, 6))], q = new THREE.Quaternion();
  for (let i = 0; i < 64; i++) {
    const y = 1 - (i / 63) * 1.25, a = i * 2.39996, r = Math.sqrt(Math.max(1 - y * y, 0));
    const dir = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    parts.push(strip(new THREE.ConeGeometry(0.035, 0.7, 3, 1, true).translate(0, 0.7, 0).applyQuaternion(q.setFromUnitVectors(UP, dir))));
  }
  return mergeGeometries(parts);
}

function starfish(): THREE.BufferGeometry {
  const pos: number[] = [], N = 60;
  const rim = (i: number, k: number): number[] => {
    const a = (i / N) * TAU, r = (0.26 + 0.74 * Math.pow(Math.abs(Math.cos(a * 2.5)), 2.2)) * k;
    return [Math.cos(a) * r, k > 0.9 ? 0 : 0.16 * (1 - 0.3 * k), Math.sin(a) * r];
  };
  for (let i = 0; i < N; i++) {
    const inner = rim(i, 0.62), inner2 = rim(i + 1, 0.62), outer = rim(i, 1), outer2 = rim(i + 1, 1);
    pos.push(0, 0.2, 0, ...inner2, ...inner, ...inner, ...inner2, ...outer, ...inner2, ...outer2, ...outer);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/** A flat, branching sea fan. */
function seaFan(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], q = new THREE.Quaternion();
  const grow = (from: THREE.Vector3, angle: number, len: number, depth: number): void => {
    const dir = new THREE.Vector3(Math.sin(angle), Math.cos(angle), rr(-0.12, 0.12)).normalize(), r = 0.007 * (depth + 1);
    parts.push(strip(new THREE.CylinderGeometry(r * 0.75, r, len, 4, 1, true).translate(0, len / 2, 0).applyQuaternion(q.setFromUnitVectors(UP, dir)).translate(from.x, from.y, from.z)));
    if (!depth) return;
    const end = from.clone().addScaledVector(dir, len);
    for (const turn of [-1, 1]) grow(end, angle + turn * rr(0.22, 0.5), len * rr(0.72, 0.92), depth - 1);
  };
  grow(new THREE.Vector3(), 0, 0.26, 5);
  return mergeGeometries(parts);
}

/** A cluster of open-ended sponge tubes. */
function sponge(): THREE.BufferGeometry {
  const profile = [[0.09, 0], [0.12, 0.35], [0.15, 0.8], [0.17, 1], [0.13, 1.01], [0.1, 0.8], [0.02, 0.6]].map(([x, y]) => new THREE.Vector2(x, y));
  return mergeGeometries(Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * TAU, tall = rr(0.5, 1.1);
    return strip(new THREE.LatheGeometry(profile, 9).scale(1, tall, 1).rotateZ(-Math.cos(a) * 0.3).rotateX(Math.sin(a) * 0.3).translate(Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17));
  }));
}

/** A tuft of sea grass. */
function grass(): THREE.BufferGeometry {
  return mergeGeometries(Array.from({ length: 11 }, () => {
    const h = rr(0.5, 1.1), blade = new THREE.PlaneGeometry(0.045, h, 1, 4).translate(0, h / 2, 0), pos = blade.attributes.position;
    const lean = rr(0.1, 0.5);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / h;
      pos.setXYZ(i, pos.getX(i) * (1 - y * 0.85), pos.getY(i), lean * y * y);
    }
    blade.rotateY(rr(0, TAU)).translate(rr(-0.16, 0.16), 0, rr(-0.16, 0.16)).computeVertexNormals();
    return strip(blade);
  }));
}

const GRASS_SWAY: WaterSurface = {
  uniforms: { uSway: { value: MOTION } },
  vertexHead: 'uniform float uSway;',
  deform: /* glsl */ `
    float where = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.4;
    p.x += (sin(uTime * 1.1 + where) * 0.16 + 0.12) * p.y * p.y * uSway;`,
};

// Fine mottling, and darker toward the bottom of each piece.
const MOTTLED = /* glsl */ `
  vec4 grain = noise3Way(vWorld * 0.8, wN);
  diffuseColor.rgb *= 0.5 + grain.r;
  wN = bump(wN, vWorld, grain.r * 0.03);`;

interface Kind {
  geometry: THREE.BufferGeometry;
  count: number;
  colors: string[];
  size: [number, number];
  /** Share of them that sits on rocks rather than sand. */
  onRock: number;
  /** Too small to cast a shadow worth drawing. */
  flat?: boolean;
  surface?: WaterSurface;
}

const KINDS = (): Kind[] => [
  { geometry: pebble(), count: 420, colors: ['#8d8a80', '#6f7274', '#a39a86', '#5b5c5e', '#b3a99a'], size: [0.05, 0.3], onRock: 0, flat: true },
  { geometry: grass(), count: 230, colors: ['#5f8a3c', '#7da048', '#4b7440'], size: [0.7, 1.5], onRock: 0.3, flat: true, surface: GRASS_SWAY },
  { geometry: urchin(), count: 46, colors: ['#5c2d6e', '#3d2350', '#7a3150', '#2c2436'], size: [0.13, 0.27], onRock: 0.75, flat: true },
  { geometry: starfish(), count: 34, colors: ['#d9632a', '#c23b3b', '#e0913a', '#8a4a86'], size: [0.18, 0.36], onRock: 0.6, flat: true },
  { geometry: seaFan(), count: 44, colors: ['#c8483f', '#d9743a', '#a8468a', '#e0b04a'], size: [0.7, 1.35], onRock: 0.85 },
  { geometry: sponge(), count: 30, colors: ['#d9a441', '#c9682f', '#8f5a9c', '#c9b27a'], size: [0.45, 0.95], onRock: 0.7 },
];

/** Small life and rubble scattered over the seabed and rocks: one draw call per kind. */
export function createReef(scene: THREE.Scene, rocks: Rock[]): void {
  const at = new THREE.Vector3(), normal = new THREE.Vector3(), q = new THREE.Quaternion(), spin = new THREE.Quaternion();
  const m = new THREE.Matrix4(), scale = new THREE.Vector3(), color = new THREE.Color();

  /** Picks an upward-facing vertex of a random rock. */
  function onRock(): void {
    const { mesh } = rocks[Math.floor(rand() * rocks.length)], pos = mesh.geometry.attributes.position, nrm = mesh.geometry.attributes.normal;
    mesh.updateMatrixWorld();
    for (let tries = 0; tries < 60; tries++) {
      const i = Math.floor(rand() * pos.count);
      normal.fromBufferAttribute(nrm, i).transformDirection(mesh.matrixWorld);
      if (normal.y > 0.35) { at.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); return; }
    }
  }
  function onSand(): void {
    at.set(rr(-20, 20), 0, rr(-27, -2));
    at.y = sandAt(at.x, at.z);
    normal.copy(UP);
  }

  for (const { geometry, count, colors, size, onRock: share, flat, surface = {} } of KINDS()) {
    const material = underwater(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { surface: MOTTLED, ...surface });
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    for (let i = 0; i < count; i++) {
      if (rand() < share) onRock();
      else onSand();
      normal.lerp(UP, 0.35).normalize();
      q.setFromUnitVectors(UP, normal).multiply(spin.setFromAxisAngle(UP, rr(0, TAU)));
      const s = size[0] + (size[1] - size[0]) * Math.pow(rand(), 1.8);
      mesh.setMatrixAt(i, m.compose(at, q, scale.setScalar(s)));
      mesh.setColorAt(i, color.set(colors[i % colors.length]).multiplyScalar(rr(0.75, 1.1)));
    }
    mesh.castShadow = !flat;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
}
