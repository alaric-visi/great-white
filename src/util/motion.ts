export const REDUCED: boolean =
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Scales ambient motion (kelp sway, drift, ripples) down for people who prefer reduced motion. */
export const MOTION = REDUCED ? 0.5 : 1;
