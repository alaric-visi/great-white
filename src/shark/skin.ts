import * as THREE from 'three';
import { type WaterSurface, underwater } from '../world/water';
import { COLORS, MOUTH_FRONT, MOUTH_LINE_GLSL } from './shape';

const rgb = (c: THREE.Color): string => `vec3(${c.toArray().map((v) => v.toFixed(3)).join(', ')})`;

// Hide detail computed per pixel from where a point sits on the body, so it stays sharp up close.
const HIDE = /* glsl */ `
  float s = vBody.x, yn = vBody.y, side = sign(vRest.x);
  float onTop = smoothstep(0.45, 0.9, abs(vRestN.y));
  vec4 broad = mix(texture2D(uNoise, vRest.zy * 0.16 + side * 0.31), texture2D(uNoise, vRest.zx * 0.16), onTop);
  vec4 mid = mix(texture2D(uNoise, vRest.zy * 0.55 + side * 0.17), texture2D(uNoise, vRest.zx * 0.55), onTop);
  vec4 fine = mix(texture2D(uNoise, vRest.zy * 2.6), texture2D(uNoise, vRest.zx * 2.6), onTop);

  // grey above, white below, with the ragged edge great whites have
  float edge = -0.06 - 0.24 * smoothstep(0.12, 0.5, s) + 0.12 * smoothstep(0.78, 1.0, s) - 1.4 * smoothstep(0.93, 1.0, s);
  edge += (broad.r - 0.5) * 0.5 + (mid.r - 0.5) * 0.36 + (fine.r - 0.5) * 0.12;
  float grey = smoothstep(edge - 0.035, edge + 0.035, yn);
  vec3 col = mix(${rgb(COLORS.belly)} * (0.9 + 0.12 * mid.r), ${rgb(COLORS.flank)}, grey);
  col = mix(col, ${rgb(COLORS.top)}, smoothstep(0.05, 0.9, yn + (broad.r - 0.5) * 0.7) * grey);
  col *= mix(1.0, 0.72 + 0.56 * (mid.r * 0.6 + broad.r * 0.4), grey) * (0.93 + 0.14 * fine.a);

  // old scratches and bite marks
  float line = texture2D(uNoise, vec2(vRest.z * 0.1 + vRest.y * 0.13, vRest.y * 0.95 - vRest.z * 0.21) + side * 0.4).r;
  float scar = (1.0 - smoothstep(0.0, 0.016, abs(line - 0.63))) * smoothstep(0.5, 0.62, broad.a * 0.4 + mid.r * 0.6);
  col = mix(col, vec3(0.78, 0.8, 0.8), scar * 0.4 * grey);

  // five gill slits: a dark cut with a raised flap behind it
  float slit = 0.0, flap = 0.0;
  for (int k = 0; k < 5; k++) {
    float fk = float(k), top = 0.42 - abs(fk - 2.0) * 0.04, bottom = -0.52 + fk * 0.035;
    float along = (yn - bottom) / (top - bottom);
    float d = s - (0.205 + 0.021 * fk + 0.009 * (1.0 - pow(2.0 * along - 1.0, 2.0)));
    float within = smoothstep(0.0, 0.1, along) * smoothstep(1.0, 0.9, along);
    slit += within * exp(-pow(d / 0.0021, 2.0));
    flap += within * smoothstep(-0.001, 0.004, d) * (1.0 - smoothstep(0.004, 0.017, d));
  }
  col *= 1.0 - 0.88 * min(slit, 1.0);

  // sensory pores and nostrils on the snout
  vec2 cell = vRest.zy * 26.0, id = floor(cell);
  vec2 at = fract(sin(vec2(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3))) + side) * 43758.5453);
  float pore = (1.0 - smoothstep(0.06, 0.13, length(fract(cell) - 0.25 - 0.5 * at))) * step(0.45, at.x);
  pore *= smoothstep(0.13, 0.08, s) * smoothstep(0.008, 0.02, s) * smoothstep(-0.45, -0.2, yn) * (1.0 - onTop * 0.7);
  float nostril = 1.0 - smoothstep(0.55, 1.0, length(vec2((s - 0.036) / 0.0085, (yn + 0.3) / 0.13)));
  col *= 1.0 - max(0.6 * pore, 0.85 * nostril);

  // darker around the eye and a flush of gum along the lip
  float eye = length(vec2((s - 0.115) / 0.018, (yn - 0.16) / 0.16));
  col *= 1.0 - 0.45 * (1.0 - smoothstep(0.7, 1.5, eye));
  col = mix(col, vec3(0.7, 0.44, 0.43), 0.75 * exp(-pow((yn - mouthLine(s)) / 0.06, 2.0)) * (1.0 - smoothstep(0.17, 0.2, s)) * step(${MOUTH_FRONT}, s));

  wN = bump(wN, vWorld, flap * 0.009 - slit * 0.012 - pore * 0.002 - nostril * 0.008 + mid.r * 0.012 + fine.r * 0.0022 + fine.a * 0.0005);
  gloss *= 0.75 + 0.5 * fine.r;
  if (!gl_FrontFacing || yn < -1.5) { // inside the mouth: wet flesh fading into a dark throat
    col = mix(vec3(0.66, 0.3, 0.3), vec3(0.1, 0.012, 0.02), smoothstep(0.08, 0.2, s)) * (0.7 + 0.6 * mid.r);
    gloss = 0.1;
  }
  diffuseColor.rgb = col;`;

/** Wet hide for the body: posed on the GPU by `vertex` and shaded from body coordinates. */
export function hideMaterial(vertex: WaterSurface): THREE.Material {
  return underwater(new THREE.MeshStandardMaterial({ roughness: 0.48, side: THREE.DoubleSide }), {
    ...vertex,
    fragmentHead: `varying vec4 vBody;\nvarying vec3 vRest;\nvarying vec3 vRestN;\n${MOUTH_LINE_GLSL}`,
    surface: HIDE,
    gloss: 0.22,
  });
}

/** The same hide for fins, which carry their colours per vertex. */
export function finMaterial(): THREE.Material {
  return underwater(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 }), {
    vertexHead: 'varying vec3 vRest;',
    deform: 'vRest = position;',
    fragmentHead: 'varying vec3 vRest;',
    surface: /* glsl */ `
      vec4 mid = texture2D(uNoise, vRest.zy * 0.55 + vRest.x * 0.3), fine = texture2D(uNoise, vRest.zy * 2.6 + vRest.x);
      diffuseColor.rgb *= (0.74 + 0.52 * mid.r) * (0.93 + 0.14 * fine.a);
      wN = bump(wN, vWorld, fine.r * 0.002 + fine.a * 0.0005);`,
    gloss: 0.18,
  });
}
