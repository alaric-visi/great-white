import * as THREE from 'three';
import { finGeometry, loft } from '../util/geometry';
import { TAU, dampAngle } from '../util/math';
import { rand, rr } from '../util/random';
import type { View } from '../view';
import type { Bubbles } from '../world/bubbles';
import type { Surface } from '../world/surface';
import { type WaterSurface, underwater } from '../world/water';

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

// Rings from the tail to the nose: z, half-width, half-height, centre height.
const RINGS: ReadonlyArray<readonly [number, number, number, number]> = [
  [-0.82, 0, 0, 0], [-0.8, 0.035, 0.03, 0], [-0.62, 0.095, 0.08, 0], [-0.36, 0.165, 0.145, 0], [-0.05, 0.22, 0.195, -0.005], [0.25, 0.22, 0.19, -0.01],
  [0.46, 0.175, 0.16, 0.005], [0.62, 0.13, 0.13, 0.03], [0.74, 0.13, 0.128, 0.05], [0.85, 0.125, 0.118, 0.055], [0.94, 0.09, 0.08, 0.035],
  [1.0, 0.07, 0.058, 0.02], [1.05, 0.045, 0.036, 0.012], [1.07, 0, 0, 0.01],
];
const spline = (points: THREE.Vector3[]) => new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);

function sealBodyGeometry(): THREE.BufferGeometry {
  const spine = spline(RINGS.map(([z, , , y]) => new THREE.Vector3(0, y, z)));
  const girth = spline(RINGS.map(([, w, h]) => new THREE.Vector3(w, h, 0)));
  const at = new THREE.Vector3(), size = new THREE.Vector3();
  return loft(52, 22, (out, u, a) => {
    spine.getPoint(u, at);
    girth.getPoint(u, size);
    out.set(Math.max(size.x, 0) * Math.cos(a), at.y + Math.max(size.y, 0) * Math.sin(a), at.z);
  });
}

/** A paddle-shaped flipper pointing out along x. */
function flipperGeometry(length: number, width: number, sweep: number): THREE.BufferGeometry {
  const line = (x: number, tipX: number) => {
    const c = new THREE.CubicBezierCurve(new THREE.Vector2(x, 0), new THREE.Vector2(x * 1.3, length * 0.4), new THREE.Vector2(x + sweep * 0.6, length * 0.85), new THREE.Vector2(tipX, length));
    return (u: number) => c.getPoint(u);
  };
  return finGeometry({
    lead: line(width / 2, sweep + width * 0.12), trail: line(-width / 2, sweep - width * 0.12),
    thickness: (u) => 0.026 * (1 - 0.7 * u), rings: 12, around: 10,
  }).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
}

// Dark back, pale belly and a harbour seal's rings and spots.
const FUR: WaterSurface = {
  vertexHead: 'varying vec3 vFur;\nvarying vec3 vFurN;',
  deform: 'vFur = position;\nvFurN = normal;',
  fragmentHead: 'varying vec3 vFur;\nvarying vec3 vFurN;',
  surface: /* glsl */ `
    vec3 fn = normalize(vFurN);
    float broad = noise3Way(vFur * 0.45, fn).r, spot = noise3Way(vFur * 4.2, fn).r * 0.6 + noise3Way(vFur.zxy * 2.7 + 0.4, fn.zxy).r * 0.4; // two sizes, so no repeat shows
    float hair = texture2D(uNoise, vec2(vFur.z * 1.5, vFur.y * 7.0)).a;
    vec3 col = mix(vec3(0.62, 0.56, 0.48), vec3(0.27, 0.25, 0.23), smoothstep(-0.1, 0.12, vFur.y + (broad - 0.5) * 0.12));
    col = mix(col, vec3(0.1, 0.09, 0.085), smoothstep(0.54, 0.61, spot) * 0.7);
    col = mix(col, vec3(0.68, 0.64, 0.56), smoothstep(0.035, 0.0, abs(spot - 0.52)) * 0.3);
    col = mix(col, vec3(0.05), smoothstep(1.045, 1.06, vFur.z));
    diffuseColor.rgb *= col * (0.85 + 0.3 * hair);
    wN = bump(wN, vWorld, hair * 0.001);`,
  gloss: 0.22,
};

export type Seals = ReturnType<typeof createSeals>;

/** Seals resting and paddling at the surface. */
export function createSeals(scene: THREE.Scene, view: View, bubbles: Bubbles, surface: Surface) {
  const list: Seal[] = [];
  const bodyGeo = sealBodyGeometry();
  const skin = underwater(new THREE.MeshStandardMaterial({ roughness: 0.5 }), FUR);
  const flipMat = underwater(new THREE.MeshStandardMaterial({ color: '#3a322c', roughness: 0.6 }), { gloss: 0.2 });
  const eyeMat = underwater(new THREE.MeshStandardMaterial({ color: '#050505', roughness: 0.05 }), { gloss: 0.8 });
  const foreGeo = flipperGeometry(0.4, 0.15, -0.12), hindGeo = flipperGeometry(0.36, 0.12, 0);
  const eyeGeo = new THREE.SphereGeometry(0.021, 14, 10);
  const tmp = new THREE.Vector3();

  // Never drawn: these let the renderer compile the seal's shaders at start-up, so the first seal causes no hitch.
  for (const material of [skin, flipMat, eyeMat]) {
    const swatch = new THREE.Mesh(eyeGeo, material);
    swatch.visible = false;
    scene.add(swatch);
  }

  function make(x: number, z: number): Seal {
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.add(new THREE.Mesh(bodyGeo, skin));
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.085, 0.092, 0.905);
      g.add(eye);
    }
    /** Hangs a flipper on a pivot so it can paddle. */
    const flipper = (geo: THREE.BufferGeometry, side: number, x: number, y: number, z: number, turn: number) => {
      const pivot = new THREE.Group(), blade = new THREE.Mesh(geo, flipMat);
      pivot.position.set(side * x, y, z);
      blade.rotation.y = turn;
      pivot.add(blade);
      g.add(pivot);
      return pivot;
    };
    const fore = [-1, 1].map((side) => flipper(foreGeo, side, 0.15, -0.08, 0.36, side < 0 ? Math.PI : 0));
    const hind = [-1, 1].map((side) => flipper(hindGeo, side, 0.03, 0, -0.76, Math.PI / 2 - side * 0.25));
    g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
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
