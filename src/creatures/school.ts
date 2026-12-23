import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft } from '../util/geometry';
import { clamp } from '../util/math';
import { rr, scenery } from '../util/random';
import type { SharkPoints, View } from '../view';
import { SAND_Y } from '../world/terrain';
import { type WaterSurface, shadowMaterial, underwater } from '../world/water';

const COUNT = 190;
/** Fish closer than this push apart. */
const CROWDED2 = 0.12;

interface Fish {
  p: THREE.Vector3;
  v: THREE.Vector3;
  alive: boolean;
  /** Seconds until an eaten fish rejoins the school. */
  back: number;
}

/** Outline of a sardine: half-height, half-width and centre height a fraction u from nose to tail. */
const profile = (u: number): [number, number, number] => {
  const body = Math.pow(Math.sin(Math.PI * Math.pow(u, 0.62)), 0.8) * (1 - 0.25 * u) + 0.12 * u * (1 - Math.pow(u, 8));
  return [0.05 * body, 0.027 * body, -0.004 * Math.sin(Math.PI * u)];
};

function fishGeometry(): THREE.BufferGeometry {
  const body = loft(11, 7, (out, u, a) => {
    const [h, w, cy] = profile(u);
    out.set(w * Math.cos(a), cy + h * Math.sin(a), 0.17 - 0.33 * u);
  });
  // forked tail, dorsal and anal fins, one flat triangle or two each
  const flat = [
    [0, 0, -0.14], [0, 0.07, -0.26], [0, 0.005, -0.205], [0, 0, -0.14], [0, 0.005, -0.205], [0, -0.07, -0.26],
    [0, 0.04, 0.035], [0, 0.078, -0.03], [0, 0.036, -0.045], [0, -0.032, -0.05], [0, -0.055, -0.1], [0, -0.022, -0.1],
  ].flat();
  const fins = new THREE.BufferGeometry();
  fins.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3));
  fins.setAttribute('normal', new THREE.Float32BufferAttribute(flat.map((_, i) => (i % 3 ? 0 : 1)), 3));
  const g = mergeGeometries([body.toNonIndexed(), fins]);
  g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT }, scenery.rand), 1));
  return g;
}

const TAIL_WAG: WaterSurface = {
  vertexHead: 'attribute float aPhase;\nvarying vec3 vFish;',
  deform: /* glsl */ `
    vFish = p;
    float beat = uTime * 16.0 + aPhase * 6.2831 + p.z * 18.0, swing = smoothstep(0.06, -0.25, p.z) * 0.045;
    p.x += sin(beat) * swing;
    n.z -= cos(beat) * swing * 18.0 * n.x;`,
};

// Blue-green back, a line of dark spots and mirrored silver sides.
const SCALES = /* glsl */ `
  float back = smoothstep(0.004, 0.03, vFish.y), scale = texture2D(uNoise, vFish.zy * 9.0).a;
  vec3 col = mix(vec3(0.86, 0.91, 0.93), vec3(0.12, 0.31, 0.4), back) * (0.85 + 0.3 * scale);
  float spots = smoothstep(0.009, 0.005, length(vec2(mod(vFish.z, 0.034) - 0.017, vFish.y - 0.013))) * step(-0.08, vFish.z) * step(vFish.z, 0.09);
  col *= 1.0 - 0.6 * spots;
  float eye = length(vFish.zy - vec2(0.128, 0.006));
  col = mix(col, vec3(0.02), smoothstep(0.0095, 0.0075, eye));
  diffuseColor.rgb = col;
  gloss = 0.75 * (1.0 - 0.75 * back);`;

export type School = ReturnType<typeof createSchool>;

/** A school of baitfish steered as boids, scattering from the shark. */
export function createSchool(scene: THREE.Scene, view: View, shark: SharkPoints) {
  const geo = fishGeometry();
  const material = underwater(new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.15, side: THREE.DoubleSide }), {
    ...TAIL_WAG, fragmentHead: 'varying vec3 vFish;', surface: SCALES,
  });
  const mesh = new THREE.InstancedMesh(geo, material, COUNT);
  mesh.customDepthMaterial = shadowMaterial(TAIL_WAG);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const fishes: Fish[] = [];
  for (let i = 0; i < COUNT; i++) {
    fishes.push({
      p: new THREE.Vector3(rr(-2.6, 2.6), rr(-4.6, -2.4), rr(-8.5, -4.5)),
      v: new THREE.Vector3(rr(-0.5, 0.5), 0, 1).setLength(1.4),
      alive: true,
      back: 0,
    });
  }

  const center = new THREE.Vector3(), avg = new THREE.Vector3(), home = new THREE.Vector3();
  const steer = new THREE.Vector3(), tmp = new THREE.Vector3();
  const segP = new THREE.Vector3(), segD = new THREE.Vector3(), segT = new THREE.Vector3();
  const q = new THREE.Quaternion(), m = new THREE.Matrix4();
  const FZ = new THREE.Vector3(0, 0, 1), ONE = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3(0, 0, 0);

  /** Closest point on the shark's snout-to-tail segment. */
  function closestOnShark(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    segD.subVectors(shark.tailW, shark.snoutW);
    const k = clamp(segT.subVectors(p, shark.snoutW).dot(segD) / (segD.lengthSq() || 1), 0, 1);
    return out.copy(shark.snoutW).addScaledVector(segD, k);
  }

  function update(dt: number, t: number): void {
    home.set(Math.min(view.patrolAmpX, 6) * 0.8 * Math.sin(t * 0.06 + 2), -3.3 + 1.1 * Math.sin(t * 0.1), -6.5 + 2.6 * Math.sin(t * 0.08 + 1));
    center.set(0, 0, 0);
    avg.set(0, 0, 0);
    let n = 0;
    for (const f of fishes) if (f.alive) { center.add(f.p); avg.add(f.v); n++; }
    if (n) { center.divideScalar(n); avg.divideScalar(n); }
    for (let i = 0; i < COUNT; i++) {
      const f = fishes[i];
      if (!f.alive) {
        f.back -= dt;
        if (f.back <= 0) {
          f.alive = true;
          f.p.set(home.x + rr(-1.5, 1.5), home.y + rr(-0.6, 0.6), home.z - rr(5, 8));
          f.v.set(0, 0, 1.4);
        }
        mesh.setMatrixAt(i, m.compose(f.p, q.identity(), ZERO));
        continue;
      }
      steer.subVectors(center, f.p).multiplyScalar(0.5);
      steer.addScaledVector(tmp.subVectors(avg, f.v), 0.9);
      steer.addScaledVector(tmp.subVectors(home, f.p), 0.3);
      for (let j = 0; j < COUNT; j++) {
        const g = fishes[j];
        if (j === i || !g.alive) continue;
        const dx = f.p.x - g.p.x, dy = f.p.y - g.p.y, dz = f.p.z - g.p.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < CROWDED2 && d2 > 1e-6) {
          const k = (CROWDED2 - d2) * 30;
          steer.x += dx * k;
          steer.y += dy * k;
          steer.z += dz * k;
        }
      }
      closestOnShark(f.p, segP);
      const ds = f.p.distanceTo(segP);
      const panic = ds < 4.2;
      if (panic) steer.addScaledVector(tmp.subVectors(f.p, segP).normalize(), (4.2 - ds) * 9);
      if (f.p.y > -0.7) steer.y -= 5;
      if (f.p.y < SAND_Y + 2) steer.y += 5;
      f.v.addScaledVector(steer, dt);
      const sp = f.v.length(), maxS = panic ? 5.5 : 2.2;
      if (sp > maxS) f.v.multiplyScalar(maxS / sp);
      else if (sp < 0.9) f.v.multiplyScalar(0.9 / Math.max(sp, 1e-4));
      f.p.addScaledVector(f.v, dt);
      q.setFromUnitVectors(FZ, tmp.copy(f.v).normalize());
      mesh.setMatrixAt(i, m.compose(f.p, q, ONE));
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Removes fish within `r` of `p` and returns how many were eaten. */
  function eatNear(p: THREE.Vector3, r: number): number {
    let n = 0;
    for (const f of fishes) {
      if (f.alive && f.p.distanceTo(p) < r) {
        f.alive = false;
        f.back = rr(6, 12);
        n++;
      }
    }
    return n;
  }

  return { update, eatNear };
}
