import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { instanced } from '../util/geometry';
import { TAU } from '../util/math';
import { MOTION } from '../util/motion';
import { scenery } from '../util/random';
import { sandAt } from './terrain';
import { type WaterSurface, shadowMaterial, underwater } from './water';

const { rand, rr } = scenery;

const GREEN = ['#33582f', '#8fae4a'] as const;
const OLIVE = ['#4a4a1e', '#b5a944'] as const;
const GOLD = ['#5a3d1c', '#cf9c45'] as const;
type Tint = readonly [string, string];

// x, z, height, [base colour, tip colour]
const PLANTS: ReadonlyArray<readonly [number, number, number, Tint]> = [
  [-8.6, 1.5, 9.6, GOLD], [-12.5, -1, 10.2, GOLD], [-9.5, -3.5, 9.9, OLIVE], [-13.5, -6, 10.3, GOLD],
  [-10.5, -9, 10.0, GREEN], [-15, -13, 10.4, GOLD], [-11, -15.5, 10.2, OLIVE],
  [8.8, 1, 9.7, GOLD], [12.8, -2.5, 10.1, OLIVE], [9.8, -5, 9.9, GOLD], [14, -8, 10.4, GOLD],
  [11, -12, 10.2, GREEN], [15.5, -15, 10.4, GOLD], [-4, -21, 10.3, OLIVE], [5, -23, 10.4, GOLD],
  // the forest carrying on behind and to the sides
  [-17.5, -9, 10.5, OLIVE], [-19, -17, 10.6, GOLD], [-16, -22, 10.4, GREEN], [-9.5, -24, 10.5, GOLD], [-22, -25, 10.6, OLIVE],
  [0.5, -27, 10.5, GREEN], [10, -24, 10.5, OLIVE], [18, -11, 10.5, GOLD], [20.5, -18, 10.6, OLIVE], [16.5, -25, 10.5, GOLD],
  [23, -26, 10.6, GREEN], [-5.5, -30, 10.6, GOLD], [6, -31, 10.6, OLIVE],
];

// Where a stem is at fraction s of its height. root: x, z, seabed height, stem height.
const STEM = /* glsl */ `
  uniform float uSway;
  vec3 stemAt(vec4 root, float s, float ph) {
    float bend = pow(s, 1.5);
    float x = (sin(uTime * 0.9 + ph + s * 2.4) * 0.42 + sin(uTime * 0.37 + ph * 2.0) * 0.28) * bend;
    float z = cos(uTime * 0.7 + ph + s * 2.0) * 0.25 * bend;
    vec2 curl = vec2(sin(s * 5.0 + ph * 3.0), cos(s * 4.0 + ph * 5.0)) * 0.42 * s; // growth, not motion
    return vec3(root.x + x * uSway + curl.x + 0.9 * s * s, root.z + s * root.w, root.y + z * uSway + curl.y);
  }`;

const STEM_VERTEX: WaterSurface = {
  uniforms: { uSway: { value: MOTION } },
  vertexHead: `attribute vec4 iRoot;\nattribute vec4 iTint;\nvarying vec3 vTint;\nvarying vec3 vLeaf;\n${STEM}`,
  deform: /* glsl */ `
    float s = p.y;
    p = stemAt(iRoot, s, iTint.w) + vec3(p.x, 0.0, p.z) * (1.0 - 0.6 * s);
    vTint = iTint.rgb;
    vLeaf = vec3(0.0, 1.0, 1.0);`,
};

// Each blade streams out from its stem, droops, and flutters more toward the tip.
const BLADE_VERTEX: WaterSurface = {
  uniforms: STEM_VERTEX.uniforms,
  vertexHead: `attribute vec4 iRoot;\nattribute vec4 iTint;\nattribute vec4 iBlade;\nattribute float aFloat;\nvarying vec3 vTint;\nvarying vec3 vLeaf;\n${STEM}`,
  deform: /* glsl */ `
    float s = iBlade.x, len = iBlade.z, ph = iTint.w + iBlade.w;
    float a = iBlade.y + sin(uTime * 0.6 + ph + s * 5.0) * 0.3 * uSway;
    vec3 away = normalize(vec3(cos(a) + 0.55, 0.0, sin(a) + 0.15)); // the current pulls them all one way
    vec3 across = vec3(-away.z, 0.0, away.x);
    vec3 base = stemAt(iRoot, s, iTint.w);
    vTint = iTint.rgb;
    vLeaf = vec3(p.x, p.y, aFloat);
    if (aFloat > 0.5) {
      p = base + away * p.y + across * p.x + vec3(0.0, p.z + p.y * 0.5, 0.0);
      n = away * n.y + across * n.x + vec3(0.0, n.z, 0.0);
    } else {
      float y = p.y, side = p.x, flutter = sin(uTime * 1.5 - y * 4.0 + ph * 3.0) * 0.12 * y * uSway;
      float slope = 0.75 - 1.5 * y + 0.35 * sin(ph * 7.0);
      vec3 along = normalize(away + vec3(0.0, slope, 0.0));
      float ruffle = sin(y * 21.0 + ph * 5.0 + side * 3.0) * abs(side) * 0.05;
      vec3 face = cross(along, across);
      p = base + away * (0.08 + len * 0.86 * y) + vec3(0.0, len * (0.75 * y - 0.75 * y * y + 0.35 * y * sin(ph * 7.0)) + flutter, 0.0);
      p += across * side * len * 0.15 + face * ruffle;
      n = normalize(face + across * side * 0.5 + along * cos(y * 21.0 + ph * 5.0 + side * 3.0) * abs(side) * 0.5);
    }`,
};

// Veined blades that light up when the sun is behind them.
const LEAF_SURFACE = /* glsl */ `
  float across = abs(vLeaf.x), along = vLeaf.y;
  float grain = texture2D(uNoise, vec2(vLeaf.x * 0.3 + vTint.r * 3.0, along * 1.4 + vTint.g * 5.0)).r;
  float vein = 0.5 + 0.5 * sin(vLeaf.x * 26.0 + grain * 5.0);
  vec3 col = vTint * (0.62 + 0.6 * grain) * (0.86 + 0.14 * vein);
  col = mix(col, col * 0.55, (1.0 - smoothstep(0.0, 0.12, across)) * (1.0 - vLeaf.z));
  col = mix(col, vec3(0.5, 0.36, 0.16) * (0.5 + grain), smoothstep(0.62, 0.8, grain) * 0.5);
  col = mix(col, vTint * 1.35, vLeaf.z * smoothstep(-0.02, 0.1, along) * 0.5);
  diffuseColor.rgb = col;
  float through = max(dot(-wN, KEY_DIR), 0.0) * 0.6 + pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0) * 0.35;
  glow = col * vec3(1.15, 1.05, 0.5) * uKey * through * (1.0 - 0.6 * vLeaf.z);`;

/** One blade: a ruffled strip with its gas float. Coordinates are unpacked by BLADE_VERTEX. */
function bladeGeometry(): THREE.BufferGeometry {
  const strip = new THREE.PlaneGeometry(2, 1, 2, 7);
  const pos = strip.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 0.5;
    const width = Math.pow(Math.sin(Math.PI * Math.min(0.06 + 0.94 * Math.pow(y, 0.7), 1)), 0.8);
    pos.setXYZ(i, pos.getX(i) * width, y, 0);
  }
  const float = new THREE.SphereGeometry(1, 5, 3);
  float.scale(0.035, 0.075, 0.035).translate(0, 0.07, 0);
  for (const [geo, flag] of [[strip, 0], [float, 1]] as const) {
    geo.deleteAttribute('uv');
    geo.setAttribute('aFloat', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(flag), 1));
  }
  return mergeGeometries([strip, float]);
}

/** Giant kelp: every stem and blade is placed and moved by the vertex shader, in two draw calls. */
export function createKelp(scene: THREE.Scene): void {
  const stems = { root: [] as number[], tint: [] as number[] };
  const blades = { root: [] as number[], tint: [] as number[], blade: [] as number[] };
  const c = new THREE.Color(), tip = new THREE.Color();

  for (const [px, pz, height, [low, high]] of PLANTS) {
    const count = 2 + Math.round(rand());
    for (let k = 0; k < count; k++) {
      const x = px + rr(-0.45, 0.45), z = pz + rr(-0.45, 0.45), h = height * (k ? rr(0.6, 0.95) : 1), ph = rand() * TAU;
      const root = [x, z, sandAt(x, z) - 0.05, h];
      stems.root.push(...root);
      stems.tint.push(...c.set(low).multiplyScalar(0.8).toArray(), ph);
      const n = Math.round(h * 4.4), start = rr(0, TAU);
      for (let i = 0; i < n; i++) {
        const s = 0.06 + (0.94 * (i + rr(0, 0.7))) / n;
        c.set(low).lerp(tip.set(high), Math.pow(s, 0.8)).multiplyScalar(rr(0.8, 1.15));
        blades.root.push(...root);
        blades.tint.push(c.r, c.g, c.b, ph);
        blades.blade.push(s, start + i * 2.4, rr(0.85, 1.4) * (1.2 - 0.4 * s), rr(0, 2));
      }
    }
  }

  const tube = new THREE.CylinderGeometry(0.028, 0.028, 1, 4, 24, true).translate(0, 0.5, 0);
  tube.deleteAttribute('uv');
  const add = (geo: THREE.BufferGeometry, vertex: WaterSurface) => {
    const material = underwater(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
      ...vertex, fragmentHead: 'varying vec3 vTint;\nvarying vec3 vLeaf;', surface: LEAF_SURFACE, gloss: 0.25,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.customDepthMaterial = shadowMaterial(vertex);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  add(instanced(tube, stems.root.length / 4, {
    iRoot: [new Float32Array(stems.root), 4], iTint: [new Float32Array(stems.tint), 4],
  }), STEM_VERTEX);
  add(instanced(bladeGeometry(), blades.root.length / 4, {
    iRoot: [new Float32Array(blades.root), 4], iTint: [new Float32Array(blades.tint), 4], iBlade: [new Float32Array(blades.blade), 4],
  }), BLADE_VERTEX);
}
