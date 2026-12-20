// Sand height, shared by the CPU (placing things on the seabed) and the sand shader.
export const SAND_Y = -11;

export const duneH = (x: number, z: number): number =>
  0.16 * Math.sin(x * 0.35 + 1.3) * Math.cos(z * 0.3) +
  0.07 * Math.sin(x * 0.9 + z * 0.6) +
  0.05 * Math.cos(z * 1.1 - x * 0.4);

export const sandAt = (x: number, z: number): number => SAND_Y + duneH(x, z);

export const DUNE_GLSL = /* glsl */ `
  float duneH(vec2 p) {
    return 0.16 * sin(p.x * 0.35 + 1.3) * cos(p.y * 0.3)
         + 0.07 * sin(p.x * 0.9 + p.y * 0.6)
         + 0.05 * cos(p.y * 1.1 - p.x * 0.4);
  }`;
