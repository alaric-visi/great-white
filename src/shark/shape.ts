import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../util/math';

// The body is a lofted tube: s runs from the snout (0) to the tail stock (1), and yn from
// the belly (-1) to the back (1) around each ring.

/** Body length. */
export const SL = 4.6;

export const zOf = (s: number): number => SL * (0.5 - s);
const frontF = (s: number) => Math.pow(Math.sin((Math.min(s / 0.38, 1) * Math.PI) / 2), 0.72);
const backF = (s: number) => (s < 0.38 ? 1 : 1 - 0.8 * Math.pow((s - 0.38) / 0.62, 1.15));
/** Half-height, half-width and centre height of the ring at s. The keel widens the tail stock before it pinches into the tail. */
export const hOf = (s: number): number => 0.56 * frontF(s) * backF(s);
export const wOf = (s: number): number => 0.47 * frontF(s) * backF(s) * (1 + 0.35 * smoothstep(0.82, 0.93, s)) * (1 - 0.8 * smoothstep(0.92, 1, s));
export const cOf = (s: number): number => 0.12 * (1 - smoothstep(0, 0.35, s)) + 0.05 * smoothstep(0.6, 1, s);
/** Flattens the underside of the snout. */
export const flatOf = (s: number, yn: number): number => (yn < 0 && s < 0.25 ? lerp(0.72, 1, s / 0.25) : 1);

/** The mouth runs from under the chin back to its corners. */
export const MOUTH_FRONT = 0.052, MOUTH_BACK = 0.2;
/** Height of the lip at s: it rises quickly from the chin, then slowly toward the corner. */
export const mouthLine = (s: number): number =>
  (lerp(-0.6, -0.12, smoothstep(0.05, 0.19, s)) + 1) * Math.sqrt(clamp((s - MOUTH_FRONT) / 0.04, 0, 1)) - 1;
/** The same line for the skin shader. */
export const MOUTH_LINE_GLSL = /* glsl */ `
  float mouthLine(float s) {
    return (mix(-0.6, -0.12, smoothstep(0.05, 0.19, s)) + 1.0) * sqrt(clamp((s - ${MOUTH_FRONT}) / 0.04, 0.0, 1.0)) - 1.0;
  }`;
/** How far the upper jaw slides out here when it bites. */
export const protW = (s: number, yn: number): number =>
  (1 - smoothstep(0.16, 0.22, s)) * (1 - smoothstep(mouthLine(s) + 0.05, mouthLine(s) + 0.4, yn));

/** Jaw hinge. */
export const HY = cOf(0.205) - 0.12 * hOf(0.205), HZ = zOf(0.205);
/** The pivot the snout lifts around. */
export const H2Y = cOf(0.3) + 0.35 * hOf(0.3), H2Z = zOf(0.3);

/** A point on the skin at (s, yn) on one side, scaled in from the surface by `inset`. */
export function skinPoint(s: number, yn: number, side: number, inset = 1): THREE.Vector3 {
  const a = Math.asin(clamp(yn, -1, 1));
  return new THREE.Vector3(side * wOf(s) * Math.cos(a) * inset, cOf(s) + hOf(s) * yn * flatOf(s, yn) * inset, zOf(s));
}

export const COLORS = {
  top: new THREE.Color('#434f59'),
  flank: new THREE.Color('#7f8b93'),
  belly: new THREE.Color('#eeeee8'),
  dark: new THREE.Color('#1c2227'),
};
