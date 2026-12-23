import * as THREE from 'three';
import { TAU, smoothstep } from '../util/math';
import { H2Y, H2Z, HY, HZ, SL } from './shape';

// How the shark deforms: jaw drop, snout lift, upper jaw protrusion and the swimming wave.
// The skin is posed by POSE_GLSL on the GPU. Teeth, eyes and fins are placed by the matching
// functions below, so a change to one must be made to the other.
//
// It swims like a lamnid: the front is stiff and nearly all the side-to-side motion is in the
// rear third, growing toward the tail. In a turn the whole body bows along the arc.

/** Everything the model needs to know to pose itself. */
export interface SharkPose {
  jaw: number;
  /** Size, phase and bow of the swimming wave. */
  A: number;
  phase: number;
  curv: number;
  eye: number;
  pecAoA: number;
  pecLift: number;
}

const K_WAVE = TAU * 0.8;
const PIVOT = 0.38;
const JAW_DROP = 0.95, SNOUT_LIFT = 0.2, PROTRUDE = 0.06;

const f = (v: number): string => v.toFixed(5);

/** Poses `p` and `n`. aBody: s, yn, how much it moves with the lower jaw, protrusion. uPose: jaw, A, phase, curv. */
export const POSE_GLSL = /* glsl */ `
  float s = aBody.x, jaw = uPose.x, A = uPose.y;
  float drop = jaw * ${f(JAW_DROP)}, lift = -jaw * ${f(SNOUT_LIFT)} * (1.0 - smoothstep(0.08, 0.26, s));
  vec2 jawHinge = vec2(${f(HY)}, ${f(HZ)}), snoutHinge = vec2(${f(H2Y)}, ${f(H2Z)});
  mat2 dropped = mat2(cos(drop), sin(drop), -sin(drop), cos(drop)), lifted = mat2(cos(lift), sin(lift), -sin(lift), cos(lift));
  p.yz = mix(snoutHinge + lifted * (p.yz - snoutHinge), jawHinge + dropped * (p.yz - jawHinge), aBody.z)
    + vec2(-1.0, 1.0) * ${f(PROTRUDE)} * jaw * aBody.w;
  n.yz = mix(lifted * n.yz, dropped * n.yz, aBody.z);
  float sp = pow(max(s, 0.0), 1.4), env = 0.006 + 0.084 * sp * s, envd = 0.2016 * sp;
  float arg = uPose.z - ${f(K_WAVE)} * s, d = ${f(PIVOT)} - s;
  float shift = A * ${f(SL)} * env * sin(arg) + 0.5 * uPose.w * ${f(SL * SL)} * d * d;
  float slope = A * ${f(SL)} * (envd * sin(arg) - env * ${f(K_WAVE)} * cos(arg)) - uPose.w * ${f(SL * SL)} * d;
  float yaw = atan(-slope / ${f(SL)}), c = cos(yaw), sn = sin(yaw);
  p = vec3(shift + p.x * c, p.y, p.z - p.x * sn);
  n = vec3(n.x * c + n.z * sn, n.y, n.z * c - n.x * sn);`;

export type Rig = ReturnType<typeof createRig>;

export function createRig() {
  /** jaw, A, phase, curv: shared with the skin shader. */
  const uPose = { value: new THREE.Vector4(0, 0.5, 0, 0) };

  /** Sideways offset and yaw of the spine at s. */
  function bend(s: number): { x: number; yaw: number } {
    const { y: A, z: phase, w: curv } = uPose.value;
    const sp = Math.pow(Math.max(s, 0), 1.4), env = 0.006 + 0.084 * sp * s, envd = 0.2016 * sp;
    const arg = phase - K_WAVE * s, sa = Math.sin(arg), ca = Math.cos(arg), d = PIVOT - s;
    const slope = A * SL * (envd * sa - env * K_WAVE * ca) - curv * SL * SL * d;
    return { x: A * SL * env * sa + 0.5 * curv * SL * SL * d * d, yaw: Math.atan(-slope / SL) };
  }

  /** Moves a point of the resting body at `s` to where it is now. */
  function place(out: THREE.Vector3, rest: THREE.Vector3, s: number, isJaw = false, protrusion = 0): THREE.Vector3 {
    const jaw = uPose.value.x;
    const turn = isJaw ? jaw * JAW_DROP : -jaw * SNOUT_LIFT * (1 - smoothstep(0.08, 0.26, s));
    const hy = isJaw ? HY : H2Y, hz = isJaw ? HZ : H2Z;
    const c = Math.cos(turn), sn = Math.sin(turn), dy = rest.y - hy, dz = rest.z - hz, slide = PROTRUDE * jaw * protrusion;
    const y = hy + dy * c - dz * sn - slide, z = hz + dy * sn + dz * c + slide;
    const { x, yaw } = bend(s);
    return out.set(x + rest.x * Math.cos(yaw), y, z - rest.x * Math.sin(yaw));
  }

  return { uPose, bend, place };
}
