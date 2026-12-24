/**
 * A headless player for integration tests: joins through the real Colyseus SDK
 * and behaves like the browser client. It predicts its own movement with the
 * shared movement code, reconciles against the server's acknowledged state,
 * mirrors every prop's resting collider from the room state into its own
 * prediction world, and sends inputs 2 frames per message (~30 msg/s).
 * Transform requests ride on an input frame exactly like the real client's.
 */
import type { Room } from "@colyseus/sdk";
import type RAPIER from "@dimforge/rapier3d-compat";
import {
  Button, ClientMessage, FARM_MAP, FIXED_DT, HUMAN_FORM, NO_PROP, PLAYER_CENTER_HEIGHT, PropColliders, DoorColliders, ServerMessage, TRACTOR, TRUCK, TractorCollider,
  allowedButtons, insideRect, createFormCollider, createMoveState, createPhysicsWorld, encodeInputFrame, findTransformTarget, formFor, moveParams, propType, setColliderForm, stepMovement, viewOrigin,
  type AttackMessage, type DriveInput, type FormSpec, type HitMessage, type HurtMessage, type InputFrame, type MoveParams, type MoveState, type NetRoomState, type NoticeMessage, type PhysicsWorld,
  type Role, type RoundEventMessage, type SurvivorStatus, type ScanResultMessage, type SkillCheckMessage, type VoiceSignalIn,
} from "@niddynight/shared";

export type Waypoint = [number, number] | [number, number, number];
/** The prison (index and site) whose bars contain (x, z), if any. */
export function prisonAt(x: number, z: number): { index: number; site: (typeof FARM_MAP.round.prisons)[number] } | null {
  const index = FARM_MAP.round.prisons.findIndex((p) => insideRect(p.area, x, z));
  return index < 0 ? null : { index, site: FARM_MAP.round.prisons[index]! };
}
/** Two frames a message, as the real client. */
const TICK_MS = 1000 / 30;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Everything a client knows about a player: public facts, plus body / team details when it receives them. */
export type Seen = {
  name: string; colorIndex: number; connected: boolean; role: Role; alive: boolean; ready: boolean; spawnSeq: number; publicStatus: string; hunts: number; pick: string; mic: string;
  hasBody: boolean; hasTeam: boolean;
  x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: boolean; heading: number; tiltX: number; tiltZ: number; tiltVX: number; tiltVZ: number;
  skillCd: number; skillTicks: number; stun: number; pose: number; poseTicks: number; yaw: number; pitch: number; sprinting: boolean; ack: number; prop: number; scanTick: number; flags: number; downed: boolean; rollHeld: boolean; jumpHeld: boolean; airJumped: boolean; steer: number; driving: boolean; truck: boolean; riding: number; milking: number; drinking: boolean;
  health: number; status: string; captures: number; action: string; actionProgress: number; protectedUntil: number; abilityReadyTick: number; decoysLeft: number; propHealth: number; carrying: boolean; tractorUsed: boolean; tractorFuel: number; milkHealth: number; milked: boolean; milkProgress: number; downedTick: number; recoverTick: number;
};
const BODY_KEYS = ["x", "y", "z", "vx", "vy", "vz", "grounded", "heading", "tiltX", "tiltZ", "tiltVX", "tiltVZ", "skillCd", "skillTicks", "stun", "pose", "poseTicks", "yaw", "pitch", "sprinting", "ack", "prop", "scanTick", "flags", "downed", "rollHeld", "jumpHeld", "airJumped", "steer", "driving", "truck", "riding", "milking", "drinking"] as const;
const TEAM_KEYS = ["health", "status", "captures", "action", "actionProgress", "protectedUntil", "abilityReadyTick", "decoysLeft", "propHealth", "carrying", "tractorUsed", "tractorFuel", "milkHealth", "milked", "milkProgress", "downedTick", "recoverTick"] as const;
const PUBLIC_KEYS = ["name", "colorIndex", "connected", "role", "alive", "ready", "spawnSeq", "publicStatus", "hunts", "pick", "mic", "lineup"] as const;

/** What a client (room) receives about a player: public facts, plus body / team details when it receives them. */
export function seenIn(room: Room<any, NetRoomState>, id: string): Seen | undefined {
  const st = room.state as NetRoomState;
  const p = st.players?.get(id) as unknown as Record<string, unknown> | undefined;
  if (!p) return undefined;
  const b = st.bodies?.get(id) as unknown as Record<string, unknown> | undefined;
  const t = st.teams?.get(id) as unknown as Record<string, unknown> | undefined;
  const out: Record<string, unknown> = { hasBody: !!b, hasTeam: !!t };
  for (const k of PUBLIC_KEYS) out[k] = p[k];
  for (const k of BODY_KEYS) out[k] = b ? b[k] : undefined;
  for (const k of TEAM_KEYS) out[k] = t ? t[k] : undefined;
  return out as unknown as Seen;
}

export class NetBot {
  /**
   * Test oracle: every bot by session id. Tests use it to know where a player
   * really is (e.g. to put the hunter next to a disguised survivor), which a
   * real hunter client is deliberately never told.
   */
  static readonly registry = new Map<string, NetBot>();
  readonly phys: PhysicsWorld = createPhysicsWorld(FARM_MAP);
  readonly props = new PropColliders(this.phys, FARM_MAP.props);
  readonly doors = new DoorColliders(this.phys, FARM_MAP.interactives.doors);
  readonly tractor = new TractorCollider(this.phys);
  readonly truck = new TractorCollider(this.phys, TRUCK.boxes);
  /** Every message this client received, by type (leak checks). */
  readonly received: Array<{ type: string; msg: unknown }> = [];
  readonly scans: ScanResultMessage[] = [];
  /** Skill checks this bot received (only ever its own). */
  readonly skillChecks: SkillCheckMessage[] = [];
  /**
   * How the bot answers skill checks while holding E: "auto" lets go and presses
   * with the needle in the middle of the window (a good player); "early" presses
   * as soon as the needle moves (a miss); "hold" never lets go (runs out: a miss).
   */
  skillMode: "auto" | "early" | "hold" = "auto";
  private answered = -1;
  collider!: RAPIER.Collider;
  state: MoveState = createMoveState();
  form: FormSpec = HUMAN_FORM;
  seq = 0;
  checkpoints = 0;
  maxServerError = 0;
  corrections = 0;
  maxCorrection = 0;
  /** Input frames predicted since the previous state we reconciled with, at the largest correction: only these can have been predicted wrong. */
  maxCorrectionFrames = 0;
  /** Largest tip (pitch/roll) disagreement found when reconciling (rad). */
  maxTiltError = 0;
  readonly notices: NoticeMessage[] = [];
  readonly attacks: AttackMessage[] = [];
  readonly hurts: HurtMessage[] = [];
  readonly hits: HitMessage[] = [];
  readonly events: RoundEventMessage[] = [];
  /** Voice peer lists the server sent (latest last), relayed voice signals, and hunter-proximity levels. */
  readonly voicePeers: string[][] = [];
  readonly voiceSignals: VoiceSignalIn[] = [];
  readonly dread: number[] = [];
  /** Analog driving controls sent with every frame while set (a controller on the tractor). */
  drive: DriveInput | undefined;
  /** False: a client that keeps its ping to itself. */
  answersProbes = true;
  private spawnSeq = -1;
  private pending: Array<{ seq: number; buttons: number; yaw: number; pitch: number; drive?: DriveInput }> = [];
  private lastAck = 0;
  private readonly propCache: string[] = [];

  constructor(readonly name: string, readonly room: Room<any, NetRoomState>) {
    NetBot.registry.set(room.sessionId, this);
    room.onMessage(ServerMessage.Notice, (m: NoticeMessage) => { this.notices.push(m); if (m.code === "hunter_taken") this.picked = false; });
    room.onMessage(ServerMessage.Attack, (m: AttackMessage) => this.attacks.push(m));
    room.onMessage(ServerMessage.Hurt, (m: HurtMessage) => this.hurts.push(m));
    room.onMessage(ServerMessage.Hit, (m: HitMessage) => { this.hits.push(m); this.received.push({ type: ServerMessage.Hit, msg: m }); });
    room.onMessage(ServerMessage.Event, (m: RoundEventMessage) => this.events.push(m));
    room.onMessage(ServerMessage.Scan, (m: ScanResultMessage) => this.scans.push(m));
    room.onMessage(ServerMessage.SkillCheck, (m: SkillCheckMessage) => this.skillChecks.push(m));
    room.onMessage(ServerMessage.VoicePeers, (m: string[]) => this.voicePeers.push(m));
    room.onMessage(ServerMessage.VoiceSignal, (m: VoiceSignalIn) => this.voiceSignals.push(m));
    room.onMessage(ServerMessage.Dread, (m: number) => this.dread.push(m));
    room.onMessage(ServerMessage.Probe, (id: number) => { this.received.push({ type: ServerMessage.Probe, msg: id }); if (this.answersProbes) room.send(ClientMessage.ProbeReply, id); });
    room.onMessage("*", (type: string | number, msg: unknown) => this.received.push({ type: String(type), msg }));
  }

  /** Our own state as the server sends it to us (public + our body + our team). */
  get server(): Seen {
    return this.seen(this.room.sessionId)!;
  }

  /** What THIS client receives about a player (fields it doesn't receive are absent / NaN). */
  seen(id: string): Seen | undefined {
    return seenIn(this.room, id);
  }


  get id(): string {
    return this.room.sessionId;
  }

  async init(): Promise<void> {
    while (!this.room.state.players?.get(this.room.sessionId)) await sleep(20);
    const s = this.server;
    this.state = createMoveState(s.x, s.y, s.z);
    this.form = formFor(FARM_MAP.props, s.prop, s.role, !!s.driving, false, !!s.truck);
    this.spawnSeq = s.spawnSeq;
    this.collider = createFormCollider(this.phys, this.form, s.x, s.y, s.z);
    this.syncProps();
    // The server may already have simulated idle steps (landing from the spawn
    // height) before our first input: adopt that, then start counting.
    await this.settle(30);
    this.corrections = 0;
    this.maxCorrection = 0;
  }

  /** Same as GameSession.onState's prop pass: mirror resting colliders, then refresh queries. */
  private syncProps(): void {
    this.room.state.props.forEach((p, id) => {
      const key = `${p.x},${p.y},${p.z},${p.yaw}`; // yaw too: box colliders turn with it (as GameSession does)
      if (this.propCache[id] === key) return;
      this.propCache[id] = key;
      this.props.setRest(id, p);
    });
    this.props.refresh();
    this.room.state.doors?.forEach((d, i) => this.doors.set(i, d.open));
    this.doors.refresh();
    const st = this.room.state;
    this.tractor.set(st.tractorDriver ? null : { x: st.tractorX ?? TRACTOR.home.x, y: st.tractorY ?? TRACTOR.home.y, z: st.tractorZ ?? TRACTOR.home.z, heading: st.tractorHeading ?? TRACTOR.home.heading });
    this.truck.set(st.truckDriver ? null : { x: st.truckX ?? TRUCK.home.x, y: st.truckY ?? TRUCK.home.y, z: st.truckZ ?? TRUCK.home.z, heading: st.truckHeading ?? TRUCK.home.heading });
  }

  /** On a horse or at a cow: the server holds our body. */
  private riding = false;

  /** As LocalPlayer: a downed survivor crawls, a hunter carrying someone is slower. */
  private get params(): MoveParams {
    const s = this.server;
    return moveParams(this.form, s.downed ?? false, s.carrying ?? false);
  }

  /** Same algorithm as client/src/player/LocalPlayer.reconcile(). */
  private reconcile(): void {
    this.syncProps();
    const s = this.server;
    if (s.ack <= this.lastAck) return;
    const unconfirmed = this.seq - this.lastAck;
    this.lastAck = s.ack;
    this.pending = this.pending.filter((p) => p.seq > s.ack);
    const next = formFor(FARM_MAP.props, s.prop, s.role, !!s.driving, false, !!s.truck);
    const formChanged = next.key !== this.form.key || s.spawnSeq !== this.spawnSeq;
    this.spawnSeq = s.spawnSeq;
    if (next.key !== this.form.key) {
      this.form = next;
      setColliderForm(this.collider, this.form);
    }
    const before = { x: this.state.x, y: this.state.y, z: this.state.z, tiltX: this.state.tiltX, tiltZ: this.state.tiltZ };
    Object.assign(this.state, { x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz, grounded: s.grounded, heading: s.heading, tiltX: s.tiltX, tiltZ: s.tiltZ, tiltVX: s.tiltVX, tiltVZ: s.tiltVZ, skillCd: s.skillCd, skillTicks: s.skillTicks, stun: s.stun ?? 0, pose: s.pose ?? 0, poseTicks: s.poseTicks ?? 0, rollHeld: s.rollHeld ?? false, jumpHeld: s.jumpHeld ?? false, airJumped: s.airJumped ?? false, steer: s.steer ?? 0 });
    const held = !!s.riding || !!s.milking, seated = held || this.riding;
    this.riding = held;
    if (!this.riding) for (const p of this.pending) stepMovement(this.phys, this.collider, this.state, p, FIXED_DT, this.params);
    if (formChanged || seated) return; // moving into/out of a prop (or a server teleport) is not a misprediction
    this.maxTiltError = Math.max(this.maxTiltError, Math.abs(before.tiltX - this.state.tiltX), Math.abs(before.tiltZ - this.state.tiltZ));
    const err = Math.hypot(before.x - this.state.x, before.y - this.state.y, before.z - this.state.z);
    if (err > 1e-3) {
      this.corrections++;
      if (process.env.DEBUG_CORRECTIONS) console.log(`      [${this.name}] correction ${(err * 1000).toFixed(1)} mm at ack ${s.ack} (pending ${this.pending.length}, form ${this.form.prop}) predicted (${before.x.toFixed(3)}, ${before.y.toFixed(3)}, ${before.z.toFixed(3)}) -> (${this.state.x.toFixed(3)}, ${this.state.y.toFixed(3)}, ${this.state.z.toFixed(3)})`);
    }
    if (err > this.maxCorrection) {
      this.maxCorrection = err;
      this.maxCorrectionFrames = unconfirmed;
    }
  }

  /**
   * One network tick: two predicted sim steps, sent as one message (like the
   * real client). `target` makes the first frame a transform request.
   * `raw` overrides the first frame entirely (malformed-input tests).
   */
  async tick(buttons: number, yaw: number, pitch = 0, target?: number, raw?: unknown[]): Promise<void> {
    this.reconcile();
    if (this.dropRate > 0 && Math.random() < this.dropRate) {
      // Simulated loss: this message never reaches the server (its frames are lost, not delayed).
      this.dropped++;
      for (let k = 0; k < 2; k++) this.seq++;
      await this.beat();
      return;
    }
    // The same role/state rules as the server and the browser client (held hunter, downed survivor).
    const s = this.server;
    buttons &= allowedButtons(s.role as Role, s.status as SurvivorStatus, this.room.state.phase, s.carrying ?? false);
    const frames: unknown[] = [];
    for (let k = 0; k < 2; k++) {
      let b = k === 0 ? buttons : buttons & ~Button.Attack; // a swing is one frame
      b = this.answerSkillCheck(b, this.seq + 1);
      if (!this.riding) stepMovement(this.phys, this.collider, this.state, { buttons: b, yaw, pitch, drive: this.drive }, FIXED_DT, this.params);
      const seq = ++this.seq;
      const frame: InputFrame = k === 0 && target !== undefined ? [seq, b, yaw, pitch, target] : encodeInputFrame(seq, { buttons: b, yaw, pitch, drive: this.drive });
      frames.push(k === 0 && raw ? [seq, ...raw] : frame);
      this.pending.push({ seq, buttons: b, yaw, pitch, drive: this.drive });
    }
    this.room.send(ClientMessage.Input, frames);
    await this.beat();
  }

  /**
   * Until the next network tick is due. Paced by the clock, not by a fixed sleep: Windows' timer oversleeps
   * 33 ms by about 14, and a bot that sends late moves and works slower than a player does.
   */
  private async beat(): Promise<void> {
    const now = performance.now();
    this.due += TICK_MS;
    if (this.due < now - TICK_MS) this.due = now + TICK_MS; // it has been standing still: a fresh start, no burst
    await sleep(Math.max(1, this.due - now));
  }
  private due = 0;

  /** While holding E through a running skill check, release and press at the right frame (per `skillMode`). */
  private answerSkillCheck(b: number, seq: number): number {
    const c = this.skillChecks[this.skillChecks.length - 1];
    if (!c || c.id === this.answered || (b & Button.Interact) === 0 || this.skillMode === "hold") return b;
    // Like the real client: a check ends with the repair (interrupted, moved away, reconnected).
    if (this.server.action !== "objective") return b;
    const resolved = this.events.some((e) => (e.kind === "skill_ok" || e.kind === "skill_miss") && e.check === c.id);
    if (resolved) return b;
    const pos = (seq - c.startSeq - c.leadFrames) / c.travelFrames;
    if (pos > 1.3) return b; // long gone (resolved as a miss)
    const target = this.skillMode === "early" ? 0.02 : c.windowStart + c.windowSize / 2;
    if (pos < target) return b & ~Button.Interact; // let go and wait for the needle
    this.answered = c.id; // this frame presses (E was released the frame before)
    return b;
  }

  /** Fraction of input messages to drop (simulated packet loss), and how many were dropped. */
  dropRate = 0;
  dropped = 0;

  /** Holds E (and optionally looks somewhere) for `ticks` network ticks (2 frames each). */
  async hold(ticks: number, yaw = 0, pitch = 0): Promise<void> {
    for (let i = 0; i < ticks; i++) await this.tick(Button.Interact, yaw, pitch);
  }

  /**
   * Lobby: tell the server we're (not) ready. A bot that hasn't picked a role
   * yet picks Survivor first (Ready needs a pick; scripted tests that care
   * about roles pick explicitly, and the `preferHunter` join option picks Hunter).
   */
  setReady(ready: boolean): void {
    if (ready && !this.picked && (this.room.state.players.get(this.id)?.pick ?? "") === "") this.pickRole("survivor");
    this.room.send(ClientMessage.Ready, ready);
  }

  /** We asked for a role and weren't refused (the state that says so may still be on its way). */
  private picked = false;

  /** Lobby: ask for a role. */
  pickRole(role: "survivor" | "hunter"): void {
    this.picked = true;
    this.room.send(ClientMessage.PickRole, role);
  }

  /** Hunter: swing with this view (one frame with the Attack button). */
  async swing(yaw: number, pitch: number): Promise<void> {
    await this.tick(Button.Attack, yaw, pitch);
  }

  /**
   * View from our eye to the middle of another player's body. Uses what we
   * receive if we can see them, else the test oracle (that player's own view
   * of itself): a hunter is never sent a disguised survivor's position.
   */
  aimAtPlayer(id: string): { yaw: number; pitch: number } {
    const mine = this.seen(id);
    const p = mine?.hasBody ? mine : NetBot.registry.get(id)!.server;
    const f = formFor(FARM_MAP.props, p.prop, p.role, !!p.driving, false, !!p.truck);
    const h = f.type ? f.type.collision.height : 1.8;
    const e = this.eye();
    const dx = p.x - e.x, dy = p.y + f.centerToBase + h / 2 - e.y, dz = p.z - e.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  }

  /** Keeps sending idle input until the server has simulated everything sent so far. */
  async settle(minTicks = 6): Promise<void> {
    for (let i = 0; i < minTicks; i++) await this.tick(0, 0);
    const target = this.seq;
    const t0 = Date.now();
    while (this.server.ack < target && Date.now() - t0 < 3000) await this.tick(0, 0);
    await this.tick(0, 0);
  }

  eye(): { x: number; y: number; z: number } {
    return { x: this.state.x, y: this.state.y + this.form.centerToEye, z: this.state.z };
  }

  /**
   * Yaw/pitch that put the centre of a prop's resting cylinder under the
   * crosshair. In third person the camera position depends on the view
   * direction, so this converges in a few passes.
   */
  aimAt(prop: number): { yaw: number; pitch: number } {
    const p = this.room.state.props.at(prop)!;
    const h = propType(FARM_MAP.props[prop]!.type).collision.height;
    let aim = { yaw: 0, pitch: 0 };
    let from = this.eye();
    for (let i = 0; i < 4; i++) {
      const dx = p.x - from.x, dy = p.y + h / 2 - from.y, dz = p.z - from.z;
      aim = { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
      from = viewOrigin(this.phys, this.form, this.state, aim.yaw, aim.pitch).camera;
    }
    return aim;
  }

  /** What the client's crosshair logic would let us click on with this view. */
  clickTarget(yaw: number, pitch: number): number | null {
    this.reconcile();
    return findTransformTarget(this.phys, this.props, this.form, this.state, yaw, pitch)?.prop ?? null;
  }

  /**
   * Sends a transform request for `prop` (aimed at it) and waits for the
   * outcome: the server switching our form, or a notice. `force` sends the
   * request even if our own crosshair logic says it is not clickable.
   */
  async transform(prop: number, opts: { force?: boolean; aim?: { yaw: number; pitch: number } } = {}): Promise<{ ok: boolean; code?: string; seq: number }> {
    const aim = opts.aim ?? this.aimAt(prop);
    if (!opts.force && this.clickTarget(aim.yaw, aim.pitch) !== prop) throw new Error(`${this.name}: prop ${prop} is not under the crosshair`);
    const before = this.notices.length;
    const seq = this.seq + 1;
    await this.tick(0, aim.yaw, aim.pitch, prop);
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      if (this.server.prop === prop && this.form.prop === prop) return { ok: true, seq };
      const n = this.notices.slice(before).find((m) => m.seq === seq);
      if (n) return { ok: false, code: n.code, seq };
      await this.tick(0, aim.yaw, aim.pitch);
    }
    return { ok: false, code: "timeout", seq };
  }

  /** Holds R until we are human again or the server refuses (first press is reported). */
  async revert(yaw = 0): Promise<{ ok: boolean; code?: string }> {
    const before = this.notices.length;
    const t0 = Date.now();
    while (Date.now() - t0 < 3000) {
      await this.tick(Button.Revert, yaw);
      if (this.server.prop === NO_PROP && this.form.prop === NO_PROP) {
        await this.settle();
        return { ok: true };
      }
      const n = this.notices.slice(before)[0];
      if (n) {
        await this.tick(0, yaw);
        return { ok: false, code: n.code };
      }
    }
    return { ok: false, code: "timeout" };
  }

  /** Walks to each waypoint; at [x, z, floorY] checkpoints verifies the SERVER's position. */
  async walk(points: Waypoint[], buttons = Button.Forward): Promise<string | null> {
    for (const p of points) {
      let best = Infinity, sinceBest = 0;
      for (;;) {
        const dx = p[0] - this.state.x, dz = p[1] - this.state.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.3) break;
        if (d < best - 0.01) { best = d; sinceBest = 0; } else if (++sinceBest > 45) return `stuck at (${this.state.x.toFixed(2)}, ${this.state.z.toFixed(2)}) heading to (${p[0]}, ${p[1]})`;
        await this.tick(buttons, Math.atan2(-dx, -dz));
      }
      if (p.length === 3) {
        // Keep sending idle input (never go silent) until the server has simulated
        // everything up to the checkpoint, then judge by the SERVER's position.
        await this.settle(10);
        const s = this.server;
        const want = p[2] + PLAYER_CENTER_HEIGHT;
        if (Math.abs(s.y - want) > 0.1) return `at (${p[0]}, ${p[1]}) expected y≈${want.toFixed(2)}, server has ${s.y.toFixed(2)}`;
        if (Math.hypot(s.x - p[0], s.z - p[1]) > 0.6) return `server position (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) not at checkpoint (${p[0]}, ${p[1]})`;
        const err = Math.hypot(s.x - this.state.x, s.y - this.state.y, s.z - this.state.z);
        this.maxServerError = Math.max(this.maxServerError, err);
        if (err > 0.05) return `server disagrees at (${p[0]}, ${p[1]}): server (${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)}), predicted (${this.state.x.toFixed(2)}, ${this.state.y.toFixed(2)}, ${this.state.z.toFixed(2)})`;
        this.checkpoints++;
      }
    }
    // Come to a full stop (acknowledged by the server) before possibly going quiet:
    // a silent client that is still moving gets server-side idle steps it never predicted.
    await this.settle(4);
    return null;
  }
}
