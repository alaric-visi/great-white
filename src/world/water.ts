import * as THREE from 'three';
import { bakeCaustics, bakeNoise } from './textures';

// Everything underwater shares one description of the water: its colour in every direction,
// how quickly things fade into it, and the caustic light playing over surfaces.

/** Direction toward the key light, which also slants the caustics and shadows. */
export const KEY_DIR = new THREE.Vector3(-2.5, 10, 2).normalize();

export const water = {
  uTime: { value: 0 },
  uNoise: { value: bakeNoise() },
  uCaustics: { value: bakeCaustics() },
  /** Colour of the water looking up, level and down. */
  uWaterTop: { value: new THREE.Color() },
  uWaterMid: { value: new THREE.Color() },
  uWaterDeep: { value: new THREE.Color() },
  /** Extra brightness around the sun. */
  uGlow: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(-2.5, 4.2, -9).normalize() },
  /** Key light colour times its strength, for light shining through leaves. */
  uKey: { value: new THREE.Color() },
  uCausticStrength: { value: 0.6 },
  /** Distance at which things have mostly faded into the water. */
  uVisibility: { value: 30 },
};

/** Fragment-shader functions shared by every underwater material. */
export const WATER_GLSL = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform sampler2D uCaustics;
  uniform vec3 uWaterTop;
  uniform vec3 uWaterMid;
  uniform vec3 uWaterDeep;
  uniform vec3 uGlow;
  uniform vec3 uSunDir;
  uniform vec3 uKey;
  uniform float uCausticStrength;
  uniform float uVisibility;
  const vec3 KEY_DIR = vec3(${KEY_DIR.toArray().map((v) => v.toFixed(5)).join(', ')});

  // Colour of open water in a given direction. Doubles as a cheap reflection of the surroundings.
  vec3 waterColor(vec3 dir) {
    vec3 c = mix(uWaterMid, uWaterTop, smoothstep(0.0, 0.75, dir.y));
    c = mix(c, uWaterDeep, smoothstep(0.06, -0.4, dir.y));
    float s = max(dot(dir, uSunDir), 0.0);
    return c + uGlow * s * s * s * (0.3 + 0.7 * s * s * s);
  }
  // What a surface looks like after its light has crossed the water to the camera: red goes first.
  vec3 throughWater(vec3 col, vec3 world) {
    vec3 ray = world - cameraPosition;
    float dist = length(ray);
    col *= exp(-dist * vec3(0.024, 0.006, 0.003));
    return mix(waterColor(ray / dist), col, exp(-pow(dist / uVisibility, 1.6)));
  }
  // Multiplier for direct light: bright webs with dimmer gaps, strongest on surfaces facing up.
  float causticLight(vec3 world, vec3 n) {
    vec2 uv = (world.xz - world.y * KEY_DIR.xz / KEY_DIR.y) * 0.27;
    float t = uTime * 0.03;
    float a = texture2D(uCaustics, uv + vec2(t, t * 0.6)).r;
    float b = texture2D(uCaustics, vec2(uv.y, -uv.x) * 1.27 + vec2(-t * 0.8, t)).r;
    float web = min(min(a, b) * 6.5 + (a + b) * 0.6, 2.7);
    return 1.0 + uCausticStrength * smoothstep(-0.1, 0.6, n.y) * (web - 1.25);
  }
  // Tilts a world-space normal by the slope of a height, in metres, measured across the screen.
  vec3 bump(vec3 n, vec3 world, float height) {
    vec3 dx = dFdx(world), dy = dFdy(world);
    vec3 r1 = cross(dy, n), r2 = cross(n, dx);
    float det = dot(dx, r1);
    return normalize(abs(det) * n - sign(det) * (dFdx(height) * r1 + dFdy(height) * r2));
  }
  // The noise tile projected from three sides, so it never stretches.
  vec4 noise3Way(vec3 p, vec3 n) {
    vec3 w = n * n;
    w *= w;
    w /= w.x + w.y + w.z;
    return texture2D(uNoise, p.zy) * w.x + texture2D(uNoise, p.xz) * w.y + texture2D(uNoise, p.xy) * w.z;
  }`;

export interface WaterSurface {
  uniforms?: Record<string, THREE.IUniform>;
  /** Declarations for the vertex shader. */
  vertexHead?: string;
  /** Statements that move the vertex: they may change `vec3 p` and `vec3 n`, in object space. */
  deform?: string;
  /** Declarations for the fragment shader. */
  fragmentHead?: string;
  /** Statements that may change `diffuseColor`, the world normal `wN`, `gloss` and `glow`. */
  surface?: string;
  /** How strongly the surface mirrors the water around it. */
  gloss?: number;
}

const swap = (src: string, chunk: string, code: string): string => {
  const include = `#include <${chunk}>`;
  if (!src.includes(include)) throw new Error(`Shader has no ${chunk}`);
  return src.replace(include, code);
};

/** Puts one of three's lit materials under water: tint, caustics, reflections and optional detail. */
export function underwater<T extends THREE.Material>(material: T, options: WaterSurface = {}): T {
  const { uniforms = {}, vertexHead = '', deform = '', fragmentHead = '', surface = '', gloss = 0 } = options;
  material.customProgramCacheKey = () => vertexHead + deform + fragmentHead + surface + gloss;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, water, uniforms);
    let vs = `varying vec3 vWorld;\nuniform float uTime;\n${vertexHead}\n${sh.vertexShader}`;
    vs = swap(vs, 'beginnormal_vertex', `vec3 p = position;\nvec3 n = normal;\n{${deform}}\nvec3 objectNormal = n;`);
    vs = swap(vs, 'begin_vertex', 'vec3 transformed = p;');
    vs = swap(vs, 'project_vertex', `#include <project_vertex>
      vec4 local = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        local = instanceMatrix * local;
      #endif
      vWorld = (modelMatrix * local).xyz;`);
    sh.vertexShader = vs;

    let fs = sh.fragmentShader.replace('void main() {', `varying vec3 vWorld;\n${WATER_GLSL}\n${fragmentHead}\nvoid main() {`);
    fs = swap(fs, 'normal_fragment_maps', `
      vec3 wN = inverseTransformDirection(normal, viewMatrix);
      float gloss = ${gloss.toFixed(3)};
      vec3 glow = vec3(0.0);
      {${surface}}
      normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
      totalEmissiveRadiance += glow;`);
    fs = swap(fs, 'lights_fragment_end', `#include <lights_fragment_end>
      float web = causticLight(vWorld, wN);
      reflectedLight.directDiffuse *= web;
      reflectedLight.directSpecular *= min(web, 1.3);`);
    fs = swap(fs, 'opaque_fragment', `
      vec3 toEye = normalize(cameraPosition - vWorld);
      float grazing = 1.0 - max(dot(wN, toEye), 0.0);
      outgoingLight += waterColor(reflect(-toEye, wN)) * gloss * (0.12 + 0.88 * grazing * grazing * grazing);
      outgoingLight = throughWater(outgoingLight, vWorld);
      #include <opaque_fragment>`);
    sh.fragmentShader = fs;
  };
  return material;
}

/** Shadow-pass material for meshes that move in the vertex shader, so shadows follow the motion. */
export function shadowMaterial({ uniforms = {}, vertexHead = '', deform = '' }: WaterSurface): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.customProgramCacheKey = () => vertexHead + deform;
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: water.uTime }, uniforms);
    sh.vertexShader = swap(
      `uniform float uTime;\n${vertexHead}\n${sh.vertexShader}`,
      'begin_vertex',
      `vec3 p = position;\nvec3 n = normal;\n{${deform}}\nvec3 transformed = p;`,
    );
  };
  return material;
}
