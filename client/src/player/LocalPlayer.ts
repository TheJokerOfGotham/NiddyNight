import type RAPIER from "@dimforge/rapier3d-compat";
import {
  FIXED_DT,
  copyMoveState,
  createMoveState,
  createPhysicsWorld,
  createPlayerCollider,
  stepMovement,
  TEST_LEVEL,
  type MoveInput,
  type MoveState,
  type NetPlayer,
  type PhysicsWorld,
} from "@niddynight/shared";
import { clientConfig } from "../core/config.js";

interface PendingInput {
  seq: number;
  input: MoveInput;
}

/** ~2 s of unacknowledged input. Beyond that we are badly out of sync anyway. */
const MAX_PENDING = 120;

/**
 * Client-side prediction + server reconciliation for the local player.
 *
 * Every sim tick we apply our own input immediately (no round-trip wait) and
 * remember it. When the server's authoritative state arrives, it says which
 * input it has processed up to (`ack`). We rewind to the server state, drop the
 * acknowledged inputs, and replay the rest using the same shared movement code.
 * If client and server agree, the replay lands exactly where we already were;
 * if not (e.g. the server dropped inputs), we converge on the server's answer.
 *
 * Visible corrections are smoothed: the difference between the old and new
 * predicted position becomes a render offset that decays over ~100 ms.
 */
export class LocalPlayer {
  private readonly phys: PhysicsWorld;
  private readonly collider: RAPIER.Collider;
  /** Predicted state after the latest tick. */
  readonly state: MoveState;
  /** State before the latest tick, for render interpolation between ticks. */
  private readonly prev: MoveState;
  private pending: PendingInput[] = [];
  private nextSeq = 1;
  private lastAck = 0;
  /** Render-only correction offset (metres). */
  private readonly offset = { x: 0, y: 0, z: 0 };

  /** Debug stats. */
  lastCorrection = 0;
  maxCorrection = 0;
  corrections = 0;

  constructor(spawn: MoveState) {
    this.phys = createPhysicsWorld(TEST_LEVEL);
    this.state = copyMoveState(spawn, createMoveState());
    this.prev = copyMoveState(spawn, createMoveState());
    this.collider = createPlayerCollider(this.phys, spawn.x, spawn.y, spawn.z);
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Runs one predicted tick and returns the sequence number assigned to the input. */
  predict(input: MoveInput): number {
    const seq = this.nextSeq++;
    this.pending.push({ seq, input });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    copyMoveState(this.state, this.prev);
    stepMovement(this.phys, this.collider, this.state, input, FIXED_DT);
    return seq;
  }

  /** Called whenever a state patch arrives containing our authoritative player. */
  reconcile(server: NetPlayer): void {
    if (server.ack < this.lastAck) return; // stale (should not happen over an ordered socket)
    this.lastAck = server.ack;

    // Drop inputs the server has already simulated.
    let i = 0;
    while (i < this.pending.length && this.pending[i]!.seq <= server.ack) i++;
    if (i > 0) this.pending = this.pending.slice(i);

    const beforeX = this.state.x, beforeY = this.state.y, beforeZ = this.state.z;

    // Rewind to authoritative state and replay unacknowledged inputs.
    this.state.x = server.x;
    this.state.y = server.y;
    this.state.z = server.z;
    this.state.vx = server.vx;
    this.state.vy = server.vy;
    this.state.vz = server.vz;
    this.state.grounded = server.grounded;
    for (const p of this.pending) stepMovement(this.phys, this.collider, this.state, p.input, FIXED_DT);

    const dx = beforeX - this.state.x, dy = beforeY - this.state.y, dz = beforeZ - this.state.z;
    const err = Math.hypot(dx, dy, dz);
    this.lastCorrection = err;
    if (err < 1e-5) return;
    // Sub-millimetre corrections (float rounding while resting on the ground) are
    // applied silently but not counted as mispredictions in the debug stats.
    if (err > 1e-3) this.corrections++;
    this.maxCorrection = Math.max(this.maxCorrection, err);
    // Shift the interpolation baseline by the same correction so the lerp stays continuous.
    this.prev.x -= dx;
    this.prev.y -= dy;
    this.prev.z -= dz;
    if (err > clientConfig.snapCorrectionDistance) {
      // Teleport-sized error: snap rather than slide through walls.
      this.offset.x = this.offset.y = this.offset.z = 0;
    } else {
      this.offset.x += dx;
      this.offset.y += dy;
      this.offset.z += dz;
    }
  }

  /**
   * Position to render this frame: interpolated between the last two ticks
   * (alpha = fraction of the next tick elapsed) plus the decaying correction offset.
   */
  renderPosition(alpha: number, frameDt: number, out: { x: number; y: number; z: number }): void {
    const decay = Math.exp(-clientConfig.correctionDecayRate * frameDt);
    this.offset.x *= decay;
    this.offset.y *= decay;
    this.offset.z *= decay;
    out.x = this.prev.x + (this.state.x - this.prev.x) * alpha + this.offset.x;
    out.y = this.prev.y + (this.state.y - this.prev.y) * alpha + this.offset.y;
    out.z = this.prev.z + (this.state.z - this.prev.z) * alpha + this.offset.z;
  }

  dispose(): void {
    this.phys.dispose();
  }
}
