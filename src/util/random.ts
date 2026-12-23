// Seeded Park–Miller generators, so the scene looks the same on every visit.
export function createRandom(seed: number) {
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rr = (a: number, b: number): number => a + (b - a) * rand();
  return { rand, rr };
}

/** For behaviour: the hunt, the school, bubbles and splashes. */
export const { rand, rr } = createRandom(4021);

/** For scenery. Kept apart so that adding a pebble never changes how the shark swims. */
export const scenery = createRandom(9173);
