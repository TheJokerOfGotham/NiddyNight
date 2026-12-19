export interface AnimalSnapshot { t: number; x: number; y: number; z: number; heading: number; mode: number }

const MAX_SNAPSHOTS = 30;

/** An animal's recent server poses, sampled in the past between two of them, as remote players are. */
export class AnimalTrack {
  private readonly snapshots: AnimalSnapshot[] = [];

  clear(): void {
    this.snapshots.length = 0;
  }

  push(t: number, a: { x: number; y: number; z: number; heading: number; mode: number }): void {
    this.snapshots.push({ t, x: a.x, y: a.y, z: a.z, heading: a.heading, mode: a.mode });
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
  }

  /** The newest pose the server sent (null: none). */
  get latest(): AnimalSnapshot | null {
    return this.snapshots.at(-1) ?? null;
  }

  /** The pose at `renderTime` (server ms), written into `out`. False: nothing known. */
  sample(renderTime: number, out: AnimalSnapshot): boolean {
    const s = this.snapshots;
    if (s.length === 0) return false;
    while (s.length > 2 && s[1]!.t <= renderTime) s.shift();
    const a = s[0]!, b = s[1] ?? a;
    const k = b.t > a.t ? Math.max(0, Math.min(1, (renderTime - a.t) / (b.t - a.t))) : 1;
    out.t = renderTime;
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.z = a.z + (b.z - a.z) * k;
    out.heading = a.heading + Math.atan2(Math.sin(b.heading - a.heading), Math.cos(b.heading - a.heading)) * k;
    out.mode = k < 1 ? a.mode : b.mode;
    return true;
  }
}
