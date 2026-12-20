import * as THREE from 'three';
import { TAU, dampAngle, smoothstep } from '../util/math';
import { rand, rr } from '../util/random';
import type { View } from '../view';
import type { Bubbles } from '../world/bubbles';
import type { Surface } from '../world/surface';

export interface Seal {
  g: THREE.Group;
  fore: THREE.Group[];
  hind: THREE.Group[];
  pos: THREE.Vector3;
  heading: number;
  turn: number;
  turnT: number;
  ph: number;
  /** True once the shark has it in its jaws. */
  held: boolean;
  /** Seconds of panicked swimming left. */
  panic: number;
}

function sealBodyGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 24, 14), p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3), c = new THREE.Color();
  const back = new THREE.Color('#3a312b'), belly = new THREE.Color('#7a6a5a');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), taper = z > 0 ? 1 - 0.3 * z * z : 1 + 0.6 * z;
    p.setXYZ(i, x * 0.22 * taper, y * 0.19 * taper, z * 0.78);
    c.copy(belly).lerp(back, smoothstep(-0.3, 0.4, y));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export type Seals = ReturnType<typeof createSeals>;

/** Seals resting and paddling at the surface. */
export function createSeals(scene: THREE.Scene, view: View, bubbles: Bubbles, surface: Surface) {
  const list: Seal[] = [];
  const bodyGeo = sealBodyGeometry();
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#463c35', roughness: 0.6 });
  const flipMat = new THREE.MeshStandardMaterial({ color: '#2f2823', roughness: 0.7 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.1 });
  const sphere = new THREE.SphereGeometry(1, 14, 10);
  const tmp = new THREE.Vector3();

  function make(x: number, z: number): Seal {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.add(new THREE.Mesh(bodyGeo, skin));
    const head = new THREE.Mesh(sphere, headMat);
    head.scale.set(0.15, 0.14, 0.17);
    head.position.set(0, 0.04, 0.8);
    const snout = new THREE.Mesh(sphere, headMat);
    snout.scale.set(0.075, 0.065, 0.1);
    snout.position.set(0, 0, 0.95);
    g.add(head, snout);
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(sphere, eyeMat);
      e.scale.setScalar(0.022);
      e.position.set(sx * 0.085, 0.08, 0.9);
      g.add(e);
    }
    const fore = [-1, 1].map((sx) => {
      const p = new THREE.Group(), m = new THREE.Mesh(sphere, flipMat);
      p.position.set(sx * 0.17, -0.08, 0.36);
      m.scale.set(0.2, 0.022, 0.075);
      m.position.x = sx * 0.17;
      p.add(m);
      g.add(p);
      return p;
    });
    const hind = [-1, 1].map((sx) => {
      const p = new THREE.Group(), m = new THREE.Mesh(sphere, flipMat);
      p.position.set(sx * 0.06, 0, -0.76);
      m.scale.set(0.06, 0.018, 0.2);
      m.position.z = -0.17;
      p.add(m);
      g.add(p);
      return p;
    });
    scene.add(g);
    const heading = rand() * TAU;
    const s: Seal = { g, fore, hind, pos: new THREE.Vector3(x, -0.14, z), heading, turn: 0, turnT: 0, ph: rand() * TAU, held: false, panic: 0 };
    list.push(s);
    surface.addRipple(x, z, 0.35);
    for (let i = 0; i < 14; i++) bubbles.spawn(tmp.set(x + rr(-0.4, 0.4), rr(-0.6, -0.1), z + rr(-0.4, 0.4)), rr(0.03, 0.07), 0, 0.2, 0);
    return s;
  }

  function update(dt: number, t: number): void {
    for (const s of list) {
      const k = s.held ? 3 : s.panic > 0 ? 2.2 : 1, paddle = Math.sin(t * 2.4 * k + s.ph), kick = Math.sin(t * 3 * k + s.ph);
      s.fore[0].rotation.set(0, 0.4 + paddle * 0.4, -0.35 - paddle * 0.35);
      s.fore[1].rotation.set(0, -0.4 - paddle * 0.4, 0.35 + paddle * 0.35);
      s.hind[0].rotation.y = kick * 0.45 + 0.15;
      s.hind[1].rotation.y = kick * 0.45 - 0.15;
      if (s.held) continue;
      s.panic = Math.max(0, s.panic - dt);
      s.turnT -= dt;
      if (s.turnT <= 0) { s.turnT = rr(2, 5); s.turn = rr(-0.5, 0.5); }
      const spd = s.panic > 0 ? 1.5 : 0.32;
      if (Math.abs(s.pos.x) > view.sealZoneX || s.pos.z < -5.5 || s.pos.z > 2) {
        s.heading = dampAngle(s.heading, Math.atan2(-s.pos.x, -1.8 - s.pos.z), 2, dt);
      } else s.heading += s.turn * dt * (s.panic > 0 ? 4 : 1);
      s.pos.x += Math.sin(s.heading) * spd * dt;
      s.pos.z += Math.cos(s.heading) * spd * dt;
      s.pos.y = -0.14 + Math.sin(t * 1.6 + s.ph) * 0.03;
      s.g.position.copy(s.pos);
      s.g.rotation.set(Math.sin(t * 1.1 + s.ph) * 0.05, s.heading, Math.sin(t * 1.3 + s.ph) * 0.08);
    }
  }

  return { list, make, update };
}
