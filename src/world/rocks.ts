import * as THREE from 'three';
import { TAU, smoothstep } from '../util/math';
import { rr } from '../util/random';
import { sandAt } from './terrain';

export interface Rock {
  /** Centre, in world space. */
  p: THREE.Vector3;
  /** Rough bounding radius, used for avoidance. */
  r: number;
}

/** Average normals of vertices that share a position (hides sphere seams). */
function weldNormals(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const groups = new Map<string, { n: THREE.Vector3; idx: number[] }>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let e = groups.get(k);
    if (!e) {
      e = { n: new THREE.Vector3(), idx: [] };
      groups.set(k, e);
    }
    e.n.x += nrm.getX(i);
    e.n.y += nrm.getY(i);
    e.n.z += nrm.getZ(i);
    e.idx.push(i);
  }
  groups.forEach((e) => {
    e.n.normalize();
    e.idx.forEach((i) => nrm.setXYZ(i, e.n.x, e.n.y, e.n.z));
  });
  nrm.needsUpdate = true;
}

const rockBase = new THREE.Color('#7b8a8e');
const rockDark = new THREE.Color('#4c5a63');
const rockMoss = new THREE.Color('#6f9150');

function rockGeometry(r: number, s: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(r, 36, 26);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n =
      Math.sin(v.x * 2.1 + s) * Math.cos(v.y * 2.7 - s * 0.7) * 0.5 +
      Math.sin(v.z * 3.3 + v.x * 1.7 + s * 1.3) * 0.3 +
      Math.sin((v.x + v.y + v.z) * 6 + s) * 0.06;
    v.multiplyScalar(r * (1 + 0.2 * n));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  weldNormals(geo);
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = nrm.getY(i);
    c.copy(rockBase)
      .lerp(rockDark, smoothstep(0.2, -0.6, ny))
      .lerp(rockMoss, smoothstep(0.45, 0.95, ny) * 0.6);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

// x, z, radius, scale x, scale y, scale z
const ROCKS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [-11, -9, 2.6, 1.3, 0.8, 1.1], [-6.5, -13, 3.2, 1.4, 0.75, 1], [9.5, -10, 2.8, 1.2, 0.85, 1.1],
  [3, -17, 3.6, 1.5, 0.7, 1.2], [-14, -18, 3.4, 1.3, 0.8, 1], [15, -19, 3.8, 1.2, 0.8, 1.1],
  [-2.5, -9.5, 1.3, 1.3, 0.7, 1], [5.5, -7.5, 1.1, 1.2, 0.8, 1], [-8.5, -4.5, 1.6, 1.3, 0.75, 1.1], [12, -3.5, 1.9, 1.2, 0.8, 1],
];

export function createRocks(scene: THREE.Scene): Rock[] {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  material.color.setRGB(0.62, 0.66, 0.68);
  const list: Rock[] = [];
  ROCKS.forEach(([x, z, r, sx, sy, sz], i) => {
    const m = new THREE.Mesh(rockGeometry(r, i * 1.7 + 0.3), material);
    m.scale.set(sx, sy, sz);
    m.rotation.y = rr(0, TAU);
    m.position.set(x, sandAt(x, z) + r * sy * 0.25, z);
    scene.add(m);
    list.push({ p: m.position.clone(), r: r * Math.max(sx, sy, sz) * 1.05 });
  });
  return list;
}
