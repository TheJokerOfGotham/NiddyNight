import { FIXED_DT_MS, INTERPOLATION_DELAY_MS } from "@niddynight/shared";

/** Max rate at which the render clock may speed up/slow down to converge (5% time warp). */
const MAX_SLEW = 0.05;
/** Offset errors larger than this (ms) are snapped rather than slewed. */
const SNAP_THRESHOLD_MS = 250;
/**
 * A sample that is LATE by more than SNAP_THRESHOLD_MS snaps the clock only if samples stay that
 * late for this long (ms of local time). A busy main thread (a long frame, a contended GPU) holds
 * state messages and then handles a burst at once: every one of them looks late by the stall,
 * though the server's timeline hasn't moved. Snapping on those threw every remote player back
 * ~250 ms, then forward again. An EARLY sample can't come from a stall, so it still snaps at once.
 */
const LATE_SNAP_PERSIST_MS = 1000;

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
  /** Local time the current run of far-late samples began (-1: none). */
  private lateSince = -1;
  /** Times the clock snapped instead of slewing (debug / tests). */
  snaps = 0;

  onServerTick(tick: number, localNow: number): void {
    const sample = tick * FIXED_DT_MS - localNow;
    const err = sample - this.target;
    if (this.initialised && err < -SNAP_THRESHOLD_MS) {
      // Far late: a delivery stall unless it persists (then the timeline really moved).
      if (this.lateSince < 0) this.lateSince = localNow;
      if (localNow - this.lateSince < LATE_SNAP_PERSIST_MS) return;
    }
    if (!this.initialised || Math.abs(err) > SNAP_THRESHOLD_MS) {
      if (this.initialised) this.snaps++;
      this.target = this.offset = sample;
      this.initialised = true;
      this.lateSince = -1;
      return;
    }
    this.lateSince = -1;
    const k = sample > this.target ? 0.2 : 0.02;
    this.target += (sample - this.target) * k;
  }

  /** Server time to render remote players at. Call once per frame. */
  renderTime(localNow: number): number {
    const dt = Math.max(0, localNow - this.lastRenderNow);
    this.lastRenderNow = localNow;
    const diff = this.target - this.offset;
    if (Math.abs(diff) > SNAP_THRESHOLD_MS) {
      this.snaps++;
      this.offset = this.target;
    } else {
      const maxStep = dt * MAX_SLEW;
      this.offset += Math.max(-maxStep, Math.min(maxStep, diff));
    }
    return localNow + this.offset - INTERPOLATION_DELAY_MS;
  }

  reset(): void {
    this.initialised = false;
    this.lateSince = -1;
  }
}
