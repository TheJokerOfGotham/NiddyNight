import type RAPIER from "@dimforge/rapier3d-compat";
import {
  FIXED_DT,
  HUMAN_FORM,
  copyMoveState,
  createFormCollider,
  createMoveState,
  createPhysicsWorld,
  findTransformTarget,
  formFor,
  moveParams,
  TRUCK,
  TractorCollider,
  setColliderForm,
  stepMovement,
  addPush,
  applyBlock,
  applyPush,
  blockPush,
  blockedByAnimals,
  capPush,
  pushBodyAt,
  type PushBody,
  FARM_MAP,
  PropColliders,
  STAMINA,
  DoorColliders,
  type FormSpec,
  type MoveInput,
  type MoveState,
  type NetBody,
  type Role,
  type NetProp,
  type PhysicsWorld,
} from "@niddynight/shared";
import { clientConfig } from "../core/config.js";

/** What prediction needs from the server: our body, plus our role and teleport counter. */
/** `carrying`: our team details' flag (a hunter carrying someone). `quick`: testing branch, the room's "Short timers" switch (the hunter's slam cooldown). */
export type LocalSource = NetBody & { role: Role; spawnSeq: number; carrying?: boolean; quick?: boolean };

interface PendingInput {
  seq: number;
  input: MoveInput;
  /** The body push predicted after this input (BALANCE.bodyPush), repeated on replay. */
  pushX: number;
  pushZ: number;
  /** Likewise the way back out of an animal we ran into. */
  blockX: number;
  blockZ: number;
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
 *
 * Form (human or a prop copy) is server-confirmed, not predicted: a transform
 * takes effect locally when the server's state says so, at which point we
 * adopt the prop's collider and movement tuning and replay from the server
 * state. The prediction world contains every original prop's collider, so
 * predicted collisions with props match the server's.
 */
export class LocalPlayer {
  readonly phys: PhysicsWorld;
  readonly props: PropColliders;
  /** Door leaves (open or closed as the server says), so prediction collides with them too. */
  readonly doors: DoorColliders;
  /** The parked tractor (a solid box), or nothing while someone drives it. */
  readonly tractor: TractorCollider;
  /** The broken pickup, likewise. */
  readonly truck: TractorCollider;
  /** Public for the testing branch's collision outlines (CollisionDebug). */
  readonly collider: RAPIER.Collider;
  /** Predicted state after the latest tick. */
  readonly state: MoveState;
  /** State before the latest tick, for render interpolation between ticks. */
  private readonly prev: MoveState;
  private pending: PendingInput[] = [];
  /** The server's body flag: down (crawling) or carried. */
  private downed = false;
  private carrying = false;
  /** On a horse (its index + 1, else 0): the server holds our body; inputs are still numbered and sent. */
  riding = 0;
  /** Milking a cow (its index + 1, else 0): held the same way. */
  milking = 0;
  private nextSeq = 1;
  private lastAck = 0;
  /** Render-only correction offset (metres). */
  private readonly offset = { x: 0, y: 0, z: 0 };
  private _form: FormSpec;
  private spawnSeq: number;

  /** Debug stats. */
  lastCorrection = 0;
  maxCorrection = 0;
  corrections = 0;

  constructor(spawn: LocalSource) {
    this.phys = createPhysicsWorld(FARM_MAP);
    this.props = new PropColliders(this.phys, FARM_MAP.props);
    this.doors = new DoorColliders(this.phys, FARM_MAP.interactives.doors);
    this.tractor = new TractorCollider(this.phys);
    this.truck = new TractorCollider(this.phys, TRUCK.boxes);
    this.state = copyMoveState(spawn, createMoveState());
    this.prev = copyMoveState(spawn, createMoveState());
    this._form = formFor(FARM_MAP.props, spawn.prop, spawn.role, spawn.driving ?? false, spawn.quick ?? false, spawn.truck ?? false);
    this.spawnSeq = spawn.spawnSeq;
    this.downed = spawn.downed ?? false;
    this.carrying = spawn.carrying ?? false;
    this.collider = createFormCollider(this.phys, this._form, spawn.x, spawn.y, spawn.z);
  }

  get form(): FormSpec {
    return this._form;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Seq the next predicted input will get. */
  get upcomingSeq(): number {
    return this.nextSeq;
  }

  /** Mirrors one original prop's networked resting pose into the prediction world. */
  syncProp(id: number, p: NetProp): void {
    this.props.setRest(id, p);
  }

  /**
   * The prop a click would transform into right now, judged exactly like the
   * server will judge it: from the latest simulated state (the position the
   * server will have when it applies the click) and the given view direction.
   */
  transformTarget(yaw: number, pitch: number): number | null {
    const t = findTransformTarget(this.phys, this.props, this._form, this.state, yaw, pitch);
    return t ? t.prop : null;
  }

  /**
   * The other bodies we may be pushed by (BALANCE.bodyPush), where they are drawn;
   * the session refills the first `obstacleCount` each frame. `pushable` is false
   * whenever the server wouldn't push us (down, carried, driving, in the lineup...).
   */
  readonly obstacles: PushBody[] = [];
  obstacleCount = 0;
  pushable = false;
  /** The dog and the horses near us, likewise; they also stop a vehicle we drive (`blockable`). */
  readonly animals: PushBody[] = [];
  animalCount = 0;
  blockable = false;
  private readonly selfBody: PushBody = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };
  private readonly pushAcc = { x: 0, z: 0 };

  /** Runs one predicted tick and returns the sequence number assigned to the input. */
  predict(input: MoveInput): number {
    const seq = this.nextSeq++;
    const entry: PendingInput = { seq, input, pushX: 0, pushZ: 0, blockX: 0, blockZ: 0 };
    this.pending.push(entry);
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    copyMoveState(this.state, this.prev);
    if (this.riding || this.milking) return seq;
    stepMovement(this.phys, this.collider, this.state, input, FIXED_DT, moveParams(this._form, this.downed, this.carrying));
    // Our share of the push from anyone we now overlap (the server pushes both of us).
    if (this.pushable && this.obstacleCount > 0) {
      const self = pushBodyAt(this._form, this.state.x, this.state.y, this.state.z, this.selfBody, this.state);
      const acc = this.pushAcc;
      acc.x = acc.z = 0;
      for (let i = 0; i < this.obstacleCount; i++) addPush(self, this.obstacles[i]!, acc);
      if (acc.x !== 0 || acc.z !== 0) {
        capPush(acc);
        entry.pushX = acc.x;
        entry.pushZ = acc.z;
        applyPush(this.phys, this.collider, this.state, acc.x, acc.z, this._form.params);
      }
    }
    if (this.blockable && this.animalCount > 0 && blockedByAnimals(this._form, this.state)) {
      const s = this.state, acc = this.pushAcc;
      if (blockPush(pushBodyAt(this._form, s.x, s.y, s.z, this.selfBody, s), this.animals, this.animalCount, acc)) {
        entry.blockX = acc.x;
        entry.blockZ = acc.z;
        applyBlock(this.phys, this.collider, s, acc.x, acc.z, this._form.params);
      }
    }
    return seq;
  }

  /**
   * Called whenever a state patch arrives containing our authoritative player.
   * Returns true if the player's form changed (transform or return to normal).
   */
  reconcile(server: LocalSource): boolean {
    if (server.ack < this.lastAck) return false; // stale (should not happen over an ordered socket)
    this.lastAck = server.ack;

    // Drop inputs the server has already simulated.
    let i = 0;
    while (i < this.pending.length && this.pending[i]!.seq <= server.ack) i++;
    if (i > 0) this.pending = this.pending.slice(i);

    const next = formFor(FARM_MAP.props, server.prop, server.role, server.driving ?? false, server.quick ?? false, server.truck ?? false);
    const formChanged = next.key !== this._form.key;
    if (formChanged) {
      this._form = next;
      setColliderForm(this.collider, this._form);
    } else if (next.key === "hunter" && next.params !== this._form.params) {
      // Testing branch: Short timers switched; same body, other slam cooldown (not a transform).
      this._form = next;
    }
    // A server teleport (match start / back to the lobby) is a reset, like a form change.
    const teleported = server.spawnSeq !== this.spawnSeq;
    this.spawnSeq = server.spawnSeq;
    // Down (or carried): a downed survivor crawls, so prediction steps with the same parameters as the server.
    this.downed = server.downed ?? false;
    // Likewise a hunter carrying someone is slower (never kept: it is whatever this update says).
    this.carrying = server.carrying ?? false;
    const held = !!server.riding || !!server.milking, seated = held || this.riding > 0 || this.milking > 0;
    this.riding = server.riding ?? 0;
    this.milking = server.milking ?? 0;

    const beforeX = this.state.x, beforeY = this.state.y, beforeZ = this.state.z;

    // Rewind to authoritative state and replay unacknowledged inputs.
    this.state.x = server.x;
    this.state.y = server.y;
    this.state.z = server.z;
    this.state.vx = server.vx;
    this.state.vy = server.vy;
    this.state.vz = server.vz;
    this.state.grounded = server.grounded;
    this.state.heading = server.heading;
    this.state.tiltX = server.tiltX;
    this.state.tiltZ = server.tiltZ;
    this.state.tiltVX = server.tiltVX;
    this.state.tiltVZ = server.tiltVZ;
    this.state.skillCd = server.skillCd;
    this.state.skillTicks = server.skillTicks;
    this.state.stun = server.stun ?? 0;
    this.state.stamina = server.stamina ?? STAMINA.full;
    this.state.winded = server.winded ?? false;
    this.state.pose = server.pose ?? 0;
    this.state.poseTicks = server.poseTicks ?? 0;
    this.state.rollHeld = server.rollHeld ?? false;
    this.state.jumpHeld = server.jumpHeld ?? false;
    this.state.airJumped = server.airJumped ?? false;
    this.state.steer = server.steer ?? 0;
    if (!held) for (const p of this.pending) {
      stepMovement(this.phys, this.collider, this.state, p.input, FIXED_DT, moveParams(this._form, this.downed, this.carrying));
      if (p.pushX !== 0 || p.pushZ !== 0) applyPush(this.phys, this.collider, this.state, p.pushX, p.pushZ, this._form.params);
      if (p.blockX !== 0 || p.blockZ !== 0) applyBlock(this.phys, this.collider, this.state, p.blockX, p.blockZ, this._form.params);
    }

    if (formChanged || teleported) {
      // A form change moves the player to the prop (or out of it): not a misprediction.
      // The camera blends the jump (see GameSession); the body itself snaps.
      copyMoveState(this.state, this.prev);
      this.offset.x = this.offset.y = this.offset.z = 0;
      this.lastCorrection = 0;
      return true;
    }

    if (seated) {
      // Put on the horse or the milking stool, held there or thrown off: not mispredictions either (RiderView draws the way between).
      copyMoveState(this.state, this.prev);
      this.offset.x = this.offset.y = this.offset.z = 0;
      return false;
    }

    const dx = beforeX - this.state.x, dy = beforeY - this.state.y, dz = beforeZ - this.state.z;
    const err = Math.hypot(dx, dy, dz);
    this.lastCorrection = err;
    if (err < 1e-5) return false;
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
    return false;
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

  /** Tip (pitch/roll) to render, interpolated between the last two ticks. */
  renderTilt(alpha: number, out: { x: number; z: number }): void {
    out.x = this.prev.tiltX + (this.state.tiltX - this.prev.tiltX) * alpha;
    out.z = this.prev.tiltZ + (this.state.tiltZ - this.prev.tiltZ) * alpha;
  }

  /** Body heading to render, interpolated like the position. */
  renderHeading(alpha: number): number {
    let d = this.state.heading - this.prev.heading;
    if (d > Math.PI) d -= Math.PI * 2;
    else if (d < -Math.PI) d += Math.PI * 2;
    return this.prev.heading + d * alpha;
  }

  get isHuman(): boolean {
    return this._form === HUMAN_FORM;
  }

  dispose(): void {
    this.phys.dispose();
  }
}
