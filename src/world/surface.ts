import * as THREE from 'three';
import { WATER_GLSL, water } from './water';

const RIPPLES = 8;

export type Surface = ReturnType<typeof createSurface>;

/** The water surface seen from below: Snell's window, total internal reflection and ripples. */
export function createSurface(scene: THREE.Scene) {
  // x, z: centre; z: age in seconds; w: strength (0 = free slot)
  const ripples = Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, 0, 0));

  const uniforms = {
    ...water,
    uSky: { value: new THREE.Color() },
    uRefl: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uSunPos: { value: new THREE.Vector2(-2.5, 4) },
    uRip: { value: ripples },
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
      ${WATER_GLSL}
      uniform vec3 uSky;
      uniform vec3 uRefl;
      uniform vec3 uSun;
      uniform vec2 uSunPos;
      uniform vec4 uRip[${RIPPLES}];
      varying vec3 vWorld;
      vec2 slope(vec2 uv) { return texture2D(uNoise, uv).gb - 0.5; }
      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        vec2 p = vWorld.xz;
        float t = uTime;
        // long swells, then two scales of wind chop that cross each other
        vec2 g = vec2(0.6, 0.8) * cos(dot(p, vec2(0.6, 0.8)) * 1.1 + t * 1.3) * 0.07;
        g += vec2(-0.8, 0.5) * cos(dot(p, vec2(-0.8, 0.5)) * 1.9 + t * 1.7) * 0.05;
        g += vec2(0.3, -0.95) * cos(dot(p, vec2(0.3, -0.95)) * 3.1 + t * 2.3) * 0.03;
        g += (slope(p * 0.06 + vec2(t * 0.012, -t * 0.009)) + slope(p.yx * 0.073 - vec2(t * 0.011, t * 0.008))) * 0.3;
        g += (slope(p * 0.21 + vec2(-t * 0.03, t * 0.022)) + slope(p.yx * 0.27 + vec2(t * 0.027, t * 0.031))) * 0.2 * exp(-dist * 0.03);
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
        // Light only gets in from above within Snell's window; beyond it the surface is a mirror.
        float win = smoothstep(0.32, 0.62, cosI);
        float edge = exp(-pow((cosI - 0.42) * 13.0, 2.0));
        vec3 mirror = mix(waterColor(reflect(-V, N)), uRefl, 0.42) * (0.78 + 1.5 * clamp(length(g) * 1.6, 0.0, 0.6));
        float cloud = texture2D(uNoise, p * 0.012 + g * 0.35 + t * 0.0012).r;
        vec3 sky = mix(uRefl, uSky, 0.5 + 0.4 * smoothstep(0.3, 0.75, cloud));
        vec3 col = mix(mirror, sky, win);
        vec2 sp = p + g * 9.0 - uSunPos;
        float sun = dot(sp, sp);
        col += uSun * win * (exp(-sun * 0.05) * 0.28 + exp(-sun * 0.6) * 1.2);
        col += uSky * edge * 0.14;
        float churn = clamp(foam, 0.0, 1.0) * (0.55 + 0.6 * texture2D(uNoise, p * 0.35 + g).r);
        col = mix(col, max(uSky, vec3(0.55)), clamp(churn, 0.0, 1.0) * 0.6);
        col = throughWater(col, vWorld);
        gl_FragColor = vec4(col, max(mix(1.0, 0.72, win), churn));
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

  function update(dt: number): void {
    for (const r of ripples) {
      if (r.w > 0) {
        r.z += dt;
        if (r.z > 8) r.w = 0;
      }
    }
  }

  return { uniforms, addRipple, update };
}
