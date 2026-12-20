// Seeded Park–Miller generator so the scene lays out the same way every visit.
// Note: the layout depends on the order of calls, so the scene is built in a fixed order in main.ts.
let seed = 4021;

export const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const rr = (a: number, b: number): number => a + (b - a) * rand();
