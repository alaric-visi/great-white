import * as THREE from 'three';
import { KEY_DIR, water } from './water';

// Curtains of light at increasing depth. Each is a full-width sheet whose brightness comes from
// noise read along the direction of the sun, so the beams line up with the caustics and shadows.
const SHEETS = [-2.5, -7, -12, -18];

/** Slanted shafts of sunlight that drift, split and fade. */
export function createRays(scene: THREE.Scene) {
  const uniforms = {
    uTime: water.uTime,
    uNoise: water.uNoise,
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0.1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      varying float vDist;
      void main() {
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mv = viewMatrix * w;
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform sampler2D uNoise;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vWorld;
      varying float vDist;
      void main() {
        float depth = -vWorld.y;
        float x = vWorld.x + depth * ${(0.32 - KEY_DIR.x / KEY_DIR.y).toFixed(3)};
        x /= 1.0 + depth * 0.03; // beams spread as they go down
        float row = vWorld.z * 0.137;
        float broad = texture2D(uNoise, vec2(x * 0.02 + uTime * 0.0021, row + uTime * 0.004)).r;
        float thin = texture2D(uNoise, vec2(x * 0.085 - uTime * 0.0045, row * 1.7 + uTime * 0.007)).r;
        float beam = smoothstep(0.42, 0.8, broad * 0.6 + thin * 0.5);
        beam *= smoothstep(0.0, 1.6, depth) * exp(-depth * 0.2);
        beam *= 1.0 - smoothstep(14.0, 24.0, abs(vWorld.x));
        gl_FragColor = vec4(uColor, beam * uOpacity * exp(-vDist * 0.02));
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(50, 11).translate(0, -5.5, 0), material, SHEETS.length);
  SHEETS.forEach((z, i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0, z)));
  mesh.frustumCulled = false;
  scene.add(mesh);

  /** Draws only the nearest sheets, to save fill rate on slower machines. */
  const setSheets = (n: number): void => { mesh.count = Math.min(n, SHEETS.length); };
  return { uniforms, setSheets };
}
