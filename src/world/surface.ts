import * as THREE from 'three';
import { MOTION } from '../util/motion';

const RIPPLES = 8;

export type Surface = ReturnType<typeof createSurface>;

/** The water surface seen from below: Snell's window, total internal reflection and ripples. */
export function createSurface(scene: THREE.Scene) {
  // x, z: centre; z: age in seconds; w: strength (0 = free slot)
  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, 0));

  const uniforms = {
    uTime: { value: 0 },
    uSky: { value: new THREE.Color() },
    uRefl: { value: new THREE.Color() },
    uFog: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uSunPos: { value: new THREE.Vector2(-2.5, 4) },
    uRip: { value: ripples },
    uFade: { value: new THREE.Vector2(24, 60) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSky;
      uniform vec3 uRefl;
      uniform vec3 uFog;
      uniform vec3 uSun;
      uniform vec2 uSunPos;
      uniform vec4 uRip[${RIPPLES}];
      uniform vec2 uFade;
      varying vec3 vWorld;
      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        vec2 p = vWorld.xz;
        float t = uTime;
        vec2 g = vec2(0.0);
        g += vec2(0.6, 0.8) * cos(dot(p, vec2(0.6, 0.8)) * 1.1 + t * 1.3) * 0.08;
        g += vec2(-0.8, 0.5) * cos(dot(p, vec2(-0.8, 0.5)) * 1.9 + t * 1.7) * 0.06;
        g += vec2(0.3, -0.95) * cos(dot(p, vec2(0.3, -0.95)) * 3.1 + t * 2.3) * 0.04;
        g += vec2(0.9, 0.2) * cos(dot(p, vec2(0.9, 0.2)) * 5.3 + t * 3.1) * 0.025;
        float foam = 0.0;
        for (int i = 0; i < ${RIPPLES}; i++) {
          vec4 r = uRip[i];
          if (r.w > 0.001) {
            vec2 d = p - r.xy;
            float len = length(d) + 0.0001;
            float x = len - r.z * 2.4;
            float env = exp(-x * x * 0.6) * r.w * exp(-r.z * 0.45);
            g += (d / len) * sin(x * 4.0) * env * 0.6;
            foam += r.w * exp(-len * len * 0.4) * exp(-r.z * 1.1);
          }
        }
        vec3 N = normalize(vec3(g.x, -1.0, g.y));
        float cosI = clamp(dot(V, N), 0.0, 1.0);
        float win = smoothstep(0.26, 0.5, cosI);
        float edge = exp(-pow((cosI - 0.3) * 14.0, 2.0));
        float sparkle = clamp(length(g) * 5.0, 0.0, 1.0);
        vec3 col = mix(uRefl * (0.7 + 0.6 * sparkle * sparkle), uSky * (0.8 + 0.4 * sparkle), win);
        vec2 sp = vWorld.xz + g * 5.0 - uSunPos;
        col += uSun * win * exp(-dot(sp, sp) * 0.06) * 0.8;
        col += uSky * edge * 0.18;
        float f = clamp(foam, 0.0, 1.0);
        col = mix(col, max(uSky, vec3(0.55)), f * 0.8);
        col = mix(col, uFog, smoothstep(uFade.x * 0.25, uFade.y, dist) * 0.9);
        float a = max(mix(0.92, 0.6, win), f);
        a *= 1.0 - smoothstep(uFade.x, uFade.y, dist);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const geo = new THREE.PlaneGeometry(260, 260);
  geo.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(0, 0, -70);
  mesh.renderOrder = -0.5; // everything underwater sits between the camera and the surface, so draw it first
  mesh.frustumCulled = false;
  scene.add(mesh);

  function addRipple(x: number, z: number, strength: number): void {
    let slot = ripples[0];
    for (const r of ripples) {
      if (r.w <= 0) { slot = r; break; }
      if (r.z > slot.z) slot = r;
    }
    slot.set(x, z, 0, strength);
  }

  function update(dt: number, simT: number): void {
    for (const r of ripples) {
      if (r.w > 0) {
        r.z += dt;
        if (r.z > 8) r.w = 0;
      }
    }
    uniforms.uTime.value = simT * MOTION;
  }

  return { uniforms, addRipple, update };
}
