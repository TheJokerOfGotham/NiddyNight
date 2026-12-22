/**
 * One leg of a walking, trotting or galloping animal. `phase`: 0 is the middle of the swing forward;
 * `ground`: the part of a stride the foot stands. `swing` goes -1 (behind) to 1 (in front), and back
 * at an even speed while the foot stands, so it doesn't slide; `fold` lifts it on the way forward.
 */
export function gait(phase: number, ground: number): { swing: number; fold: number } {
  const turns = phase / (Math.PI * 2) + 0.5, t = turns - Math.floor(turns) - 0.5, half = (1 - ground) / 2;
  if (Math.abs(t) < half) {
    const a = (t / half) * (Math.PI / 2);
    return { swing: Math.sin(a), fold: Math.cos(a) };
  }
  return { swing: 1 - (2 * (t > 0 ? t - half : t + 1 - half)) / ground, fold: 0 };
}
