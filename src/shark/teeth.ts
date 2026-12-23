import * as THREE from 'three';
import { clamp, lerp } from '../util/math';
import { underwater } from '../world/water';
import type { LipPoint } from './body';
import type { Rig } from './rig';

interface Tooth {
  root: THREE.Vector3;
  tip: THREE.Vector3;
  /** Direction the flat of the blade faces. */
  out: THREE.Vector3;
  size: number;
  s: number;
  lower: boolean;
  prot: number;
}

/** Spaces teeth evenly along a lip. `row` 1 is the smaller row waiting behind the first. */
function plant(line: LipPoint[], count: number, lower: boolean, row: number): Tooth[] {
  const travelled = [0];
  for (let i = 1; i < line.length; i++) travelled.push(travelled[i - 1] + line[i].p.distanceTo(line[i - 1].p));
  const total = travelled[line.length - 1];
  return Array.from({ length: count }, (_, k) => {
    const at = (k + 0.5) / count, d = total * at;
    let i = 1;
    while (i < line.length - 1 && travelled[i] < d) i++;
    const a = line[i - 1], b = line[i];
    const f = clamp((d - travelled[i - 1]) / Math.max(travelled[i] - travelled[i - 1], 1e-6), 0, 1);
    const p = a.p.clone().lerp(b.p, f), mid = Math.abs(at - 0.5) * 2;
    const size = lerp(1.05, 0.5, mid * mid) * (row ? 0.7 : 1), dir = lower ? 1 : -1;
    const root = new THREE.Vector3(p.x * (0.94 - 0.1 * row), p.y - dir * 0.003, p.z - 0.012 - 0.03 * row);
    const tip = new THREE.Vector3(root.x * 0.95, root.y + dir * 0.066 * size, root.z - 0.008);
    const out = new THREE.Vector3(a.p.z - b.p.z, 0, b.p.x - a.p.x).normalize(); // square to the lip
    return { root, tip, out, size, s: lerp(a.s, b.s, f), lower, prot: lower ? 0 : lerp(a.prot, b.prot, f) };
  });
}

/** A flat triangular blade with slightly hollow sides and rough, serrated edges. */
function toothGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.02, 1, 1, 8, 5, true).translate(0, 0.5, 0), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), hollow = 1 - 0.18 * Math.sin(Math.PI * y), notch = 1 + 0.07 * (Math.round(y * 5) % 2);
    pos.setX(i, pos.getX(i) * hollow * notch);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createTeeth(rig: Rig, upperLip: LipPoint[], lowerLip: LipPoint[]) {
  const teeth = [plant(upperLip, 28, false, 0), plant(lowerLip, 26, true, 0), plant(upperLip, 25, false, 1), plant(lowerLip, 23, true, 1)].flat();
  const material = underwater(new THREE.MeshStandardMaterial({ color: '#f3efe2', roughness: 0.25, side: THREE.DoubleSide }), { gloss: 0.3 });
  const mesh = new THREE.InstancedMesh(toothGeometry(), material, teeth.length);
  mesh.frustumCulled = false;

  const root = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3(), across = new THREE.Vector3(), m = new THREE.Matrix4();
  function update(): void {
    teeth.forEach((q, i) => {
      rig.place(root, q.root, q.s, q.lower, q.prot);
      rig.place(up, q.tip, q.s, q.lower, q.prot).sub(root);
      const len = up.length() || 1e-3, width = (q.lower ? 0.021 : 0.029) * q.size;
      up.divideScalar(len);
      out.copy(q.out).addScaledVector(up, -q.out.dot(up)).normalize();
      across.crossVectors(up, out);
      m.makeBasis(across.multiplyScalar(width), up.multiplyScalar(len), out.multiplyScalar(width * 0.3)).setPosition(root);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, update };
}
