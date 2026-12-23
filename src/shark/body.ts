import * as THREE from 'three';
import { lerp, smoothstep } from '../util/math';
import { type WaterSurface, shadowMaterial } from '../world/water';
import { POSE_GLSL, type Rig } from './rig';
import { MOUTH_BACK, MOUTH_FRONT, cOf, flatOf, hOf, mouthLine, protW, wOf, zOf } from './shape';
import { hideMaterial } from './skin';

const NS = 120;    // rings along the body, closer together at the head
const NA = 64;     // vertices around each ring, starting under the belly
const LIP = 12;    // columns from the belly up to the lip, on each side
const LINING = 8;  // strips across the inside of the mouth
/** Stands in for yn on the lining of the mouth, so the skin shader can tell it apart. */
const FLESH = -2;

/** A point on the edge of the mouth. */
export interface LipPoint { p: THREE.Vector3; s: number; prot: number }

/**
 * Angle around the ring for column j, measured from straight down. Columns are squeezed so that
 * column LIP always lies on the mouth line, which gives the lips a smooth edge to open along.
 */
function angleAt(s: number, j: number): number {
  const mirrored = j > NA / 2, k = mirrored ? NA - j : j, half = NA / 2;
  const natural = (LIP / half) * Math.PI;
  const lip = lerp(Math.acos(-mouthLine(Math.min(s, MOUTH_BACK))), natural, smoothstep(MOUTH_BACK, 0.45, s));
  const a = k <= LIP ? (k / LIP) * lip : lip + ((k - LIP) / (half - LIP)) * (Math.PI - lip);
  return mirrored ? -a : a;
}

/** How far the throat behind the mouth is drawn along with the lower jaw at column j, so it stretches instead of creasing. */
function throatPull(s: number, j: number): number {
  const k = Math.min(j, NA - j) / LIP;
  return s < MOUTH_BACK || k > 1 ? 0 : (1 - k * k) * (1 - smoothstep(MOUTH_BACK, 0.32, s));
}

/** Collects vertices with their resting position and aBody values: s, yn, share of the jaw's motion, protrusion. */
class Vertices {
  readonly rest: number[] = [];
  readonly body: number[] = [];

  add(p: THREE.Vector3, s: number, yn: number, jaw: number, prot: number): number {
    this.rest.push(p.x, p.y, p.z);
    this.body.push(s, yn, jaw, prot);
    return this.rest.length / 3 - 1;
  }

  skin(s: number, a: number, jaw: number): number {
    const yn = -Math.cos(a);
    return this.add(new THREE.Vector3(wOf(s) * Math.sin(a), cOf(s) + hOf(s) * yn * flatOf(s, yn), zOf(s)), s, yn, jaw, jaw ? 0 : protW(s, yn));
  }

  point(v: number): LipPoint {
    return { p: new THREE.Vector3().fromArray(this.rest, v * 3), s: this.body[v * 4], prot: this.body[v * 4 + 3] };
  }
}

/** The skin, which splits along the mouth, a fleshy lining inside it, and the line of each lip. */
export function createBody(rig: Rig): { mesh: THREE.Mesh; upperLip: LipPoint[]; lowerLip: LipPoint[] } {
  const verts = new Vertices(), idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number): void => { idx.push(a, c, b, b, c, d); };
  const ringS = Array.from({ length: NS + 1 }, (_, i) => Math.pow(i / NS, 1.25));
  const inMouth = (i: number) => ringS[i] > MOUTH_FRONT && ringS[i] < MOUTH_BACK;

  // Lip vertices inside the mouth are doubled: one copy belongs to the head, the other to the jaw.
  const isJaw = (j: number) => j < LIP || j > NA - LIP;
  const isLip = (j: number) => j === LIP || j === NA - LIP;
  const rings = ringS.map((s, i) => {
    const head: number[] = [], jaw: number[] = [];
    for (let j = 0; j < NA; j++) {
      const a = angleAt(s, j);
      head[j] = verts.skin(s, a, inMouth(i) && isJaw(j) ? 1 : throatPull(s, j));
      jaw[j] = inMouth(i) && isLip(j) ? verts.skin(s, a, 1) : head[j];
    }
    return { head, jaw };
  });
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NA; j++) {
      const k = (j + 1) % NA, side = j < LIP || j >= NA - LIP ? 'jaw' : 'head';
      if (side === 'jaw' && !inMouth(i) && inMouth(i + 1)) continue; // the chin parts from the snout here
      quad(rings[i][side][j], rings[i][side][k], rings[i + 1][side][j], rings[i + 1][side][k]);
    }
  }
  const last = rings[NS].head, cap = verts.add(new THREE.Vector3(0, cOf(1), zOf(1) - 0.03), 1, 0, 0, 0);
  for (let j = 0; j < NA; j++) idx.push(cap, last[j], last[(j + 1) % NA]);

  // The lining: a palate arched up between the upper lips, and a floor with a tongue between the lower.
  const mouthRings = ringS.map((_, i) => i).filter(inMouth);
  for (const lower of [false, true]) {
    const rows = mouthRings.map((i) => {
      const lips = rings[i][lower ? 'jaw' : 'head'], from = verts.point(lips[NA - LIP]), to = verts.point(lips[LIP]);
      const depth = hOf(from.s) * smoothstep(MOUTH_FRONT, 0.12, from.s);
      return Array.from({ length: LINING + 1 }, (_, k) => {
        const u = k / LINING, across = 4 * u * (1 - u);
        const p = from.p.clone().lerp(to.p, u);
        const tongue = Math.exp(-Math.pow((u - 0.5) * 5, 2)) * smoothstep(0.08, 0.12, from.s) * 0.22;
        p.y += depth * (lower ? tongue - 0.3 * across : 0.45 * across);
        return verts.add(p, from.s, FLESH, lower ? 1 : 0, from.prot);
      });
    });
    for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k < LINING; k++) quad(rows[r][k], rows[r][k + 1], rows[r + 1][k], rows[r + 1][k + 1]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts.rest, 3));
  geo.setAttribute('aBody', new THREE.Float32BufferAttribute(verts.body, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const vertex: WaterSurface = {
    uniforms: { uPose: rig.uPose },
    vertexHead: 'attribute vec4 aBody;\nuniform vec4 uPose;\nvarying vec4 vBody;\nvarying vec3 vRest;\nvarying vec3 vRestN;',
    deform: `vBody = aBody;\nvRest = position;\nvRestN = normal;\n${POSE_GLSL}`,
  };
  const mesh = new THREE.Mesh(geo, hideMaterial(vertex));
  mesh.customDepthMaterial = shadowMaterial(vertex);
  mesh.frustumCulled = false;

  /** One lip, from the left corner of the mouth round the chin to the right. */
  const lip = (side: 'head' | 'jaw'): LipPoint[] => [
    ...[...mouthRings].reverse().map((i) => verts.point(rings[i][side][NA - LIP])),
    ...mouthRings.map((i) => verts.point(rings[i][side][LIP])),
  ];
  return { mesh, upperLip: lip('head'), lowerLip: lip('jaw') };
}
