import * as THREE from 'three';
import { DUNE_GLSL, SAND_Y } from './terrain';

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vN;
  varying float vDepth;
  #include <fog_pars_vertex>
  ${DUNE_GLSL}
  void main() {
    vec3 p = position;
    p.y += duneH(p.xz);
    float e = 0.06;
    float hx = duneH(p.xz + vec2(e, 0.0)) - duneH(p.xz - vec2(e, 0.0));
    float hz = duneH(p.xz + vec2(0.0, e)) - duneH(p.xz - vec2(0.0, e));
    vN = normalize(vec3(-hx, 2.0 * e, -hz));
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    vDepth = -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSand;
  uniform vec3 uSandDark;
  uniform vec3 uCaustic;
  uniform float uCausticStrength;
  uniform vec4 uShadow;
  uniform vec3 uLightDir;
  uniform vec2 uFade;
  uniform vec2 uDetail;
  varying vec3 vWorld;
  varying vec3 vN;
  varying float vDepth;
  #include <fog_pars_fragment>
  float hash1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash1(i), hash1(i + vec2(1.0, 0.0)), u.x),
               mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  // Bright web along Voronoi cell borders, with drifting cell centres.
  float caustic(vec2 p, float t) {
    vec2 ip = floor(p);
    vec2 fp = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 o = hash2(ip + g);
        o = 0.5 + 0.42 * sin(t + 6.2831 * o);
        vec2 r = g + o - fp;
        float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
    float edge = sqrt(d2) - sqrt(d1);
    return pow(1.0 - smoothstep(0.0, 0.09, edge), 2.5);
  }
  void main() {
    vec2 p = vWorld.xz;
    float detail = 1.0 - smoothstep(uDetail.x, uDetail.y, vDepth);
    float n = vnoise(p * 0.55) * 0.65 + vnoise(p * 2.1 + 7.0) * 0.35;
    vec3 col = mix(uSandDark, uSand, n);
    col *= 1.0 + (hash1(floor(p * 70.0)) - 0.5) * 0.1 * detail;
    float diff = max(dot(normalize(vN), uLightDir), 0.0);
    col *= 0.7 + 0.4 * diff;
    float t = uTime;
    vec2 q = p + 0.45 * vec2(vnoise(p * 0.8 + t * 0.12), vnoise(p * 0.8 + 5.3 - t * 0.1));
    float c = caustic(q * 1.5 + vec2(t * 0.05, t * 0.03), t * 0.75);
    c = max(c * 0.75, caustic(q * 2.2 + vec2(3.7, 1.2) - vec2(t * 0.04, -t * 0.025), -t * 0.6) * 0.55);
    c *= detail;
    float sd = length(p - uShadow.xy);
    float sh = uShadow.z * (1.0 - smoothstep(0.0, uShadow.w, sd));
    col += uCaustic * c * uCausticStrength * (1.0 - sh);
    col *= 1.0 - sh * 0.6;
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
    gl_FragColor.a = 1.0 - smoothstep(uFade.x, uFade.y, vDepth);
  }`;

export type SandUniforms = ReturnType<typeof createSand>['uniforms'];

/** Sandy seabed with animated caustics and a soft shadow under the shark. */
export function createSand(scene: THREE.Scene) {
  const uniforms = {
    uTime: { value: 0 },
    uSand: { value: new THREE.Color('#edd9a8') },
    uSandDark: { value: new THREE.Color('#d0b47c') },
    uCaustic: { value: new THREE.Color('#fffbea') },
    uCausticStrength: { value: 0.6 },
    /** xy: centre on the sand (world x, z), z: strength, w: radius. */
    uShadow: { value: new THREE.Vector4(0, 0, 0, 1) },
    uLightDir: { value: new THREE.Vector3(-0.3, 1, 0.45).normalize() },
    uFade: { value: new THREE.Vector2(14, 40) },
    uDetail: { value: new THREE.Vector2(11, 26) },
  };
  const geometry = new THREE.PlaneGeometry(90, 90, 180, 180);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader,
    fragmentShader,
    fog: true,
    transparent: true,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = SAND_Y;
  mesh.renderOrder = -1; // draw before other see-through things so fins never punch holes in it
  scene.add(mesh);
  return { mesh, uniforms };
}
