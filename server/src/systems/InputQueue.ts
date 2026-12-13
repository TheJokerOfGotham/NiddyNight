import type { MoveInput, ParsedFrame } from "@niddynight/shared";

/**
 * Per-player buffer of client input frames, consumed one per server tick.
 *
 * Anti-speedhack: the server simulates at most one input per tick on average.
 * A small "catch-up budget" lets a client whose packets arrived in a burst
 * (network jitter, a background tab) drain a short backlog faster, but the
 * budget refills at exactly one step per tick, so a client cannot sustain
 * more than SIM_HZ movement steps per second no matter how many inputs it sends.
 */
export class InputQueue {
  /** Highest seq accepted into the queue (dedupe / out-of-order guard). */
  private lastReceivedSeq = -1;
  /** Highest seq actually simulated; sent back to the client as `ack`. */
  lastProcessedSeq = 0;
  private readonly frames: ParsedFrame[] = [];
  private budget = 0;
  /** Ticks since we last had a real input to simulate. */
  starvedTicks = 0;
  /** Diagnostics: idle steps simulated and frames dropped due to overflow. */
  idleSteps = 0;
  droppedFrames = 0;
  /** Last simulated input, reused (minus jump) when the client goes quiet. */
  lastInput: MoveInput = { buttons: 0, yaw: 0, pitch: 0 };

  constructor(
    private readonly maxQueued: number,
    private readonly maxBudget: number,
  ) {}

  /** Adds validated frames. Returns how many were rejected as duplicates/out-of-order. */
  push(frames: ParsedFrame[]): number {
    let rejected = 0;
    for (const f of frames) {
      if (f.seq <= this.lastReceivedSeq) {
        rejected++;
        continue;
      }
      this.lastReceivedSeq = f.seq;
      this.frames.push(f);
    }
    // Bound memory: if the client floods us, drop the oldest. The client's
    // prediction will be corrected by reconciliation.
    while (this.frames.length > this.maxQueued) {
      const dropped = this.frames.shift();
      if (dropped) this.lastProcessedSeq = dropped.seq;
      this.droppedFrames++;
    }
    return rejected;
  }

  /** Called once per server tick: grants one step of budget. */
  beginTick(): void {
    this.budget = Math.min(this.budget + 1, this.maxBudget);
  }

  /**
   * Takes the next frame if the budget allows. Callers loop on this to let a
   * backlogged client catch up (bounded by maxBudget).
   */
  take(): ParsedFrame | undefined {
    if (this.budget < 1 || this.frames.length === 0) return undefined;
    this.budget -= 1;
    const f = this.frames.shift()!;
    this.lastProcessedSeq = f.seq;
    this.lastInput = f.input;
    this.starvedTicks = 0;
    return f;
  }

  /** Spends budget for an idle (inputless) step so idle steps can't be stacked on top of real ones. */
  spendIdle(): boolean {
    if (this.budget < 1) return false;
    this.budget -= 1;
    this.idleSteps++;
    return true;
  }

  /** Drops queued frames (they belong to a body that was just teleported or is no longer simulated). */
  discardPending(): void {
    const last = this.frames[this.frames.length - 1];
    if (last) {
      this.lastProcessedSeq = last.seq;
      this.lastInput = last.input;
    }
    this.frames.length = 0;
  }

  get pending(): number {
    return this.frames.length;
  }
}
