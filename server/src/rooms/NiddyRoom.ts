import { Room, type Client, CloseCode } from "@colyseus/core";
import {
  ClientMessage,
  FIXED_DT,
  MAX_PLAYERS,
  PATCH_RATE_MS,
  PLAYER_COLORS,
  RECONNECT_GRACE_SECONDS,
  SIM_HZ,
  isSprinting,
  parseInputMessage,
  sanitizePlayerName,
  type JoinOptions,
  type MoveState,
} from "@niddynight/shared";
import { PlayerBodies } from "../physics/PlayerBodies.js";
import { NiddyRoomState, PlayerState } from "../schemas/RoomState.js";
import { InputQueue } from "../systems/InputQueue.js";
import { allocateRoomCode, releaseRoomCode } from "../systems/roomCodes.js";

/** Max buffered input frames per player (~0.5 s at 60 Hz). */
const MAX_QUEUED_INPUTS = 30;
/** Max extra steps a backlogged client may catch up in bursts (~100 ms). */
const MAX_CATCHUP_BUDGET = 6;
/**
 * We keep about this many frames buffered before draining extra per tick.
 * 2 frames arrive per message, so 2 absorbs normal arrival jitter without
 * adding latency.
 */
const TARGET_BUFFERED_INPUTS = 2;
/**
 * After this many ticks without input, simulate idle steps so a silent client
 * (backgrounded tab, frozen browser) still falls and comes to rest.
 * 15 ticks = 250 ms, matching the client's own catch-up cap (MAX_FRAME_DT):
 * any shorter hitch is fully covered by the inputs the client sends once it
 * resumes, so idling earlier would only cause mispredictions.
 */
const STARVATION_TICKS = 15;
/** Malformed messages tolerated before the client is disconnected. */
const MAX_VIOLATIONS = 20;

interface PlayerRuntime {
  queue: InputQueue;
  violations: number;
}

export class NiddyRoom extends Room<{ state: NiddyRoomState }> {
  private bodies!: PlayerBodies;
  private readonly runtime = new Map<string, PlayerRuntime>();
  private code = "";

  override onCreate(): void {
    // The room code IS the room id, so joining by code is just joinById().
    this.code = allocateRoomCode();
    this.roomId = this.code;

    this.maxClients = MAX_PLAYERS;
    this.patchRate = PATCH_RATE_MS;
    // Normal traffic is ~30 msgs/s; anything far above that is abuse.
    this.maxMessagesPerSecond = 120;
    this.state = new NiddyRoomState();
    this.bodies = new PlayerBodies();

    // Private rooms are not listed for matchmaking but can be joined by id (code).
    void this.setPrivate(true);

    this.onMessage(ClientMessage.Input, (client: Client, raw: unknown) => this.handleInput(client, raw));

    // Framework-owned accumulator: runs tick() a whole number of times per frame
    // with a constant dt, which is what client prediction assumes.
    this.setFixedTimestep(() => this.tick(), SIM_HZ);

    console.log(`[room ${this.code}] created`);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    const colorIndex = this.lowestFreeColorIndex();
    const name = sanitizePlayerName(options?.name, `Player ${colorIndex + 1}`);
    const move = this.bodies.spawn(client.sessionId, colorIndex);

    const player = new PlayerState();
    player.name = name;
    player.colorIndex = colorIndex;
    player.connected = true;
    this.writeMove(player, move);
    this.state.players.set(client.sessionId, player);

    this.runtime.set(client.sessionId, {
      queue: new InputQueue(MAX_QUEUED_INPUTS, MAX_CATCHUP_BUDGET),
      violations: 0,
    });

    console.log(`[room ${this.code}] ${name} (${client.sessionId}) joined, ${this.clients.length}/${MAX_PLAYERS}`);
  }

  /** Non-consented disconnect (tab crash, network loss): hold the slot for a while. */
  override onDrop(client: Client, code?: number): void {
    const player = this.state.players.get(client.sessionId);
    if (player) player.connected = false;
    console.log(`[room ${this.code}] ${client.sessionId} dropped (code ${code}), holding slot ${RECONNECT_GRACE_SECONDS}s`);
    // If this times out, Colyseus calls onLeave() for us.
    this.allowReconnection(client, RECONNECT_GRACE_SECONDS);
  }

  override onReconnect(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) player.connected = true;
    console.log(`[room ${this.code}] ${client.sessionId} reconnected`);
  }

  /** Final removal: consented leave, or reconnection window expired. */
  override onLeave(client: Client, code?: number): void {
    const q = this.runtime.get(client.sessionId)?.queue;
    if (q) console.log(`[room ${this.code}] ${client.sessionId} input stats: idle steps ${q.idleSteps}, dropped frames ${q.droppedFrames}`);
    this.state.players.delete(client.sessionId);
    this.runtime.delete(client.sessionId);
    this.bodies.despawn(client.sessionId);
    console.log(`[room ${this.code}] ${client.sessionId} left (code ${code}), ${this.state.players.size} remaining`);
  }

  override onDispose(): void {
    releaseRoomCode(this.code);
    this.bodies.dispose();
    console.log(`[room ${this.code}] disposed`);
  }

  private handleInput(client: Client, raw: unknown): void {
    const rt = this.runtime.get(client.sessionId);
    if (!rt) return;
    const frames = parseInputMessage(raw);
    if (!frames) {
      rt.violations++;
      if (rt.violations > MAX_VIOLATIONS) {
        console.warn(`[room ${this.code}] ${client.sessionId} kicked: repeated malformed input`);
        client.leave(CloseCode.WITH_ERROR, "malformed input");
      }
      return;
    }
    rt.queue.push(frames);
  }

  private tick(): void {
    this.state.tick++;

    for (const [id, rt] of this.runtime) {
      const player = this.state.players.get(id);
      if (!player || !player.connected) continue; // frozen while awaiting reconnection

      const q = rt.queue;
      q.beginTick();

      let move: MoveState | undefined;
      let frame = q.take();
      if (frame) {
        move = this.bodies.step(id, frame.input, FIXED_DT);
        // Drain a backlog (bursty arrival) a little faster, bounded by the budget.
        while (q.pending > TARGET_BUFFERED_INPUTS && (frame = q.take())) {
          move = this.bodies.step(id, frame.input, FIXED_DT);
        }
      } else {
        q.starvedTicks++;
        // A silent client (backgrounded tab, stalled connection) still falls
        // and decelerates. Jump is cleared so a held jump cannot repeat.
        if (q.starvedTicks > STARVATION_TICKS && q.spendIdle()) {
          const idle = { buttons: 0, yaw: q.lastInput.yaw, pitch: q.lastInput.pitch };
          move = this.bodies.step(id, idle, FIXED_DT);
        }
      }

      if (move) this.writeMove(player, move);
      player.yaw = q.lastInput.yaw;
      player.pitch = q.lastInput.pitch;
      player.sprinting = isSprinting(q.lastInput) && q.starvedTicks <= STARVATION_TICKS;
      player.ack = q.lastProcessedSeq;
    }
  }

  private writeMove(player: PlayerState, m: MoveState): void {
    player.x = m.x;
    player.y = m.y;
    player.z = m.z;
    player.vx = m.vx;
    player.vy = m.vy;
    player.vz = m.vz;
    player.grounded = m.grounded;
  }

  private lowestFreeColorIndex(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.colorIndex));
    for (let i = 0; i < PLAYER_COLORS.length; i++) if (!used.has(i)) return i;
    return 0;
  }
}
