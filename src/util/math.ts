export const TAU = Math.PI * 2;

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Frame-rate independent exponential approach of `a` toward `b` at rate `k`. */
export const damp = (a: number, b: number, k: number, dt: number): number => lerp(a, b, 1 - Math.exp(-k * dt));
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const dampAngle = (a: number, b: number, k: number, dt: number): number =>
  a + wrapAngle(b - a) * (1 - Math.exp(-k * dt));
