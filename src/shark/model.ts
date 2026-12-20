import * as THREE from 'three';
import { TAU, clamp, lerp, smoothstep } from '../util/math';
import { rand, rr } from '../util/random';

// ─── Body shape ─────────────────────────────────────────────────────────
// The body is a lofted tube: s runs from the snout (0) to the tail stock (1).
const SL = 4.6;           // body length
const NS = 72;            // rings along the body
const NA = 40;            // vertices around each ring
const NR = NS + 2;        // rings including the snout tip and the tail point
const K_WAVE = TAU * 0.8; // wavenumber of the swimming wave

const zOf = (s: number) => SL * (0.5 - s);
const frontF = (s: number) => Math.pow(Math.sin((Math.min(s / 0.38, 1) * Math.PI) / 2), 0.72);
const backF = (s: number) => (s < 0.38 ? 1 : 1 - 0.8 * Math.pow((s - 0.38) / 0.62, 1.15));
const hOf = (s: number) => 0.56 * frontF(s) * backF(s);
const wOf = (s: number) => 0.47 * frontF(s) * backF(s) * (1 + 0.35 * smoothstep(0.85, 1, s));
const cOf = (s: number) => 0.12 * (1 - smoothstep(0, 0.35, s)) + 0.05 * smoothstep(0.6, 1, s);
const flatOf = (s: number, yn: number) => (yn < 0 && s < 0.25 ? lerp(0.72, 1, s / 0.25) : 1);
const mouthLine = (s: number) => lerp(-0.6, -0.12, smoothstep(0.05, 0.19, s));
const isJawAt = (s: number, yn: number) => s > 0.05 && s < 0.2 && yn < mouthLine(s);
const liftW = (s: number) => 1 - smoothstep(0.08, 0.26, s);
const protW = (s: number, yn: number) =>
  (1 - smoothstep(0.16, 0.22, s)) * (1 - smoothstep(mouthLine(s) + 0.05, mouthLine(s) + 0.4, yn));
const HY = cOf(0.205) - 0.12 * hOf(0.205), HZ = zOf(0.205); // jaw hinge
const H2Y = cOf(0.3) + 0.35 * hOf(0.3), H2Z = zOf(0.3);     // snout lift pivot

function skinPoint(out: THREE.Vector3, s: number, yn: number, side: number, inset = 1): THREE.Vector3 {
  const a = Math.asin(clamp(yn, -1, 1));
  return out.set(side * wOf(s) * Math.cos(a) * inset, cOf(s) + hOf(s) * yn * flatOf(s, yn) * inset, zOf(s));
}

interface Tooth {
  jaw: number;
  s: number;
  pr: number;
  size: number;
  bx: number; by: number; bz: number;
  tx: number; ty: number; tz: number;
  ox: number; oz: number;
}

interface Pore { x: number; y: number; z: number; s: number; pr: number; sz: number; fy: number }
interface Gill { grp: THREE.Group; r: THREE.Vector3; s: number }
interface Fin { grp: THREE.Group; s: number; r: THREE.Vector3; pec?: number; tail?: boolean }
interface Eye { r: THREE.Vector3; black: THREE.Mesh; white: THREE.Mesh }

export type SharkModel = ReturnType<typeof createSharkModel>;

/** Builds the great white's mesh and returns a function that poses it each frame. */
export function createSharkModel(scene: THREE.Scene) {
  const ringS = new Float32Array(NR);
  for (let i = 1; i <= NS; i++) ringS[i] = Math.pow(i / NS, 1.25);
  ringS[NR - 1] = 1;
  const NV = 2 + NS * NA, TAILV = NV - 1;
  const rest = new Float32Array(NV * 3), vRing = new Uint8Array(NV), vJaw = new Uint8Array(NV);
  const vProt = new Float32Array(NV), vYn = new Float32Array(NV);
  const vid = (i: number, j: number) => 1 + (i - 1) * NA + (j % NA);
  rest[1] = cOf(0);
  rest[2] = zOf(0);
  for (let i = 1; i <= NS; i++) {
    const s = ringS[i];
    for (let j = 0; j < NA; j++) {
      const th = (j / NA) * TAU, yn = Math.sin(th), v = vid(i, j);
      rest[v * 3] = wOf(s) * Math.cos(th);
      rest[v * 3 + 1] = cOf(s) + hOf(s) * yn * flatOf(s, yn);
      rest[v * 3 + 2] = zOf(s);
      vRing[v] = i;
      vYn[v] = yn;
      vJaw[v] = isJawAt(s, yn) ? 1 : 0;
      vProt[v] = vJaw[v] ? 0 : protW(s, yn);
    }
  }
  rest[TAILV * 3 + 1] = cOf(1);
  rest[TAILV * 3 + 2] = zOf(1) - 0.03;
  vRing[TAILV] = NR - 1;

  // Triangles that straddle the lip line are left out: that gap is the mouth.
  const idx: number[] = [], upperLip = new Set<number>(), lowerLip = new Set<number>();
  function tri(a: number, b: number, c: number): void {
    const n = vJaw[a] + vJaw[b] + vJaw[c];
    if (n > 0 && n < 3 && Math.max(ringS[vRing[a]], ringS[vRing[b]], ringS[vRing[c]]) < 0.185) {
      for (const q of [a, b, c]) (vJaw[q] ? lowerLip : upperLip).add(q);
      return;
    }
    idx.push(a, b, c);
  }
  for (let j = 0; j < NA; j++) tri(0, vid(1, j), vid(1, j + 1));
  for (let i = 1; i < NS; i++) {
    for (let j = 0; j < NA; j++) {
      const a = vid(i, j), b = vid(i, j + 1), c = vid(i + 1, j), d = vid(i + 1, j + 1);
      tri(a, c, b);
      tri(b, c, d);
    }
  }
  for (let j = 0; j < NA; j++) tri(TAILV, vid(NS, j + 1), vid(NS, j));

  // Countershading with the ragged grey/white boundary great whites have.
  const C_TOP = new THREE.Color('#46535d'), C_FLANK = new THREE.Color('#7c8992'), C_BELLY = new THREE.Color('#eeeee8');
  const C_GUM = new THREE.Color('#c79a98'), C_DARK = new THREE.Color('#1c2227'), C_WHITE = new THREE.Color('#eeeee8');
  const bodyCol = new Float32Array(NV * 3), tc = new THREE.Color();
  for (let v = 0; v < NV; v++) {
    const s = ringS[vRing[v]], yn = vYn[v], xn = rest[v * 3] / Math.max(wOf(s), 1e-3);
    const jag = 0.07 * Math.sin(s * 47 + 1.3) + 0.045 * Math.sin(s * 113 + 0.4) + 0.03 * Math.sin(xn * 9 + s * 20);
    const bnd = -0.06 - 0.24 * smoothstep(0.12, 0.5, s) + 0.12 * smoothstep(0.78, 1, s) + jag;
    tc.copy(C_BELLY).lerp(C_FLANK, smoothstep(bnd - 0.035, bnd + 0.035, yn)).lerp(C_TOP, smoothstep(0.25, 0.95, yn));
    tc.multiplyScalar(0.95 + 0.05 * Math.sin(s * 90 + xn * 7) * Math.sin(yn * 11 + s * 30));
    if (s < 0.2) tc.lerp(C_GUM, 0.55 * Math.exp(-Math.pow((yn - mouthLine(s)) / 0.07, 2)) * (1 - smoothstep(0.17, 0.2, s)));
    bodyCol[v * 3] = tc.r;
    bodyCol[v * 3 + 1] = tc.g;
    bodyCol[v * 3 + 2] = tc.b;
  }
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rest), 3));
  bodyGeo.setAttribute('color', new THREE.BufferAttribute(bodyCol, 3));
  bodyGeo.setIndex(idx);
  bodyGeo.computeVertexNormals();
  // Double-sided so the inside of the head reads as a dark red mouth through the gap.
  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide });
  bodyMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.32, 0.04, 0.06);',
    );
  };
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.frustumCulled = false;
  root.add(bodyMesh);
  scene.add(root);

  // ─── Pose: jaw drop, snout lift, upper jaw protrusion, swimming wave ─
  // Swimming wave for a lamnid shark: the front is stiff and nearly all the
  // side-to-side motion is in the rear third, growing toward the tail. When
  // turning, the whole body bows along the arc it is following.
  const cur = { jaw: 0, A: 0.5, ph: 0, curv: 0 };
  /** Output of bend(): sideways offset x, the cos/sin of the local yaw, and the yaw b. */
  const BO = { x: 0, c: 1, s: 0, b: 0 };
  const SL2 = SL * SL, PIVOT = 0.38;
  function bend(s: number) {
    const sp = Math.pow(Math.max(s, 0), 1.4), env = 0.006 + 0.084 * sp * s, envd = 0.2016 * sp;
    const arg = cur.ph - K_WAVE * s, sa = Math.sin(arg), ca = Math.cos(arg), d = PIVOT - s;
    BO.x = cur.A * SL * env * sa + 0.5 * cur.curv * SL2 * d * d;
    const dxds = cur.A * SL * (envd * sa - env * K_WAVE * ca) - cur.curv * SL2 * d;
    BO.b = Math.atan(-dxds / SL);
    BO.c = Math.cos(BO.b);
    BO.s = Math.sin(BO.b);
    return BO;
  }
  function posePoint(out: THREE.Vector3, x: number, y: number, z: number, s: number, isJaw: number, pr: number): THREE.Vector3 {
    const j = cur.jaw;
    if (isJaw) {
      const phi = j * 0.95, c = Math.cos(phi), sn = Math.sin(phi), dy = y - HY, dz = z - HZ;
      y = HY + dy * c - dz * sn;
      z = HZ + dy * sn + dz * c;
    } else {
      const l = -j * 0.2 * liftW(s);
      if (l !== 0) {
        const c = Math.cos(l), sn = Math.sin(l), dy = y - H2Y, dz = z - H2Z;
        y = H2Y + dy * c - dz * sn;
        z = H2Z + dy * sn + dz * c;
      }
      if (pr > 0) {
        y -= 0.06 * j * pr;
        z += 0.06 * j * pr;
      }
    }
    bend(s);
    return out.set(BO.x + x * BO.c, y, z - x * BO.s);
  }
  const bodyPos = (bodyGeo.attributes.position as THREE.BufferAttribute).array as Float32Array;
  const rX = new Float32Array(NR), rC = new Float32Array(NR), rSn = new Float32Array(NR);
  const rLC = new Float32Array(NR), rLS = new Float32Array(NR);
  function poseBody(): void {
    const j = cur.jaw, phi = j * 0.95, cp = Math.cos(phi), sp = Math.sin(phi), prY = -0.06 * j, prZ = 0.06 * j;
    for (let r = 0; r < NR; r++) {
      bend(ringS[r]);
      rX[r] = BO.x;
      rC[r] = BO.c;
      rSn[r] = BO.s;
      const l = -j * 0.2 * liftW(ringS[r]);
      rLC[r] = Math.cos(l);
      rLS[r] = Math.sin(l);
    }
    for (let v = 0; v < NV; v++) {
      const x = rest[v * 3], r = vRing[v];
      let y = rest[v * 3 + 1], z = rest[v * 3 + 2];
      if (vJaw[v]) {
        const dy = y - HY, dz = z - HZ;
        y = HY + dy * cp - dz * sp;
        z = HZ + dy * sp + dz * cp;
      } else {
        if (rLS[r] !== 0) {
          const dy = y - H2Y, dz = z - H2Z;
          y = H2Y + dy * rLC[r] - dz * rLS[r];
          z = H2Z + dy * rLS[r] + dz * rLC[r];
        }
        const pw = vProt[v];
        if (pw > 0) {
          y += prY * pw;
          z += prZ * pw;
        }
      }
      bodyPos[v * 3] = rX[r] + x * rC[r];
      bodyPos[v * 3 + 1] = y;
      bodyPos[v * 3 + 2] = z - x * rSn[r];
    }
    bodyGeo.attributes.position.needsUpdate = true;
    bodyGeo.computeVertexNormals();
  }

  // ─── Teeth, placed along the lip gaps found while cutting the mouth ───
  function lipTeeth(set: Set<number>, n: number, lower: boolean): Tooth[] {
    const B = 14;
    const bins = Array.from({ length: B }, () => ({ x: 0, y: 0, z: 0, s: 0, pr: 0, n: 0 }));
    for (const v of set) {
      const x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2], a = Math.atan2(x, z - HZ);
      if (Math.abs(a) > 1.3) continue;
      const b = bins[Math.min(B - 1, Math.floor(((a + 1.3) / 2.6) * B))];
      b.x += x; b.y += y; b.z += z; b.s += ringS[vRing[v]]; b.pr += vProt[v]; b.n++;
    }
    const poly = bins.filter((b) => b.n).map((b) => ({ x: b.x / b.n, y: b.y / b.n, z: b.z / b.n, s: b.s / b.n, pr: b.pr / b.n }));
    if (poly.length < 2) return [];
    const cum = [0];
    for (let i = 1; i < poly.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(poly[i].x - poly[i - 1].x, poly[i].y - poly[i - 1].y, poly[i].z - poly[i - 1].z));
    }
    const total = cum[cum.length - 1], out: Tooth[] = [];
    for (let k = 0; k < n; k++) {
      const d = (total * (k + 0.5)) / n;
      let i = 1;
      while (i < poly.length - 1 && cum[i] < d) i++;
      const f = clamp((d - cum[i - 1]) / Math.max(cum[i] - cum[i - 1], 1e-6), 0, 1), A = poly[i - 1], Bp = poly[i];
      const x = lerp(A.x, Bp.x, f), y = lerp(A.y, Bp.y, f), z = lerp(A.z, Bp.z, f);
      const mid = Math.abs((k + 0.5) / n - 0.5) * 2, size = lerp(1.05, 0.55, mid * mid), len = 0.075 * size;
      const bx = x * 0.9, by = y + (lower ? -0.012 : 0.012), bz = z - 0.025;
      out.push({
        jaw: lower ? 1 : 0, s: lerp(A.s, Bp.s, f), pr: lower ? 0 : lerp(A.pr, Bp.pr, f), size,
        bx, by, bz, tx: bx * 0.94, ty: by + (lower ? len : -len), tz: bz - 0.01, ox: x, oz: Math.max(z - HZ, 0.02),
      });
    }
    return out;
  }
  const allTeeth = lipTeeth(upperLip, 24, false).concat(lipTeeth(lowerLip, 22, true));
  const toothGeo = new THREE.ConeGeometry(1, 1, 4, 1);
  toothGeo.translate(0, 0.5, 0);
  const teethMesh = new THREE.InstancedMesh(
    toothGeo,
    new THREE.MeshStandardMaterial({ color: '#f3efe2', roughness: 0.3 }),
    Math.max(1, allTeeth.length),
  );
  teethMesh.frustumCulled = false;
  root.add(teethMesh);

  // ─── Eyes (black, rolling back to white when it bites) ────────────────
  const eyeGeo = new THREE.SphereGeometry(1, 18, 12);
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#030405', roughness: 0.06, metalness: 0.4 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: '#d6d9d4', roughness: 0.4 });
  const eyes: Eye[] = [1, -1].map((side) => {
    const r = skinPoint(new THREE.Vector3(), 0.115, 0.16, side, 0.93);
    const black = new THREE.Mesh(eyeGeo, eyeMat), white = new THREE.Mesh(eyeGeo, eyeWhiteMat);
    black.scale.setScalar(0.042);
    white.scale.setScalar(0.044);
    white.visible = false;
    root.add(black, white);
    return { r, black, white };
  });

  // ─── Sensory pores and nostrils on the snout ──────────────────────────
  const pores: Pore[] = [];
  for (let i = 0; i < 90 && pores.length < 38; i++) {
    const s = rr(0.012, 0.11), th = rr(-1.2, 1.35), yn = Math.sin(th), side = rand() < 0.5 ? -1 : 1;
    if (isJawAt(s, yn) || Math.abs(yn - mouthLine(s)) < 0.12) continue;
    const p = skinPoint(new THREE.Vector3(), s, yn, side, 1);
    pores.push({ x: p.x, y: p.y, z: p.z, s, pr: protW(s, yn), sz: rr(0.006, 0.0105), fy: 1 });
  }
  for (const side of [1, -1]) {
    const p = skinPoint(new THREE.Vector3(), 0.038, -0.42, side, 0.99);
    pores.push({ x: p.x, y: p.y, z: p.z, s: 0.038, pr: protW(0.038, -0.42), sz: 0.024, fy: 0.45 });
  }
  const poreMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 6, 4),
    new THREE.MeshStandardMaterial({ color: '#1e2428', roughness: 0.6 }),
    pores.length,
  );
  poreMesh.frustumCulled = false;
  root.add(poreMesh);

  // ─── Five gill slits a side ───────────────────────────────────────────
  const gillMat = new THREE.MeshStandardMaterial({ color: '#2a3238', roughness: 0.7 });
  const gills: Gill[] = [];
  for (const side of [1, -1]) {
    for (let k = 0; k < 5; k++) {
      const s = 0.205 + k * 0.021, top = 0.4 - Math.abs(k - 2) * 0.04, bot = -0.5 + k * 0.035;
      const r = skinPoint(new THREE.Vector3(), s, 0, side, 1), pts: THREE.Vector3[] = [];
      for (let m = 0; m <= 8; m++) {
        const f = m / 8;
        pts.push(skinPoint(new THREE.Vector3(), s + 0.008 * (1 - Math.pow(f * 2 - 1, 2)), lerp(bot, top, f), side, 1.015).sub(r));
      }
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.009, 4, false), gillMat));
      root.add(grp);
      gills.push({ grp, r, s });
    }
  }

  // ─── Fins (extruded outlines, painted per vertex) ─────────────────────
  type Paint = (cc: THREE.Color, f: number, N: THREE.Vector3) => THREE.Color;
  const finMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
  function makeFin(shape: THREE.Shape, depth: number, chord: THREE.Vector3, span: THREE.Vector3, paint: Paint): THREE.Group {
    const g = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelThickness: depth * 0.5, bevelSize: depth * 0.45, bevelSegments: 2, curveSegments: 16,
    });
    g.translate(0, 0, -depth / 2);
    const c = chord.clone().normalize();
    const sp = span.clone().addScaledVector(c, -span.dot(c)).normalize();
    const n = new THREE.Vector3().crossVectors(c, sp);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(c, sp, n));
    const p = g.attributes.position as THREE.BufferAttribute, nr = g.attributes.normal as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3), cc = new THREE.Color(), P = new THREE.Vector3(), N = new THREE.Vector3();
    let maxS = 1e-3;
    for (let i = 0; i < p.count; i++) maxS = Math.max(maxS, P.fromBufferAttribute(p, i).dot(sp));
    for (let i = 0; i < p.count; i++) {
      P.fromBufferAttribute(p, i);
      N.fromBufferAttribute(nr, i);
      paint(cc, clamp(P.dot(sp) / maxS, 0, 1), N);
      col[i * 3] = cc.r;
      col[i * 3 + 1] = cc.g;
      col[i * 3 + 2] = cc.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(g, finMat));
    root.add(grp);
    return grp;
  }
  const paintGrey: Paint = (cc, f) => cc.copy(C_FLANK).lerp(C_TOP, smoothstep(0.1, 0.85, f));
  const paintPec: Paint = (cc, f, N) =>
    N.y < -0.15 ? cc.copy(C_WHITE).lerp(C_DARK, smoothstep(0.72, 0.92, f)) : cc.copy(C_FLANK).lerp(C_TOP, smoothstep(0.2, 0.9, f));
  const paintLow: Paint = (cc, f, N) => cc.copy(N.y < -0.15 ? C_WHITE : C_FLANK).lerp(C_TOP, f * 0.3);

  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(0.34, -0.12);
  dorsalShape.lineTo(0.34, 0);
  dorsalShape.bezierCurveTo(0.28, 0.26, 0.1, 0.5, -0.12, 0.6);
  dorsalShape.quadraticCurveTo(-0.04, 0.24, -0.28, 0);
  dorsalShape.lineTo(-0.28, -0.12);
  dorsalShape.closePath();

  const pecShape = new THREE.Shape();
  pecShape.moveTo(0.26, -0.05);
  pecShape.lineTo(0.26, 0);
  pecShape.bezierCurveTo(0.22, 0.32, 0.04, 0.74, -0.27, 0.95);
  pecShape.bezierCurveTo(-0.13, 0.66, -0.12, 0.3, -0.2, 0);
  pecShape.lineTo(-0.2, -0.05);
  pecShape.closePath();

  const ck = 0.82;
  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.1 * ck, 0.12 * ck);
  tailShape.bezierCurveTo(0.15 * ck, 0.3 * ck, 0.42 * ck, 0.74 * ck, 0.74 * ck, 1.02 * ck);
  tailShape.quadraticCurveTo(0.42 * ck, 0.45 * ck, 0.47 * ck, 0.02 * ck);
  tailShape.quadraticCurveTo(0.42 * ck, -0.4 * ck, 0.63 * ck, -0.84 * ck);
  tailShape.bezierCurveTo(0.36 * ck, -0.55 * ck, 0.1 * ck, -0.2 * ck, -0.1 * ck, -0.1 * ck);
  tailShape.closePath();

  const smallFin = (h: number, back: number): THREE.Shape => {
    const s = new THREE.Shape();
    s.moveTo(0.07, -0.04);
    s.lineTo(0.07, 0);
    s.quadraticCurveTo(0.04, h * 0.7, -back, h);
    s.quadraticCurveTo(-0.03, h * 0.3, -0.08, 0);
    s.lineTo(-0.08, -0.04);
    s.closePath();
    return s;
  };

  const Z1 = new THREE.Vector3(0, 0, 1), Y1 = new THREE.Vector3(0, 1, 0);
  const fins: Fin[] = [];
  fins.push({ grp: makeFin(dorsalShape, 0.05, Z1, Y1, paintGrey), s: 0.43, r: new THREE.Vector3(0, cOf(0.43) + hOf(0.43) * 0.95, zOf(0.43)) });
  for (const side of [1, -1]) {
    fins.push({
      grp: makeFin(pecShape, 0.045, new THREE.Vector3(0, -0.08, 1), new THREE.Vector3(side, -0.5, -0.1), paintPec),
      s: 0.3, r: skinPoint(new THREE.Vector3(), 0.3, -0.42, side, 0.9), pec: side,
    });
    fins.push({
      grp: makeFin(smallFin(0.2, 0.12), 0.035, Z1, new THREE.Vector3(side * 0.6, -0.8, 0), paintLow),
      s: 0.66, r: skinPoint(new THREE.Vector3(), 0.66, -0.7, side, 0.9),
    });
  }
  fins.push({ grp: makeFin(smallFin(0.12, 0.06), 0.03, Z1, Y1, paintGrey), s: 0.86, r: new THREE.Vector3(0, cOf(0.86) + hOf(0.86) * 0.92, zOf(0.86)) });
  fins.push({
    grp: makeFin(smallFin(0.11, 0.06), 0.03, Z1, new THREE.Vector3(0, -1, 0), paintLow),
    s: 0.88, r: new THREE.Vector3(0, cOf(0.88) - hOf(0.88) * 0.92, zOf(0.88)),
  });
  fins.push({
    grp: makeFin(tailShape, 0.05, new THREE.Vector3(0, 0, -1), Y1, (cc, f) => cc.copy(C_FLANK).lerp(C_TOP, 0.35 + 0.5 * f)),
    s: 1, r: new THREE.Vector3(0, cOf(1), zOf(1) + 0.02), tail: true,
  });

  // ─── Pose everything for this frame ───────────────────────────────────
  const tb = new THREE.Vector3(), tt = new THREE.Vector3(), tu = new THREE.Vector3(), to = new THREE.Vector3(), tg = new THREE.Vector3();
  const tmat = new THREE.Matrix4(), tqI = new THREE.Quaternion(), tsc = new THREE.Vector3();
  /** Local-space points refreshed by pose(): the centre of the bite, the snout tip and near the tail. */
  const bitePt = new THREE.Vector3(), snoutPt = new THREE.Vector3(), tailPt = new THREE.Vector3();
  const lipA = new THREE.Vector3(), lipB = new THREE.Vector3();
  const upRest = new THREE.Vector3(0, cOf(0.045) - hOf(0.045) * flatOf(0.045, -1), zOf(0.045));
  const loRest = new THREE.Vector3(0, cOf(0.08) - hOf(0.08) * flatOf(0.08, -1), zOf(0.08));

  function pose(jaw: number, A: number, ph: number, curv: number, eyeRoll: number, pecAoA: number, pecLift: number): void {
    cur.jaw = jaw;
    cur.A = A;
    cur.ph = ph;
    cur.curv = curv;
    poseBody();
    for (let i = 0; i < allTeeth.length; i++) {
      const q = allTeeth[i];
      posePoint(tb, q.bx, q.by, q.bz, q.s, q.jaw, q.pr);
      posePoint(tt, q.tx, q.ty, q.tz, q.s, q.jaw, q.pr);
      tu.subVectors(tt, tb);
      const len = tu.length() || 1e-3;
      tu.divideScalar(len);
      to.set(q.ox, 0, q.oz).normalize();
      to.addScaledVector(tu, -to.dot(tu)).normalize();
      tg.crossVectors(tu, to);
      const w = 0.028 * q.size;
      tmat.set(
        tg.x * w, tu.x * len, to.x * w * 0.35, tb.x,
        tg.y * w, tu.y * len, to.y * w * 0.35, tb.y,
        tg.z * w, tu.z * len, to.z * w * 0.35, tb.z,
        0, 0, 0, 1,
      );
      teethMesh.setMatrixAt(i, tmat);
    }
    teethMesh.instanceMatrix.needsUpdate = true;
    for (const e of eyes) {
      posePoint(e.black.position, e.r.x, e.r.y, e.r.z, 0.115, 0, 0);
      e.white.position.copy(e.black.position);
      e.white.visible = eyeRoll > 0.5;
      e.black.visible = !e.white.visible;
    }
    for (let i = 0; i < pores.length; i++) {
      const q = pores[i];
      posePoint(tb, q.x, q.y, q.z, q.s, 0, q.pr);
      poreMesh.setMatrixAt(i, tmat.compose(tb, tqI, tsc.set(q.sz, q.sz * q.fy, q.sz)));
    }
    poreMesh.instanceMatrix.needsUpdate = true;
    for (const g of gills) {
      posePoint(g.grp.position, g.r.x, g.r.y, g.r.z, g.s, 0, 0);
      g.grp.rotation.y = BO.b;
    }
    for (const f of fins) {
      posePoint(f.grp.position, f.r.x, f.r.y, f.r.z, f.s, 0, 0);
      if (f.tail) bend(1.14);
      if (f.pec) f.grp.rotation.set(-pecAoA, BO.b, f.pec * (pecLift + 0.02 * Math.sin(ph * 0.5 + f.pec)));
      else f.grp.rotation.set(0, BO.b, 0);
    }
    posePoint(lipA, upRest.x, upRest.y, upRest.z, 0.045, 0, 1);
    posePoint(lipB, loRest.x, loRest.y, loRest.z, 0.08, 1, 0);
    bitePt.addVectors(lipA, lipB).multiplyScalar(0.5);
    bitePt.y += 0.06;
    bitePt.z -= 0.1;
    posePoint(snoutPt, 0, cOf(0.02), zOf(0.02), 0.02, 0, 0);
    posePoint(tailPt, 0, cOf(0.95), zOf(0.95), 0.95, 0, 0);
  }

  return { root, pose, bitePt, snoutPt, tailPt };
}
