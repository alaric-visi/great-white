import * as THREE from 'three';
import { underwater } from '../world/water';
import { createBody } from './body';
import { createFins } from './fins';
import { type SharkPose, createRig } from './rig';
import { cOf, flatOf, hOf, skinPoint, zOf } from './shape';
import { createTeeth } from './teeth';

const EYE_S = 0.115;

export type SharkModel = ReturnType<typeof createSharkModel>;

/** Builds the great white's mesh and returns a function that poses it each frame. */
export function createSharkModel(scene: THREE.Scene) {
  const rig = createRig();
  const body = createBody(rig), fins = createFins(rig), teeth = createTeeth(rig, body.upperLip, body.lowerLip);

  // The eyes are black, and roll back to white when it bites.
  const ball = new THREE.SphereGeometry(1, 20, 14);
  const black = underwater(new THREE.MeshStandardMaterial({ color: '#05070a', roughness: 0.06 }), { gloss: 0.7 });
  const white = underwater(new THREE.MeshStandardMaterial({ color: '#d6d9d4', roughness: 0.4 }), { gloss: 0.2 });
  const eyes = [1, -1].map((side) => {
    const mesh = new THREE.Mesh(ball, black);
    mesh.scale.setScalar(0.042);
    return { mesh, rest: skinPoint(EYE_S, 0.16, side, 0.93) };
  });

  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  root.add(body.mesh, teeth.mesh, ...fins.meshes, ...eyes.map((e) => e.mesh));
  for (const mesh of [body.mesh, ...fins.meshes]) mesh.castShadow = mesh.receiveShadow = true;
  scene.add(root);

  /** Local-space points refreshed by pose(): the centre of the bite, the snout tip and near the tail. */
  const bitePt = new THREE.Vector3(), snoutPt = new THREE.Vector3(), tailPt = new THREE.Vector3();
  const chin = (s: number) => new THREE.Vector3(0, cOf(s) - hOf(s) * flatOf(s, -1), zOf(s));
  const upperRest = chin(0.045), lowerRest = chin(0.08), lower = new THREE.Vector3();
  const snoutRest = new THREE.Vector3(0, cOf(0.02), zOf(0.02)), tailRest = new THREE.Vector3(0, cOf(0.95), zOf(0.95));

  function pose(p: SharkPose): void {
    rig.uPose.value.set(p.jaw, p.A, p.phase, p.curv);
    teeth.update();
    fins.update(p);
    for (const { mesh, rest } of eyes) {
      rig.place(mesh.position, rest, EYE_S);
      mesh.material = p.eye > 0.5 ? white : black;
    }
    rig.place(bitePt, upperRest, 0.045, false, 1).add(rig.place(lower, lowerRest, 0.08, true)).multiplyScalar(0.5);
    bitePt.y += 0.06;
    bitePt.z -= 0.1;
    rig.place(snoutPt, snoutRest, 0.02);
    rig.place(tailPt, tailRest, 0.95);
  }

  return { root, pose, bitePt, snoutPt, tailPt };
}
