import { FIXED_DT_MS, INTERPOLATION_DELAY_MS } from "@niddynight/shared";

/** Max rate at which the render clock may speed up/slow down to converge (5% time warp). */
const MAX_SLEW = 0.05;
/** Offset errors larger than this (ms) are snapped rather than slewed. */
const SNAP_THRESHOLD_MS = 250;

/**
 * Maps local time onto the server's simulation timeline (tick * dt).
 *
 * Every state patch carries the server tick, giving a sample of
 * (serverTime - localTime). Those samples are noisy (network jitter, bursty
 * delivery when the browser is busy), so:
 *  1. `target` filters the samples (fast toward lower-latency samples, slow toward late ones);
 *  2. the offset actually used for rendering slews toward `target` at most 5%
 *     faster/slower than real time, so remote players never visibly speed up or
 *     jump when the estimate changes. Large errors (tab was backgrounded,
 *     reconnect) snap instead.
 */
export class ServerClock {
  private target = 0;
  private offset = 0;
  private lastRenderNow = 0;
  private initialised = false;

  onServerTick(tick: number, localNow: number): void {
    const sample = tick * FIXED_DT_MS - localNow;
    if (!this.initialised || Math.abs(sample - this.target) > SNAP_THRESHOLD_MS) {
      this.target = this.offset = sample;
      this.initialised = true;
      return;
    }
    const k = sample > this.target ? 0.2 : 0.02;
    this.target += (sample - this.target) * k;
  }

  /** Server time to render remote players at. Call once per frame. */
  renderTime(localNow: number): number {
    const dt = Math.max(0, localNow - this.lastRenderNow);
    this.lastRenderNow = localNow;
    const diff = this.target - this.offset;
    if (Math.abs(diff) > SNAP_THRESHOLD_MS) {
      this.offset = this.target;
    } else {
      const maxStep = dt * MAX_SLEW;
      this.offset += Math.max(-maxStep, Math.min(maxStep, diff));
    }
    return localNow + this.offset - INTERPOLATION_DELAY_MS;
  }

  reset(): void {
    this.initialised = false;
  }
}
