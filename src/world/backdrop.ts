import * as THREE from 'three';
import { WATER_GLSL, water } from './water';

/** Open water behind everything. Drawn last at the far plane, so only the pixels that show it pay for it. */
export function createBackdrop(scene: THREE.Scene): void {
  const material = new THREE.ShaderMaterial({
    uniforms: water,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vec4 view = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
        vDir = (vec4(view.xyz / view.w, 0.0) * viewMatrix).xyz;
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${WATER_GLSL}
      void main() {
        vec3 dir = normalize(vDir);
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor = vec4(waterColor(dir) + grain / 160.0, 1.0); // the grain hides colour banding
      }`,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  scene.add(mesh);
}
