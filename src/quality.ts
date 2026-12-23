/** One step on the quality ladder. */
export interface QualityLevel {
  /** Most pixels to render, whatever the size of the screen. */
  pixels: number;
  /** Shadow map width, or 0 for a simple soft shadow under the shark. */
  shadow: number;
  /** Sheets of sun shafts. */
  shafts: number;
}

export const LEVELS: readonly QualityLevel[] = [
  { pixels: 3.7e6, shadow: 1536, shafts: 4 },
  { pixels: 2.6e6, shadow: 1536, shafts: 4 },
  { pixels: 1.8e6, shadow: 1024, shafts: 3 },
  { pixels: 1.2e6, shadow: 1024, shafts: 2 },
  { pixels: 0.8e6, shadow: 0, shafts: 1 },
];

const WINDOW = 45;          // frames averaged for each decision
const WARM_UP = 90;         // frames ignored at first while shaders compile
const SLOW_MS = 21;         // below about 48 fps: step down
const SMOOTH_MS = 17.6;     // holding 60 fps: may try stepping up
const PATIENCE = 14;        // smooth windows in a row before trying a better level
const STALL_MS = 250;       // longer gaps mean the tab was hidden, not that drawing was slow

/** Where to start, from what the browser says about the machine. */
export function startingLevel(search: string, cores: number, memoryGB: number): { level: number; pinned: boolean } {
  const asked = new URLSearchParams(search).get('quality');
  if (asked && Number(asked) in LEVELS) return { level: Number(asked), pinned: true };
  return { level: cores <= 4 || memoryGB <= 4 ? 2 : 0, pinned: false };
}

/**
 * Watches frame times and moves along the quality ladder: down when frames run long, up again
 * after a good spell. A level that proved too slow is not tried again. One step may not show in
 * the frame time, which jumps in whole screen refreshes, so only when the lowest level is no
 * faster do we know that drawing wasn't the problem: then it goes back and stays there.
 */
export function createGovernor(start: number, pinned: boolean, apply: (level: number) => void) {
  let level = start, best = 0, skip = WARM_UP, sum = 0, n = 0, smooth = 0;
  let settled = pinned;
  /** Where the current run of steps down began. */
  let descent: { level: number; ms: number } | null = null;

  function go(to: number): void {
    level = to;
    skip = 12; // let the change settle before judging it
    smooth = 0;
    apply(level);
  }

  function judge(ms: number): void {
    if (ms <= SLOW_MS) {
      descent = null;
      smooth = ms < SMOOTH_MS ? smooth + 1 : 0;
      if (level > best && smooth >= PATIENCE) go(level - 1);
      return;
    }
    smooth = 0;
    descent ??= { level, ms };
    if (level < LEVELS.length - 1) {
      best = level + 1;
      go(level + 1);
    } else if (ms > descent.ms * 0.93) {
      settled = true;
      go(descent.level);
    }
  }

  /** Call once per frame with the time since the last one. */
  function frame(ms: number): void {
    if (settled || ms > STALL_MS) return;
    if (skip > 0) { skip--; return; }
    sum += ms;
    if (++n < WINDOW) return;
    const average = sum / n;
    sum = n = 0;
    judge(average);
  }

  return { frame, get level() { return level; } };
}
