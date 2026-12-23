import * as THREE from 'three';

export interface SpriteOptions {
  count: number;
  /** Extra uniforms on top of uScale. */
  uniforms: Record<string, THREE.IUniform>;
  /** Body of `vec4 shade(vec2 uv, float r2)`: uv runs from -1 to 1 across the sprite. */
  shade: string;
  fragmentHead?: string;
  additive?: boolean;
  renderOrder?: number;
}

/** World-space size to pixels, for every point sprite. Set by the layout. */
export const spriteScale = { value: 300 };

/** A cloud of round, camera-facing sprites whose position, size and alpha are rewritten each frame. */
export function createSprites(scene: THREE.Scene, { count, uniforms, shade, fragmentHead = '', additive = false, renderOrder = 0 }: SpriteOptions) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), size = new Float32Array(count), alpha = new Float32Array(count);
  const attributes = [new THREE.BufferAttribute(pos, 3), new THREE.BufferAttribute(size, 1), new THREE.BufferAttribute(alpha, 1)];
  ['position', 'aSize', 'aAlpha'].forEach((name, i) => geo.setAttribute(name, attributes[i].setUsage(THREE.DynamicDrawUsage)));
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uScale: spriteScale },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uScale;
      varying float vA;
      varying vec3 vWorld;
      void main() {
        vWorld = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 900.0);
        vA = aAlpha;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      varying vec3 vWorld;
      ${fragmentHead}
      vec4 shade(vec2 uv, float r2) { ${shade} }
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(uv, uv);
        if (r2 > 1.0 || vA <= 0.0) discard;
        gl_FragColor = shade(uv, r2);
        gl_FragColor.a *= vA;
      }`,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = renderOrder;
  points.visible = false;
  scene.add(points);

  /** Sends this frame's values to the GPU; with nothing alive it skips both the upload and the draw. */
  function flush(alive: number): void {
    points.visible = alive > 0;
    if (alive) for (const a of attributes) a.needsUpdate = true;
  }
  /** Clears one sprite. */
  function hide(i: number): void {
    size[i] = alpha[i] = 0;
  }

  return { pos, size, alpha, flush, hide };
}
