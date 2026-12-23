import * as THREE from 'three';
import { TAU } from './math';

type Painter = (out: THREE.Color, p: THREE.Vector3, n: THREE.Vector3) => void;

/** Gives every vertex a colour chosen from its position and normal. */
export function paint(geo: THREE.BufferGeometry, painter: Painter): THREE.BufferGeometry {
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    painter(c, p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nrm, i));
    c.toArray(col, i * 3);
  }
  return geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Signed volume: negative when the triangles face inward. */
function volume(pos: Float32Array, idx: number[]): number {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3);
    b.fromArray(pos, idx[i + 1] * 3);
    c.fromArray(pos, idx[i + 2] * 3);
    sum += a.dot(b.cross(c));
  }
  return sum;
}

/**
 * Skins a closed tube. `at` places the point a fraction `u` along it at angle `a` around it;
 * the ends close up when `at` shrinks to a point there.
 */
export function loft(rings: number, around: number, at: (out: THREE.Vector3, u: number, a: number) => void): THREE.BufferGeometry {
  const pos = new Float32Array((rings + 1) * around * 3), p = new THREE.Vector3(), idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < around; j++) {
      at(p, i / rings, (j / around) * TAU);
      p.toArray(pos, (i * around + j) * 3);
      if (i === rings) continue;
      const a = i * around + j, b = i * around + ((j + 1) % around);
      idx.push(a, a + around, b, b, a + around, b + around);
    }
  }
  if (volume(pos, idx) < 0) idx.reverse();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A 2D outline curve: x runs along the chord, y along the span. */
export type Edge = (u: number) => THREE.Vector2;

export interface FinSpec {
  lead: Edge;
  trail: Edge;
  /** Half-thickness at fraction u along the span. */
  thickness: (u: number) => number;
  /** How far the root carries on into the body. */
  sink?: number;
  rings?: number;
  around?: number;
}

/** A fin with an aerofoil section, lofted between its leading and trailing edges (chord x, span y, thickness z). */
export function finGeometry({ lead, trail, thickness, sink = 0, rings = 22, around = 14 }: FinSpec): THREE.BufferGeometry {
  return loft(rings, around, (out, k, a) => {
    const u = sink ? k * 1.12 - 0.12 : k, v = Math.max(u, 0);
    const L = lead(v), T = trail(v), c = (1 - Math.cos(a)) / 2;
    const profile = 2.2 * Math.sin(a / 2) * (1 - c) * (0.55 + 0.45 * (1 - c)); // round nose, sharp trailing edge
    out.set(
      L.x + (T.x - L.x) * c,
      L.y + (T.y - L.y) * c + (Math.min(u, 0) / 0.12) * sink,
      Math.sign(Math.sin(a)) * thickness(v) * profile,
    );
  });
}

/** Copies a mesh many times with extra per-copy attributes, for materials that place each copy in the shader. */
export function instanced(base: THREE.BufferGeometry, count: number, attrs: Record<string, [Float32Array, number]>): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(base.index);
  for (const [name, attr] of Object.entries(base.attributes)) geo.setAttribute(name, attr);
  for (const [name, [data, size]] of Object.entries(attrs)) geo.setAttribute(name, new THREE.InstancedBufferAttribute(data, size));
  geo.instanceCount = count;
  return geo;
}
