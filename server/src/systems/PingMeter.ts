/**
 * Round-trip time of one client, measured by the server: it sends a numbered probe now and then
 * and times the answer. The client never states a time, so it can't claim one; all it can do is
 * answer late, and whoever uses the figure caps it (BALANCE.melee.maxPingTicks).
 */
export class PingMeter {
  private nextId = 1;
  private nextAt = 0;
  /** Probes not answered yet: id -> when sent (ms). */
  private readonly waiting = new Map<number, number>();
  /** The last few round trips (ms), oldest first. */
  private readonly samples: number[] = [];

  /** The id of a probe to send now, or null if none is due. */
  probe(now: number): number | null {
    if (now < this.nextAt) return null;
    this.nextAt = now + PROBE_EVERY_MS;
    // Lost with a dropped connection, or never answered: forget the oldest.
    if (this.waiting.size >= MAX_WAITING) this.waiting.delete(this.waiting.keys().next().value!);
    this.waiting.set(this.nextId, now);
    return this.nextId++;
  }

  /** The client's answer (untrusted). Anything but the id of a probe still waiting is ignored. */
  answer(raw: unknown, now: number): void {
    if (typeof raw !== "number") return;
    const sent = this.waiting.get(raw);
    if (sent === undefined) return;
    this.waiting.delete(raw);
    this.samples.push(now - sent);
    if (this.samples.length > KEEP) this.samples.shift();
  }

  /** The best of the last few round trips (ms): one slow answer doesn't count. 0 until the first. */
  get ms(): number {
    return this.samples.length === 0 ? 0 : Math.min(...this.samples);
  }

  /** The connection was replaced: measure afresh. */
  reset(): void {
    this.waiting.clear();
    this.samples.length = 0;
    this.nextAt = 0;
  }
}

const PROBE_EVERY_MS = 500;
const KEEP = 6;
const MAX_WAITING = 8;
