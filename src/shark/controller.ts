import * as THREE from 'three';
import type { Seal, Seals } from '../creatures/seals';
import type { School } from '../creatures/school';
import type { Theme } from '../theme';
import { TAU, clamp, damp, lerp, smoothstep, wrapAngle } from '../util/math';
import { rr } from '../util/random';
import type { Feedback, SharkPoints, View } from '../view';
import type { Effects } from '../world/effects';
import type { ParticlePool } from '../world/particles';
import type { Rock } from '../world/rocks';
import type { SandUniforms } from '../world/sand';
import { SAND_Y, sandAt } from '../world/terrain';
import type { SharkModel } from './model';

// How the shark moves: its heading turns with its own angular velocity, so
// turns ease in and out instead of snapping; speed changes through smoothed
// acceleration; and its velocity trails the heading a little, giving a hint
// of sideslip in hard turns. Tail-beat rate and size follow the thrust it
// needs (fast and wide when accelerating, nearly still when gliding), the
// body bows along the arc it is turning on, it banks into turns, and the
// pectoral fins tilt to pitch it up or down and drop when it gets agitated.

export type SharkMode = 'patrol' | 'stalk' | 'strike' | 'breach' | 'thrash' | 'charge' | 'veer' | 'lunge' | 'recover';

export interface SharkState {
  pos: THREE.Vector3;
  head: THREE.Vector3;
  up: THREE.Vector3;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  speed: number;
  acc: number;
  roll: number;
  extraYaw: number;
  spin: number;
  shake: number;
  mode: SharkMode;
  /** Seconds spent in the current mode. */
  t: number;
  /** Seconds before it may start stalking a seal. */
  wait: number;
  phase: number;
  freq: number;
  A: number;
  curv: number;
  glide: number;
  glideIn: number;
  jaw: number;
  jawT: number;
  jawRate: number;
  eye: number;
  eyeT: number;
  armed: boolean;
  pecAoA: number;
  pecLift: number;
  yawW: number;
  pitchW: number;
  wpT: number;
  seal: Seal | null;
  held: Seal | null;
  side: number;
  target: THREE.Vector3;
  wp: THREE.Vector3;
  wpSide: number;
  above: boolean;
  snoutAbove: boolean;
  bleedAcc: number;
  sparkAcc: number;
}

export interface SharkDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  view: View;
  model: SharkModel;
  points: SharkPoints;
  seals: Seals;
  school: School;
  effects: Effects;
  sparks: ParticlePool;
  sand: SandUniforms;
  key: THREE.DirectionalLight;
  theme: Theme;
  rocks: Rock[];
  feedback: Feedback;
  say: (msg: string) => void;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/** How hard the shark swims and turns in a given mode. */
interface Drive {
  /** Speed it is trying to reach. */
  want: number;
  /** Fastest turn, how strongly it corrects its heading, and how quickly the turn builds. */
  maxRate: number;
  gain: number;
  resp: number;
  accel: number;
  decel: number;
  /** How tightly its velocity follows its heading. */
  velK: number;
  pitchMax: number;
  allowSurface: boolean;
  allowNear: boolean;
  /** Pectoral fins drop when it is agitated. */
  agitated: boolean;
}

const CRUISE: Drive = {
  want: 1.6, maxRate: 0.42, gain: 0.9, resp: 2.6, accel: 0.8, decel: 0.9, velK: 4, pitchMax: 0.45,
  allowSurface: false, allowNear: false, agitated: false,
};
const VEER: Drive = { ...CRUISE, want: 4.5, maxRate: 1.9, gain: 3, resp: 7, accel: 3, decel: 7, velK: 6, pitchMax: 0.8, allowNear: true };

const DRIVES = {
  patrol: CRUISE,
  glide: { ...CRUISE, want: 1.15 },
  stalk: { ...CRUISE, want: 2.4, maxRate: 0.6, gain: 1.1, resp: 3.2, accel: 1.2, decel: 1, pitchMax: 0.7 },
  strike: { ...CRUISE, want: 9.5, maxRate: 1.5, gain: 3.2, resp: 7, accel: 7.5, decel: 4, velK: 8, pitchMax: 1.45, allowSurface: true, agitated: true },
  breach: { ...CRUISE, agitated: true },
  thrash: { ...CRUISE, want: 0.8, maxRate: 0.5, gain: 1, resp: 3, accel: 1.5, decel: 5, velK: 3, pitchMax: 0.6, agitated: true },
  charge: { ...CRUISE, want: 2.6, maxRate: 1.4, gain: 2.4, resp: 5.5, accel: 5.5, decel: 3, velK: 6, pitchMax: 0.9, allowNear: true, agitated: true },
  veer: VEER,
  veerHard: { ...VEER, agitated: true },
  lunge: { ...CRUISE, want: 7, maxRate: 1.6, gain: 3, resp: 6.5, accel: 6.5, decel: 4, velK: 7, pitchMax: 1.0, agitated: true },
  recover: { ...CRUISE, want: 2.4, maxRate: 0.6, gain: 1, resp: 3, accel: 1, decel: 2.5, pitchMax: 0.5 },
} satisfies Record<string, Drive>;

export type Shark = ReturnType<typeof createShark>;

export function createShark(deps: SharkDeps) {
  const { scene, camera, view, model, points, seals, school, effects, sparks, sand, key, theme, rocks, feedback: fx, say } = deps;
  const { biteW, snoutW, tailW } = points;

  const S: SharkState = {
    pos: new THREE.Vector3(-5, -5, -3), head: new THREE.Vector3(1, 0, 0.3).normalize(), up: new THREE.Vector3(0, 1, 0),
    vel: new THREE.Vector3(), angVel: new THREE.Vector3(), speed: 1.6, acc: 0,
    roll: 0, extraYaw: 0, spin: 0, shake: 0, mode: 'patrol', t: 0, wait: 0,
    phase: 0, freq: 0.66, A: 0.5, curv: 0, glide: 0, glideIn: rr(7, 12),
    jaw: 0, jawT: 0, jawRate: 6, eye: 0, eyeT: 0, armed: false, pecAoA: 0, pecLift: 0.05, yawW: 0, pitchW: 0, wpT: 0,
    seal: null, held: null, side: 1, target: new THREE.Vector3(), wp: new THREE.Vector3(), wpSide: -1,
    above: false, snoutAbove: false, bleedAcc: 0, sparkAcc: 0,
  };
  S.up.addScaledVector(S.head, -S.head.y).normalize();
  S.vel.copy(S.head).multiplyScalar(S.speed);

  const dDes = new THREE.Vector3(), tq = new THREE.Vector3(), tR = new THREE.Vector3(), tF = new THREE.Vector3();
  const tV = new THREE.Vector3(), probe = new THREE.Vector3(), avoidV = new THREE.Vector3(), camFwd = new THREE.Vector3();
  const qT = new THREE.Quaternion(), qB = new THREE.Quaternion(), qL = new THREE.Quaternion();
  const chargeDrive: Drive = { ...DRIVES.charge }; // its speed depends on how well it is lined up
  const mB = new THREE.Matrix4(), eL = new THREE.Euler(0, 0, 0, 'YZX');

  // ─── Steering helpers ─────────────────────────────────────────────────
  function rotateBy(w: THREE.Vector3, dt: number): void {
    const m = w.length();
    if (m < 1e-7) return;
    qT.setFromAxisAngle(tq.copy(w).divideScalar(m), m * dt);
    S.head.applyQuaternion(qT).normalize();
    S.up.applyQuaternion(qT);
  }

  // Fish turn by yawing flat and pitching only a little, so steering is split
  // into a yaw rate (about world up) and a capped pitch rate. Each rate eases
  // toward what the heading error asks for: a damped spring on the heading.
  function steer(dir: THREE.Vector3, { maxRate, gain, resp, pitchMax }: Drive, dt: number): void {
    let yw = 0, pw = 0;
    const L = dir.length();
    if (L > 1e-6) {
      const hz = Math.hypot(S.head.x, S.head.z), dzl = Math.hypot(dir.x, dir.z);
      if (dzl > 1e-4 && hz > 1e-4) {
        yw = clamp(wrapAngle(Math.atan2(dir.x, dir.z) - Math.atan2(S.head.x, S.head.z)) * gain, -maxRate, maxRate) * smoothstep(0.08, 0.35, hz);
      }
      const pT = clamp(Math.asin(clamp(dir.y / L, -1, 1)), -pitchMax, pitchMax);
      pw = clamp((pT - Math.asin(clamp(S.head.y, -1, 1))) * gain, -maxRate * 0.8, maxRate * 0.8);
    }
    S.yawW = damp(S.yawW, yw, resp, dt);
    S.pitchW = damp(S.pitchW, pw, resp, dt);
    tR.crossVectors(WORLD_UP, S.head);
    if (tR.lengthSq() < 1e-8) tR.crossVectors(S.up, S.head);
    tR.normalize();
    S.angVel.copy(WORLD_UP).multiplyScalar(S.yawW).addScaledVector(tR, -S.pitchW);
    rotateBy(S.angVel, dt);
  }

  // While airborne the nose simply follows the flight path.
  function faceTowards(dir: THREE.Vector3, k: number, dt: number): void {
    tF.copy(S.head).lerp(dir, 1 - Math.exp(-k * dt));
    if (tF.lengthSq() < 1e-8) return;
    tF.normalize();
    qT.setFromUnitVectors(S.head, tF);
    S.head.copy(tF);
    S.up.applyQuaternion(qT);
    S.angVel.multiplyScalar(Math.exp(-4 * dt));
    S.yawW *= Math.exp(-4 * dt);
    S.pitchW *= Math.exp(-4 * dt);
  }

  // Keep the dorsal side up without ever flipping, even when pointing straight up.
  function levelUp(dt: number, k: number): void {
    S.up.addScaledVector(S.head, -S.up.dot(S.head));
    if (S.up.lengthSq() < 1e-6) S.up.set(0, 1, 0).addScaledVector(S.head, -S.head.y);
    if (S.up.lengthSq() < 1e-6) S.up.set(1, 0, 0);
    S.up.normalize();
    tR.copy(WORLD_UP).addScaledVector(S.head, -S.head.y);
    const l = tR.length();
    if (l > 0.08) {
      S.up.lerp(tR.divideScalar(l), (1 - Math.exp(-k * dt)) * smoothstep(0.08, 0.4, l));
      S.up.addScaledVector(S.head, -S.up.dot(S.head)).normalize();
    }
  }

  // Gentle pushes away from rocks, the seabed, the surface and the camera,
  // applied to a point a little ahead so it turns early instead of sliding along walls.
  function avoidance(out: THREE.Vector3, allowSurface: boolean, allowNear: boolean): THREE.Vector3 {
    out.set(0, 0, 0);
    probe.copy(S.pos).addScaledVector(S.head, 2.6);
    for (const r of rocks) {
      for (let k = 0; k < 2; k++) {
        const pt = k ? probe : S.pos, d = pt.distanceTo(r.p), lim = r.r + 1.4;
        if (d < lim) out.addScaledVector(tq.subVectors(pt, r.p).normalize(), ((lim - d) / lim) * 2.2);
      }
    }
    const vis = Math.max(3, (view.camBase.z - probe.z) * view.tanHalf * camera.aspect); // half-width of the view at that depth
    const xl = allowNear ? 12.5 : Math.min(12.5, vis - 1.2);
    if (Math.abs(probe.x) > xl) out.x -= Math.sign(probe.x) * (Math.abs(probe.x) - xl) * 0.6;
    const floor = sandAt(probe.x, probe.z) + 1.9;
    if (probe.y < floor) out.y += (floor - probe.y) * 1.1;
    if (!allowSurface && probe.y > -1.4) out.y -= (probe.y + 1.4) * 1.1;
    if (probe.z < -19) out.z += (-19 - probe.z) * 0.5;
    const nearZ = view.camBase.z - 6.5;
    if (!allowNear && probe.z > nearZ) out.z -= (probe.z - nearZ) * 0.6;
    return out;
  }

  function nextWaypoint(): void {
    S.wpSide = -S.wpSide;
    S.wp.set(S.wpSide * rr(0.3, 0.75) * view.patrolAmpX, rr(-6.2, -3.4), rr(-8, 0.5));
    S.wpT = 0;
  }
  nextWaypoint();

  // ─── Events ───────────────────────────────────────────────────────────
  const freeSeal = (): Seal | null => seals.list.find((s) => !s.held) ?? null;

  function startStalk(s: Seal): void {
    enter('stalk');
    S.seal = s;
    S.glide = 0;
    S.side = S.pos.x < s.pos.x ? -1 : 1;
  }

  function toPatrol(): void {
    enter('patrol');
    S.jawRate = 4;
    S.eyeT = 0;
    S.seal = null;
    S.wait = 1.5;
    S.wpSide = S.pos.x > 0 ? 1 : -1;
    nextWaypoint();
  }

  /** Sends the shark straight at the camera. */
  function charge(): void {
    if (S.mode === 'breach' || S.mode === 'thrash') return;
    enter('charge');
    S.glide = 0;
    say('The shark is charging the camera.');
  }

  /** Makes the shark snap at a point in the water. */
  function lunge(p: THREE.Vector3): void {
    if (S.mode === 'breach' || S.mode === 'thrash' || S.mode === 'strike') return;
    enter('lunge');
    S.glide = 0;
    S.target.set(clamp(p.x, -15, 15), clamp(p.y, SAND_Y + 1.5, -1.2), clamp(p.z, -18, view.camBase.z - 6));
  }

  function grab(s: Seal): void {
    S.held = s;
    s.held = true;
    s.panic = 0;
    scene.remove(s.g);
    model.root.add(s.g);
    enter('breach');
    S.above = false;
    S.snoutAbove = false;
    S.vel.copy(S.head).multiplyScalar(Math.max(S.speed, 8.5));
    S.speed = S.vel.length();
    S.jawT = 0.5;
    S.jawRate = 22;
    fx.slow = 1.5;
    fx.shake = Math.max(fx.shake, 0.18);
    fx.flash = 0.7;
    effects.bleed(biteW, 70, 1.3);
    say('The shark hit the seal from below.');
  }

  function consume(): void {
    const s = S.held;
    if (!s) return;
    s.g.parent?.remove(s.g);
    const i = seals.list.indexOf(s);
    if (i >= 0) seals.list.splice(i, 1);
    S.held = null;
    effects.bleed(biteW, 140, 2.0);
    effects.bubbleBurst(biteW, 30, 0.5, 1.5);
    fx.flash = Math.max(fx.flash, 0.4);
    say('The shark took the seal.');
  }

  // ─── One handler per mode ─────────────────────────────────────────────
  // Each one sets dDes (where to go), may switch mode, and returns how hard to swim this frame.
  const sealGone = (s: Seal | null): s is null => !s || s.held || seals.list.indexOf(s) < 0;

  /** Jaw target, how fast it gets there, and whether the eyes roll back. */
  function snap(jaw: number, rate: number, eye: number): void {
    S.jawT = jaw;
    S.jawRate = rate;
    S.eyeT = eye;
  }

  function enter(mode: SharkMode): void {
    S.mode = mode;
    S.t = 0;
  }

  function patrol(dt: number): Drive {
    S.wpT += dt;
    tq.subVectors(S.wp, S.pos);
    if (tq.length() < 3.2 || (tq.dot(S.head) < 0 && Math.hypot(tq.x, tq.z) < 6) || S.wpT > 16) nextWaypoint();
    dDes.subVectors(S.wp, S.pos);
    const h = Math.hypot(dDes.x, dDes.z);
    dDes.y = clamp(dDes.y, -0.3 * h, 0.3 * h);
    // swim, then coast: great whites glide on a slight descent between bouts of tail beats
    S.glideIn -= dt;
    if (S.glideIn <= 0 && S.glide <= 0) { S.glide = rr(2.5, 4.5); S.glideIn = rr(9, 16); }
    const gliding = S.glide > 0;
    if (gliding) { S.glide -= dt; dDes.y -= 0.12 * h; }
    S.jawT = 0.1 + 0.06 * Math.sin(S.t * 0.5);
    S.wait -= dt;
    const s = freeSeal();
    if (s && S.wait <= 0) startStalk(s);
    return gliding ? DRIVES.glide : DRIVES.patrol;
  }

  function stalk(): Drive {
    const s = S.seal;
    if (sealGone(s)) { toPatrol(); return DRIVES.patrol; }
    S.target.set(clamp(s.pos.x + S.side * 3.4, -12, 12), SAND_Y + 3.4, s.pos.z - 3.2);
    dDes.subVectors(S.target, S.pos);
    S.jawT = 0.05;
    if (S.pos.distanceTo(S.target) < 2.4 || S.t > 7) enter('strike');
    return DRIVES.stalk;
  }

  function strike(): Drive {
    const s = S.seal;
    if (sealGone(s)) { toPatrol(); return DRIVES.patrol; }
    S.target.copy(s.pos);
    S.target.y -= 0.1;
    dDes.subVectors(S.target, snoutW);
    const d = snoutW.distanceTo(S.target);
    snap(d < 3.6 ? 1 : 0.1, 8, d < 4.5 ? 1 : 0);
    if (d < 7) s.panic = 1;
    if (biteW.distanceTo(s.pos) < 1.1 || d < 0.7) grab(s);
    else if (S.t > 5) toPatrol();
    return DRIVES.strike;
  }

  function thrash(): Drive {
    dDes.set(S.head.x, -0.08, S.head.z);
    if (S.t > 1.8 && S.held) consume();
    if (S.t > 2.8) toPatrol();
    return DRIVES.thrash;
  }

  // Aims at a point on the camera's line of sight that slides in as it closes,
  // so it swings onto the lens axis first and the last rush is head-on.
  function chargeCamera(): Drive {
    camera.getWorldDirection(camFwd);
    const d = snoutW.distanceTo(camera.position);
    S.target.copy(camera.position).addScaledVector(camFwd, clamp(d * 0.55, 1.6, 9));
    S.target.y -= 0.35;
    dDes.subVectors(S.target, snoutW);
    const align = S.head.dot(tq.copy(dDes).normalize());
    snap(d < 6.5 && align > 0.8 ? 1 : 0, 7, d < 7.5 ? 1 : 0);
    if (d < 2.4 + 0.1 * S.speed) hitLens();
    else if (S.t > 7) toPatrol();
    chargeDrive.want = lerp(2.6, 7.5, smoothstep(0.55, 0.92, align));
    return chargeDrive;
  }

  function hitLens(): void {
    S.jawT = 0;
    S.jawRate = 30;
    fx.shake = 0.5;
    fx.flash = 0.55;
    effects.bubbleBurst(snoutW, 26, 0.4, 1);
    school.eatNear(biteW, 1.2);
    S.side = S.pos.x >= camera.position.x ? 1 : -1;
    enter('veer');
  }

  function veer(): Drive {
    S.target.set(camera.position.x + S.side * 8, camera.position.y - 2.5, camera.position.z - 7);
    dDes.subVectors(S.target, S.pos);
    const drive = S.t < 0.6 ? DRIVES.veerHard : DRIVES.veer;
    if (S.t > 0.35) S.eyeT = 0;
    if (S.t > 2) toPatrol();
    return drive;
  }

  function lungeAt(): Drive {
    dDes.subVectors(S.target, snoutW);
    const d = snoutW.distanceTo(S.target);
    snap(d < 2.6 ? 1 : 0, 9, d < 3 ? 1 : 0);
    if (d < 0.8 || S.t > 2.6) {
      S.jawT = 0;
      S.jawRate = 26;
      enter('recover');
    }
    return DRIVES.lunge;
  }

  function recover(): Drive {
    dDes.set(S.head.x, 0, S.head.z);
    if (S.t > 1.2) toPatrol();
    return DRIVES.recover;
  }

  const MODES: Record<SharkMode, (dt: number) => Drive> = {
    patrol, stalk, strike, thrash, veer, recover,
    breach: () => DRIVES.breach,
    charge: chargeCamera,
    lunge: lungeAt,
  };

  // ─── Movement ─────────────────────────────────────────────────────────
  /** Ballistic flight once enough of the body is out of the water. */
  function fly(dt: number): void {
    if (S.pos.y > -1.4) S.vel.y -= 9.8 * dt;
    else S.vel.multiplyScalar(Math.exp((S.vel.y < 0 ? -2.4 : -0.5) * dt));
    S.pos.addScaledVector(S.vel, dt);
    S.speed = S.vel.length();
    S.acc = 0;
    if (S.speed > 0.1) faceTowards(tV.copy(S.vel).divideScalar(S.speed), 6, dt);
    levelUp(dt, 1.5);
    if (S.pos.y > -0.5) S.spin = Math.min(S.spin + dt * 2.4, 1.6);
    if (snoutW.y > 0 && !S.snoutAbove) { S.snoutAbove = true; effects.surfaceSplash(snoutW.x, snoutW.z, 1.1); }
    const above = S.pos.y > 0;
    if (S.above && !above && S.vel.y < 0) { effects.surfaceSplash(S.pos.x, S.pos.z, 1.7); fx.shake = Math.max(fx.shake, 0.14); }
    S.above = above;
    const backUnder = S.vel.y < 0 && S.pos.y < -2, neverSurfaced = S.t > 1.2 && S.pos.y < -1.4 && !S.snoutAbove;
    if (backUnder || neverSurfaced || S.t > 6) enter('thrash');
  }

  function swim(drive: Drive, dt: number): void {
    dDes.normalize().add(avoidance(avoidV, drive.allowSurface, drive.allowNear));
    steer(dDes, drive, dt);
    levelUp(dt, 1.2);
    const aT = clamp((drive.want - S.speed) * 1.8, -drive.decel, drive.accel);
    S.acc = damp(S.acc, aT, 5, dt);
    S.speed = Math.max(0.2, S.speed + S.acc * dt);
    const surge = 1 + 0.03 * S.A * Math.sin(2 * S.phase); // each tail stroke gives a small push
    S.vel.lerp(tV.copy(S.head).multiplyScalar(S.speed * surge), 1 - Math.exp(-drive.velK * dt));
    const zLim = view.camBase.z - 3.3; // soft stop in front of the lens instead of a hard wall
    if (S.pos.z > zLim) S.vel.z -= ((S.pos.z - zLim) * 25 + Math.max(S.vel.z, 0) * 5) * dt;
    S.pos.addScaledVector(S.vel, dt);
    // hard limits only as a last resort; the steering above keeps it well inside
    S.pos.x = clamp(S.pos.x, -16, 16);
    S.pos.y = clamp(S.pos.y, sandAt(S.pos.x, S.pos.z) + 1.1, -0.2);
    S.pos.z = clamp(S.pos.z, -22, view.camBase.z - 2.4);
    S.spin = damp(S.spin, 0, 2.5, dt);
  }

  /** Tail-beat rate and size the current thrust calls for. */
  function tailTarget(): { freq: number; amp: number } {
    if (S.mode === 'thrash') return { freq: 2.0, amp: 1.0 };
    if (S.mode === 'breach') return { freq: S.pos.y > 0 ? 1.6 : 2.6, amp: 1.05 };
    const push = Math.max(0, S.acc), coasting = S.glide > 0 || S.acc < -0.3;
    const freq = Math.min(0.2 + 0.3 * S.speed + 0.22 * push, 3.2), amp = clamp(0.4 + 0.05 * S.speed + 0.1 * push, 0.4, 1.05);
    return coasting ? { freq: freq * 0.55, amp: amp * 0.35 } : { freq, amp };
  }

  function beatTail(dt: number): void {
    const { freq, amp } = tailTarget();
    S.freq = damp(S.freq, freq, 2.2, dt);
    S.A = damp(S.A, amp, 2, dt);
    S.phase += TAU * S.freq * dt;
  }

  /** Body curve, banking and pectoral fins, all driven by how it is turning. */
  function flex(right: THREE.Vector3, agitated: boolean, dt: number): void {
    const yawRate = S.angVel.dot(S.up), pitchUp = -S.angVel.dot(right);
    S.curv = damp(S.curv, S.mode === 'breach' ? 0 : clamp((0.75 * yawRate) / Math.max(S.speed, 1.2), -0.17, 0.17), 4, dt);
    S.roll = damp(S.roll, clamp(-Math.atan((S.speed * yawRate) / 7), -0.55, 0.55), 2.5, dt);
    S.pecAoA = damp(S.pecAoA, clamp(pitchUp * 0.9 + S.head.y * 0.25, -0.35, 0.35), 3, dt);
    S.pecLift = damp(S.pecLift, agitated ? -0.32 : S.glide > 0 ? 0.12 : 0.05, 3, dt);
  }

  /** Head-shaking with the seal clamped in its jaws, in time with the body wave. */
  function shakeHead(dt: number): void {
    if (S.mode === 'thrash') {
      S.shake = smoothstep(0, 0.25, S.t) * (1 - smoothstep(2.0, 2.7, S.t));
      S.bleedAcc += dt * 120 * S.shake;
    } else S.shake = damp(S.shake, 0, 5, dt);
    S.extraYaw = 0.45 * S.shake * Math.sin(S.phase + 1.2);
    while (S.bleedAcc >= 1) { S.bleedAcc -= 1; effects.bleed(biteW, 1, 0.95); }
  }

  function workJaw(dt: number): void {
    if (S.jaw > 0.3 && S.mode !== 'thrash' && S.mode !== 'breach') {
      const n = school.eatNear(biteW, 0.7);
      if (n) effects.bleed(biteW, 12 * n, 0.5);
    }
    S.jaw = damp(S.jaw, S.jawT, S.jawRate, dt);
    if (S.jaw > 0.6) S.armed = true;
    if (S.armed && S.jaw < 0.25) { S.armed = false; effects.bubbleBurst(biteW, 10, 0.25, 0.6); }
    S.eye = damp(S.eye, S.eyeT, 10, dt);
  }

  /** Places the model from the heading/up frame, plus small local yaw and roll. */
  function placeModel(right: THREE.Vector3, t: number): void {
    S.up.crossVectors(S.head, right).normalize();
    mB.makeBasis(right, S.up, S.head);
    qB.setFromRotationMatrix(mB);
    const recoil = -0.035 * S.A * Math.sin(S.phase + 0.6); // head yaws slightly against each tail stroke
    const thrashRoll = 0.28 * S.shake * Math.sin(S.phase + 2.4);
    eL.set(0, S.extraYaw + recoil, S.roll + thrashRoll + S.spin * S.side, 'YZX');
    qL.setFromEuler(eL);
    const root = model.root;
    root.quaternion.copy(qB).multiply(qL);
    root.position.copy(S.pos);
    model.pose(S);
    root.updateMatrixWorld(true);
    root.localToWorld(biteW.copy(model.bitePt));
    root.localToWorld(snoutW.copy(model.snoutPt));
    root.localToWorld(tailW.copy(model.tailPt));
    if (S.held) {
      const g = S.held.g;
      g.position.copy(model.bitePt);
      g.rotation.set(0, Math.PI / 2 + Math.sin(t * 13) * 0.15, Math.sin(t * 9) * 0.2);
    }
  }

  /** Bioluminescent wake at night. */
  function shedSparks(dt: number): void {
    if (theme.state.m <= 0.05 || S.speed <= 1.8) return;
    S.sparkAcc += dt * S.speed * 9;
    while (S.sparkAcc >= 1) {
      S.sparkAcc -= 1;
      sparks.spawn({
        x: tailW.x + rr(-0.3, 0.3), y: tailW.y + rr(-0.3, 0.3), z: tailW.z + rr(-0.3, 0.3),
        vx: rr(-0.3, 0.3), vy: rr(-0.2, 0.2), vz: rr(-0.3, 0.3),
        life: rr(1.2, 2.4), s0: rr(0.05, 0.1), s1: rr(0.01, 0.03), a: 1, drag: 1.5, rise: 0,
      });
    }
  }

  // ─── Per-frame update ─────────────────────────────────────────────────
  function update(dt: number, t: number): void {
    S.t += dt;
    dDes.set(0, 0, 0);
    const drive = MODES[S.mode](dt);
    if (S.mode === 'breach') fly(dt);
    else swim(drive, dt);
    beatTail(dt);
    const right = tR.crossVectors(S.up, S.head).normalize();
    flex(right, drive.agitated, dt);
    shakeHead(dt);
    workJaw(dt);
    placeModel(right, t);
    shedSparks(dt);
    sand.uShadow.value.set(S.pos.x, S.pos.z, (key.castShadow ? 0 : 1) * theme.mixN('shadow', theme.state.m) * clamp(1 - (S.pos.y - SAND_Y) / 14, 0, 1), 2.4);
  }

  return { state: S, update, charge, lunge };
}
