import * as THREE from 'three';
import { TAU } from '../util/math';
import { MOTION } from '../util/motion';
import { rand, rr } from '../util/random';
import { sandAt } from './terrain';

interface Kelp {
  geo: THREE.BufferGeometry;
  x: number;
  z: number;
  y0: number;
  h: number;
  w: number;
  segs: number;
  ph: number;
  tw: number;
}

const GREEN = ['#2e6b45', '#8fd27a'] as const;
const LIME = ['#3c7a35', '#b2db63'] as const;
const KELP = ['#6b4a2b', '#c99d55'] as const;

// x, z, height, width, [base colour, tip colour]
const STALKS: ReadonlyArray<readonly [number, number, number, number, readonly [string, string]]> = [
  [-8.6, 1.5, 9.6, 0.62, KELP], [-12.5, -1, 10.2, 0.7, KELP], [-9.5, -3.5, 9.9, 0.6, LIME], [-13.5, -6, 10.3, 0.66, KELP],
  [-10.5, -9, 10.0, 0.6, GREEN], [-15, -13, 10.4, 0.7, KELP], [-11, -15.5, 10.2, 0.64, KELP],
  [8.8, 1, 9.7, 0.62, KELP], [12.8, -2.5, 10.1, 0.68, LIME], [9.8, -5, 9.9, 0.6, KELP], [14, -8, 10.4, 0.7, KELP],
  [11, -12, 10.2, 0.62, GREEN], [15.5, -15, 10.4, 0.7, KELP], [-4, -21, 10.3, 0.66, KELP], [5, -23, 10.4, 0.68, KELP],
];

/** Kelp ribbons whose vertices are rewritten every frame. */
export function createKelp(scene: THREE.Scene) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 });
  const kelps: Kelp[] = [];

  function addKelp(x: number, z: number, h: number, w: number, c0: string, c1: string): void {
    const segs = 28;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array((segs + 1) * 6);
    const col = new Float32Array((segs + 1) * 6);
    const idx: number[] = [];
    const a = new THREE.Color(c0), b = new THREE.Color(c1), c = new THREE.Color();
    for (let i = 0; i <= segs; i++) {
      c.copy(a).lerp(b, Math.pow(i / segs, 0.8));
      col.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6);
      if (i < segs) {
        const q = i * 2;
        idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    kelps.push({ geo, x, z, y0: sandAt(x, z) - 0.05, h, w, segs, ph: rand() * TAU, tw: rr(0.6, 1.6) });
  }

  for (const [x, z, h, w, [c0, c1]] of STALKS) addKelp(x, z, h, w, c0, c1);

  function update(t: number): void {
    for (const k of kelps) {
      const p = k.geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i <= k.segs; i++) {
        const s = i / k.segs, bend = Math.pow(s, 1.5);
        const sx = (Math.sin(t * 0.9 + k.ph + s * 2.4) * 0.42 + Math.sin(t * 0.37 + k.ph * 2) * 0.28) * bend * MOTION;
        const sz = Math.cos(t * 0.7 + k.ph + s * 2) * 0.25 * bend * MOTION;
        const w = k.w * Math.pow(Math.max(Math.sin(Math.PI * (0.1 + 0.9 * s)), 0), 0.6) * (1 + 0.12 * Math.sin(s * 15 + k.ph));
        const ang = k.ph + s * k.tw + Math.sin(t * 0.5 + k.ph) * 0.3;
        const dx = Math.cos(ang) * w * 0.5, dz = Math.sin(ang) * w * 0.5;
        const cx = k.x + sx, cy = k.y0 + s * k.h, cz = k.z + sz;
        p.setXYZ(i * 2, cx - dx, cy, cz - dz);
        p.setXYZ(i * 2 + 1, cx + dx, cy, cz + dz);
      }
      p.needsUpdate = true;
      k.geo.computeVertexNormals();
    }
  }

  return { update };
}
