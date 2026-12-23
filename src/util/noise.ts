import { lerp } from './math';

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const wrap = (i: number, period: number): number => (period ? ((i % period) + period) % period : i);

/** Smooth 3D noise from 0 to 1. With a period, it repeats every `period` units in x and y. */
export function noise3(x: number, y: number, z: number, period = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const u = fade(x - ix), v = fade(y - iy), w = fade(z - iz);
  const x0 = wrap(ix, period), x1 = wrap(ix + 1, period), y0 = wrap(iy, period), y1 = wrap(iy + 1, period);
  const layer = (k: number) => lerp(lerp(hash(x0, y0, k), hash(x1, y0, k), u), lerp(hash(x0, y1, k), hash(x1, y1, k), u), v);
  return lerp(layer(iz), layer(iz + 1), w);
}

/** Several octaves of noise3, from 0 to 1. */
export function fbm(x: number, y: number, z: number, octaves: number, period = 0): number {
  let sum = 0, amp = 0.5, total = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise3(x * f, y * f, z * f + o * 17, period * f);
    total += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / total;
}
