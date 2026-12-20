import * as THREE from 'three';
import { clamp, smoothstep } from '../util/math';
import { rand, rr } from '../util/random';
import type { SharkPoints, View } from '../view';
import { SAND_Y } from '../world/terrain';

const COUNT = 90;

interface Fish {
  p: THREE.Vector3;
  v: THREE.Vector3;
  alive: boolean;
  /** Seconds until an eaten fish rejoins the school. */
  back: number;
}

function fishGeometry(): THREE.BufferGeometry {
  const body = new THREE.SphereGeometry(1, 10, 7).toNonIndexed();
  body.scale(0.035, 0.055, 0.17);
  const bp = body.attributes.position.array as Float32Array, bn = body.attributes.normal.array as Float32Array;
  const pos = new Float32Array(bp.length + 9), nor = new Float32Array(bp.length + 9);
  pos.set(bp);
  nor.set(bn);
  // a single triangle for the tail fin
  pos.set([0, 0, -0.14, 0, 0.065, -0.26, 0, -0.065, -0.26], bp.length);
  for (let i = 0; i < 3; i++) nor.set([1, 0, 0], bp.length + i * 3);
  const col = new Float32Array(pos.length), c = new THREE.Color();
  const top = new THREE.Color('#2c5a74'), bot = new THREE.Color('#e8f1f4');
  for (let i = 0; i < pos.length / 3; i++) {
    c.copy(bot).lerp(top, smoothstep(-0.01, 0.035, pos[i * 3 + 1]));
    col.set([c.r, c.g, c.b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ph = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) ph[i] = rand();
  g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1));
  return g;
}

export type School = ReturnType<typeof createSchool>;

/** A school of baitfish steered as boids, scattering from the shark. */
export function createSchool(scene: THREE.Scene, view: View, shark: SharkPoints) {
  const geo = fishGeometry();
  const fishTime = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.35, side: THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = fishTime;
    sh.vertexShader =
      'attribute float aPhase;\nuniform float uTime;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      transformed.x += sin(uTime * 16.0 + aPhase * 6.2831 + position.z * 18.0) * smoothstep(0.06, -0.25, position.z) * 0.045;`,
      );
  };
  const mesh = new THREE.InstancedMesh(geo, material, COUNT);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const fishes: Fish[] = [];
  for (let i = 0; i < COUNT; i++) {
    fishes.push({
      p: new THREE.Vector3(rr(-2, 2), rr(-4.2, -2.6), rr(-8, -5)),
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
    fishTime.value = t;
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
        if (d2 < 0.12 && d2 > 1e-6) {
          const k = (0.12 - d2) * 30;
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
