import * as THREE from 'three';
import { TAU, smoothstep } from '../util/math';
import { rand, rr } from '../util/random';

export interface SunRay {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  base: number;
  ph: number;
  sp: number;
  rot: number;
}

/** Soft vertical beam painted on a 2D canvas. */
function paintRay(): THREE.CanvasTexture {
  const W = 64, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas is not available');
  const img = g.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = ((x + 0.5) / W) * 2 - 1, v = (y + 0.5) / H;
      const prof = Math.exp(-u * u * 4.5) * (1 - smoothstep(0.85, 1, Math.abs(u)));
      const fall = Math.pow(1 - v, 1.6) * smoothstep(0, 0.08, v);
      const i = (y * W + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.round(255 * prof * fall);
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

/** Slanted shafts of sunlight. Their colour and flicker are driven by the theme. */
export function createRays(scene: THREE.Scene): SunRay[] {
  const tex = paintRay();
  const rays: SunRay[] = [];
  for (let i = 0; i < 7; i++) {
    const material = new THREE.MeshBasicMaterial({
      map: tex, color: 0xffffff, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rr(1.2, 3.4), 17), material);
    mesh.position.set(-13 + i * 4.3 + rr(-1, 1), -8.4, rr(-13, -3));
    mesh.rotation.z = 0.3 + rr(-0.05, 0.05);
    scene.add(mesh);
    rays.push({ mesh, base: rr(0.07, 0.16), ph: rand() * TAU, sp: rr(0.25, 0.6), rot: mesh.rotation.z });
  }
  return rays;
}
