import * as THREE from 'three';
import { TAU, clamp } from '../util/math';
import { fbm } from '../util/noise';
import { createRandom } from '../util/random';

function tile(data: Uint8Array<ArrayBuffer>, size: number, format: THREE.PixelFormat): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, format);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const byte = (v: number): number => Math.round(clamp(v, 0, 1) * 255);

/** Repeating noise. R: height, GB: its slope, A: fine grain. */
export function bakeNoise(size = 256): THREE.DataTexture {
  const h = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) h[y * size + x] = (fbm((x / size) * 4, (y / size) * 4, 0.5, 5, 4) - 0.5) * 1.7 + 0.5;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = byte(at(x, y));
      data[i + 1] = byte(0.5 + (at(x + 1, y) - at(x - 1, y)) * 4);
      data[i + 2] = byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * 4);
      data[i + 3] = byte((fbm((x / size) * 64, (y / size) * 64, 3.5, 2, 64) - 0.5) * 1.5 + 0.5);
    }
  }
  return tile(data, size, THREE.RGBAFormat);
}

/**
 * Repeating caustics, made the way the sea makes them: a grid of light rays is bent by a wavy
 * surface and we count how many land in each texel. The average is a quarter of full brightness.
 */
export function bakeCaustics(size = 512): THREE.DataTexture {
  const { rr } = createRandom(77);
  const waves = Array.from({ length: 18 }, () => {
    const a = rr(0, TAU), k = rr(1.5, 7), kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k);
    const len = Math.max(Math.hypot(kx, ky), 1);
    return { kx, ky, ph: rr(0, TAU), ax: (0.05 * kx) / (len * len), ay: (0.05 * ky) / (len * len) };
  });
  // how far rays entering at each grid point are pushed sideways, in tiles
  const G = 256, bendX = new Float32Array(G * G), bendY = new Float32Array(G * G);
  for (let y = 0; y < G; y++) {
    for (let x = 0; x < G; x++) {
      for (const w of waves) {
        const s = Math.sin(TAU * ((w.kx * x + w.ky * y) / G) + w.ph);
        bendX[y * G + x] += w.ax * s;
        bendY[y * G + x] += w.ay * s;
      }
    }
  }
  const sample = (f: Float32Array, x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const x0 = ix % G, x1 = (ix + 1) % G, y0 = (iy % G) * G, y1 = ((iy + 1) % G) * G;
    return (f[y0 + x0] * (1 - fx) + f[y0 + x1] * fx) * (1 - fy) + (f[y1 + x0] * (1 - fx) + f[y1 + x1] * fx) * fy;
  };
  const RAYS = 1024, light = new Float32Array(size * size), mask = size - 1;
  for (let j = 0; j < RAYS; j++) {
    for (let i = 0; i < RAYS; i++) {
      const gx = (i / RAYS) * G, gy = (j / RAYS) * G;
      const x = (i / RAYS + sample(bendX, gx, gy) + 1) * size, y = (j / RAYS + sample(bendY, gx, gy) + 1) * size;
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      light[(iy & mask) * size + (ix & mask)] += (1 - fx) * (1 - fy);
      light[(iy & mask) * size + ((ix + 1) & mask)] += fx * (1 - fy);
      light[((iy + 1) & mask) * size + (ix & mask)] += (1 - fx) * fy;
      light[((iy + 1) & mask) * size + ((ix + 1) & mask)] += fx * fy;
    }
  }
  const data = new Uint8Array(size * size), average = (RAYS * RAYS) / (size * size);
  for (let i = 0; i < data.length; i++) data[i] = byte((light[i] / average) * 0.25);
  return tile(data, size, THREE.RedFormat);
}
