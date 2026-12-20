/** How far along a milker is: seconds since they sat down, and since they lifted the bucket (0: not yet). */
export interface MilkPose { t: number; drinkT: number }

/** The bucket (m): radius at the rim, height. */
export const BUCKET = { radius: 0.15, height: 0.26 };
/** Where the near teats are from the stool: ahead, up, and to each side. */
export const TEAT = { ahead: 0.46, y: 0.44, side: 0.085 };
/** Hands start once seated (s), then pull in turn, one squirt each (s). */
const FIRST = 1;
const PULL = 0.58;
/** Into drinking (s): the bucket is at the mouth, and starts coming down again. */
const LIFTED = 0.6;
const LOWER = 1.75;
/** Swallows, then a breath. */
export const GULPS = [0.85, 1.2, 1.55, 1.85];

const ease = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };

/** Squirts so far. */
export function squirts(t: number): number {
  return t < FIRST ? 0 : Math.floor((t - FIRST) / PULL) + 1;
}

/** Which hand is pulling (0 left, 1 right) and how hard, 0..1. */
export function pull(p: MilkPose): { hand: number; k: number } {
  if (p.t < FIRST || p.drinkT > 0) return { hand: 0, k: 0 };
  const n = (p.t - FIRST) / PULL;
  return { hand: Math.floor(n) % 2, k: Math.sin(Math.PI * Math.min(1, (n % 1) * 1.3)) };
}

/** The bucket's foot from the stool (up, ahead), how far it is raised (0..1) and tipped toward the mouth (rad). */
export function bucketPose(p: MilkPose): { y: number; ahead: number; up: number; tip: number } {
  const down = ease((p.drinkT - LOWER) / 0.4), up = ease(p.drinkT / LIFTED) * (1 - down);
  const tip = ease((p.drinkT - LIFTED + 0.1) / 0.4) * (1 - down) * (0.75 + 0.45 * Math.min(1, p.drinkT / LOWER));
  return { y: 0.02 + 0.74 * up, ahead: TEAT.ahead - 0.04 * up, up, tip };
}
