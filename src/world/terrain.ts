export const SAND_Y = -11;

/** Height of the seabed at world (x, z). */
export const sandAt = (x: number, z: number): number =>
  SAND_Y +
  0.16 * Math.sin(x * 0.35 + 1.3) * Math.cos(z * 0.3) +
  0.07 * Math.sin(x * 0.9 + z * 0.6) +
  0.05 * Math.cos(z * 1.1 - x * 0.4);
