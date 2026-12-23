import * as THREE from 'three';
import { type Edge, type FinSpec, finGeometry, paint } from '../util/geometry';
import { clamp, lerp, smoothstep } from '../util/math';
import type { Rig, SharkPose } from './rig';
import { COLORS, cOf, hOf, skinPoint, zOf } from './shape';
import { finMaterial } from './skin';

const { top, flank, belly, dark } = COLORS;
type Pt = readonly [number, number];

const v2 = ([x, y]: Pt): THREE.Vector2 => new THREE.Vector2(x, y);
const curve = (a: Pt, b: Pt, c: Pt, d?: Pt): Edge => {
  const path = d ? new THREE.CubicBezierCurve(v2(a), v2(b), v2(c), v2(d)) : new THREE.QuadraticBezierCurve(v2(a), v2(b), v2(c));
  return (u) => path.getPoint(u);
};
/** Joins edges end to end, each taking an equal share of the span. */
const chain = (...edges: Edge[]): Edge => (u) => {
  const i = Math.min(Math.floor(u * edges.length), edges.length - 1);
  return edges[i](u * edges.length - i);
};
/** Thick at the root, where it flares into the body, thinning to the tip. */
const taper = (root: number) => (u: number): number => root * (1 - 0.8 * u) + root * 0.9 * Math.exp(-u * 16);

const DORSAL: FinSpec = {
  lead: curve([0.36, 0], [0.28, 0.26], [0.1, 0.5], [-0.12, 0.6]),
  trail: curve([-0.28, 0], [-0.04, 0.2], [-0.12, 0.6]),
  thickness: taper(0.05), sink: 0.12, rings: 30,
};
const PECTORAL: FinSpec = {
  lead: curve([0.26, 0], [0.22, 0.32], [0.04, 0.74], [-0.27, 0.95]),
  trail: curve([-0.2, 0], [-0.12, 0.3], [-0.13, 0.66], [-0.27, 0.95]),
  thickness: taper(0.045), sink: 0.2, rings: 32,
};
const K = 0.82; // tail size
const TAIL: FinSpec = {
  lead: chain(
    curve([0.63 * K, -0.84 * K], [0.36 * K, -0.55 * K], [0.1 * K, -0.2 * K], [-0.2 * K, -0.1 * K]),
    curve([-0.2 * K, -0.1 * K], [-0.4 * K, 0], [-0.2 * K, 0.12 * K]),
    curve([-0.2 * K, 0.12 * K], [0.15 * K, 0.3 * K], [0.42 * K, 0.74 * K], [0.74 * K, 1.02 * K]),
  ),
  trail: chain(
    curve([0.63 * K, -0.84 * K], [0.45 * K, -0.46 * K], [0.44 * K, -0.1 * K]),
    curve([0.44 * K, -0.1 * K], [0.45 * K, 0.02 * K], [0.45 * K, 0.12 * K]),
    curve([0.45 * K, 0.12 * K], [0.46 * K, 0.5 * K], [0.74 * K, 1.02 * K]),
  ),
  thickness: (u) => 0.012 + 0.045 * Math.pow(1 - Math.abs(2 * u - 1), 1.3),
  rings: 48,
};
const small = (h: number, back: number): FinSpec => ({
  lead: curve([0.08, 0], [0.04, h * 0.7], [-back, h]),
  trail: curve([-0.08, 0], [-0.03, h * 0.3], [-back, h]),
  thickness: taper(0.022), sink: 0.05, rings: 14, around: 10,
});

// f runs from the root to the tip
type Shade = (out: THREE.Color, f: number, n: THREE.Vector3) => THREE.Color;
const grey: Shade = (c, f) => c.copy(flank).lerp(top, smoothstep(0.1, 0.85, f));
const pectoral: Shade = (c, f, n) =>
  n.y < -0.15 ? c.copy(belly).lerp(dark, smoothstep(0.72, 0.92, f)) : c.copy(flank).lerp(top, 0.6 + 0.4 * f);
const low: Shade = (c, f, n) => c.copy(n.y < -0.15 ? belly : flank).lerp(top, f * 0.3);
const caudal: Shade = (c, f) => c.copy(flank).lerp(top, 0.35 + 0.5 * f);

interface FinPlan {
  spec: FinSpec;
  /** Directions the chord and span of the outline point in. */
  chord: THREE.Vector3;
  span: THREE.Vector3;
  shade: Shade;
  /** Where it joins the body. */
  s: number;
  root: THREE.Vector3;
  /** Part of the body whose yaw it follows, when that isn't s. */
  follow?: number;
  /** Which side, for the pectorals that steer. */
  steers?: number;
}

const FORWARD = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
const onMidline = (s: number, yn: number): THREE.Vector3 => new THREE.Vector3(0, cOf(s) + hOf(s) * yn, zOf(s));

const PLANS: FinPlan[] = [
  { spec: DORSAL, chord: FORWARD, span: UP, shade: grey, s: 0.43, root: onMidline(0.43, 0.95) },
  ...[1, -1].flatMap((side): FinPlan[] => [
    {
      spec: PECTORAL, chord: new THREE.Vector3(0, -0.08, 1), span: new THREE.Vector3(side, -0.5, -0.1), shade: pectoral,
      s: 0.3, root: skinPoint(0.3, -0.42, side, 0.9), steers: side,
    },
    { spec: small(0.2, 0.12), chord: FORWARD, span: new THREE.Vector3(side * 0.6, -0.8, 0), shade: low, s: 0.66, root: skinPoint(0.66, -0.7, side, 0.9) },
  ]),
  { spec: small(0.12, 0.06), chord: FORWARD, span: UP, shade: grey, s: 0.86, root: onMidline(0.86, 0.92) },
  { spec: small(0.11, 0.06), chord: FORWARD, span: new THREE.Vector3(0, -1, 0), shade: low, s: 0.88, root: onMidline(0.88, -0.92) },
  { spec: TAIL, chord: new THREE.Vector3(0, 0, -1), span: UP, shade: caudal, s: 1, root: onMidline(1, 0).add(new THREE.Vector3(0, 0, 0.02)), follow: 1.14 },
];

function build({ spec, chord, span, shade }: FinPlan): THREE.BufferGeometry {
  const c = chord.clone().normalize();
  const up = span.clone().addScaledVector(c, -span.dot(c)).normalize();
  const geo = finGeometry(spec).applyMatrix4(new THREE.Matrix4().makeBasis(c, up, new THREE.Vector3().crossVectors(c, up)));
  const reach = spec.lead(1).y;
  return paint(geo, (out, p, n) => {
    const f = clamp(p.dot(up) / reach, 0, 1);
    shade(out, f, n);
    if (spec.sink) out.multiplyScalar(lerp(0.55, 1, smoothstep(0, 0.16, f))); // shaded where it meets the body
  });
}

export function createFins(rig: Rig) {
  const material = finMaterial();
  const fins = PLANS.map((plan) => ({ ...plan, mesh: new THREE.Mesh(build(plan), material) }));

  function update({ phase, pecAoA, pecLift }: SharkPose): void {
    for (const { mesh, root, s, follow = s, steers } of fins) {
      rig.place(mesh.position, root, s);
      const { yaw } = rig.bend(follow);
      if (steers) mesh.rotation.set(-pecAoA, yaw, steers * (pecLift + 0.02 * Math.sin(phase * 0.5 + steers)));
      else mesh.rotation.set(0, yaw, 0);
    }
  }
  return { meshes: fins.map((f) => f.mesh), update };
}
