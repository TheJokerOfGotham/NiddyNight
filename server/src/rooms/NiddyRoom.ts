import { Room, type Client, CloseCode } from "@colyseus/core";
import { StateView } from "@colyseus/schema";
import type RAPIER from "@dimforge/rapier3d-compat";
import { randomBytes } from "node:crypto";
import {
  BALANCE,
  DOG,
  COWS,
  HORSES,
  cowInReach,
  cowStool,
  cowTrough,
  dogBody,
  horseBody,
  horsePoint,
  type PushBody,
  doorLeafBox,
  propType,
  PLAYER_CENTER_HEIGHT,
  propLayoutSteps,
  type LayoutResult,
  Button,
  DEFAULT_TIMING,
  FAST_TEST_TIMING,
  allowedButtons,
  findFreeSpot,
  ClientMessage,
  FIXED_DT,
  FIXED_DT_MS,
  HUMAN_FORM,
  carryPose,
  HUNTER_FORM,
  HUNTER_FORM_QUICK,
  TESTING_SHORT_TIMERS,
  type RoundTiming,
  NO_PROP,
  ServerMessage,
  MAX_PLAYERS,
  PATCH_RATE_MS,
  PLAYER_COLORS,
  RECONNECT_GRACE_SECONDS,
  SIM_HZ,
  isSprinting,
  canSprint,
  STAMINA,
  parseInputMessage,
  sanitizePlayerName,
  PROXIMITY,
  VOICE,
  dreadLevel,
  isMicState,
  isRolePick,
  parseVoiceSignal,
  type VoiceSignalIn,
  type VoiceConfigMessage,
  type JoinOptions,
  type AttackMessage,
  type HitMessage,
  type HurtMessage,
  type MoveState,
  type NoticeMessage,
  type ParsedFrame,
  type Role,
  type RoundEventMessage,
  type SurvivorStatus,
  type ScanResultMessage,
  type TractorPose,
} from "@niddynight/shared";
import { AbilitySystem, type DecoyRecord } from "../systems/AbilitySystem.js";
import { InteractionSystem } from "../systems/InteractionSystem.js";
import type { Combatant } from "../systems/CombatSystem.js";
import { HeadJumpSystem } from "../systems/HeadJumpSystem.js";
import { RoundSystem, type RoundEffects, type RoundInput, type RoundPlayer } from "../systems/RoundSystem.js";
import { config } from "../config.js";
import { iceServersFor, loadVoiceIceEnv } from "../voiceIce.js";

import { CombatSystem, applyKnockback } from "../systems/CombatSystem.js";
import { TractorSystem, type RideEnd } from "../systems/TractorSystem.js";
import { TruckSystem } from "../systems/TruckSystem.js";
import { CowSystem } from "../systems/CowSystem.js";
import { HorseSystem } from "../systems/HorseSystem.js";
import { DogSystem, type DogTarget } from "../systems/DogSystem.js";
import type { GroundObstacle } from "../systems/GroundAnimal.js";
import { MatchSystem, type MatchPlayer } from "../systems/MatchSystem.js";
import { SpawnSystem } from "../systems/SpawnSystem.js";
import { PlayerBodies } from "../physics/PlayerBodies.js";
import { BodyState, CowState, DeviceState, DogState, DoorState, EntityState, HorseState, LightState, NiddyRoomState, ObjectiveState, PlayerState, PrisonState, PropState, TeamState } from "../schemas/RoomState.js";
import { PlayerRecord } from "./PlayerRecord.js";
import { COW_KEYS, HORSE_KEYS, VisibilitySystem, type EntitySource } from "../systems/VisibilitySystem.js";
import { InputQueue } from "../systems/InputQueue.js";
import { PingMeter } from "../systems/PingMeter.js";
import { HealthRules, seenByHunter, takeDamage, type SeenHit } from "../systems/HealthSystem.js";
import { VoiceSystem } from "../systems/VoiceSystem.js";
import { PropActions } from "../systems/PropActions.js";
import { PropSystem, type ActionResult } from "../systems/PropSystem.js";
import { allocateRoomCode, releaseRoomCode } from "../systems/roomCodes.js";

/** Voice ICE servers (STUN / TURN) from the environment, read once. */
const voiceIce = loadVoiceIceEnv(process.env);

/** Max buffered input frames per player (~0.5 s at 60 Hz). */
/** Milestone 8: time budget per tick for computing the next prop layout during the countdown (ms). */
const LAYOUT_SLICE_MS = 1.0;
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
/** Swings are heard (and so broadcast) this far from the hunter even when out of sight. */
const ATTACK_HEARING_RADIUS = 25;

const BODY_FIELDS = ["x", "y", "z", "vx", "vy", "vz", "yaw", "pitch", "grounded", "sprinting", "ack", "prop", "heading", "tiltX", "tiltZ", "tiltVX", "tiltVZ", "skillCd", "skillTicks", "stun", "stamina", "winded", "pose", "poseTicks", "scanTick", "flags", "downed", "rollHeld", "jumpHeld", "airJumped", "steer", "driving", "truck", "riding", "milking", "drinking"] as const;

/** Assigns only when the value changed (keeps patches small). */
function set<T extends object, K extends keyof T>(o: T, k: K, v: T[K]): void {
  if (o[k] !== v) o[k] = v;
}

/** A random, never-reused key for an anonymous entity. */
function entityKey(): string {
  return randomBytes(6).toString("base64url");
}

/** Malformed messages tolerated before the client is disconnected. */
const MAX_VIOLATIONS = 20;

/** Log simulation cost every this many ticks (30 s at 60 Hz) while players are present. */
const TICK_STATS_INTERVAL = SIM_HZ * 30;

interface PlayerRuntime {
  client: Client;
  queue: InputQueue;
  violations: number;
  /** Buttons of the previous simulated frame (to report a refused revert once per key press). */
  prevButtons: number;
  /** E was pressed (rising edge) in a frame simulated this tick: a door / switch / device, unless a channel took it. */
  pressedInteract: boolean;
  /** Sequence number of the first frame simulated this tick that freshly pressed E (skill checks), else null. */
  pressedSeq: number | null;
  /** How long their messages take (measured during a round, for swings and head-jumps). */
  ping: PingMeter;
}

export class NiddyRoom extends Room<{ state: NiddyRoomState }> {
  private bodies!: PlayerBodies;
  private spawns!: SpawnSystem;
  private propSystem!: PropSystem;
  private combat!: CombatSystem;
  private propActions!: PropActions;
  private match!: MatchSystem;
  /** Testing branch: the room's timing before its switches (DEFAULT_TIMING, or the test hooks' fast timing). */
  private baseTiming: RoundTiming = DEFAULT_TIMING;
  private roundSys!: RoundSystem;
  private headJump!: HeadJumpSystem;
  private tractor!: TractorSystem;
  private truck!: TruckSystem;
  private readonly dog = new DogSystem();
  private readonly cows = COWS.map((_, i) => new CowSystem(i));
  private readonly horses = HORSES.home.map((_, i) => new HorseSystem(i));
  private abilities!: AbilitySystem;
  private interactions!: InteractionSystem;
  private nextThunderTick = 0;
  /** Test hook: fixed thunder interval (ticks), 0 = random per BALANCE.atmosphere. */
  private thunderEvery = 0;
  /** Test hook: the same prop-layout seed every round (else a random one per round). */
  private fixedLayoutSeed: number | null = null;
  private fx!: RoundEffects;
  private readonly runtime = new Map<string, PlayerRuntime>();
  /** Authoritative player records (game rules work on these; the schema mirrors them, filtered per client). */
  private readonly players = new Map<string, PlayerRecord>();
  private visibility!: VisibilitySystem;
  private readonly voice = new VoiceSystem();
  /** Anonymous entity keys: a disguised player's copy (re-keyed on every transform), and decoys. */
  private readonly copyKeys = new Map<string, { key: string; prop: number }>();
  private readonly decoyKeys = new Map<string, string>();
  /** Survivors and decoys the hunter hit this tick (reportHits). */
  private readonly hits: Array<SeenHit & { hunter: string; victim: string; pool: boolean; decoyKey: string | null }> = [];
  private code = "";
  /** Test hook: the dog sleeps by its kennel. */
  private calmDog = false;
  private tickTimeTotal = 0;
  /** Time spent mirroring state and applying per-client visibility (part of the tick). */
  private syncTimeTotal = 0;
  private tickTimeMax = 0;
  private tickSamples = 0;

  override onCreate(options?: JoinOptions): void {
    // Test hook: short round timings for automated end-to-end tests.
    let timing = config.testHooks && options?.fastRound === true ? FAST_TEST_TIMING : DEFAULT_TIMING;
    const secs = options?.roundSeconds;
    if (timing === FAST_TEST_TIMING && typeof secs === "number" && Number.isFinite(secs) && secs >= 5 && secs <= 600) {
      timing = { ...timing, roundTicks: Math.round(secs * 60) };
    }
    this.baseTiming = timing;
    this.match = new MatchSystem(Math.random, timing);
    const ls = options?.layoutSeed;
    if (config.testHooks && typeof ls === "number" && Number.isInteger(ls) && ls >= 0 && ls <= 0xffffffff) this.fixedLayoutSeed = ls;
    this.calmDog = config.testHooks && options?.calmDog === true;
    const th = options?.thunderSeconds;
    if (timing !== DEFAULT_TIMING && typeof th === "number" && Number.isFinite(th) && th >= 2 && th <= 600) this.thunderEvery = Math.round(th * 60);
    // The room code IS the room id, so joining by code is just joinById().
    this.code = allocateRoomCode();
    this.roomId = this.code;

    this.maxClients = MAX_PLAYERS;
    this.patchRate = PATCH_RATE_MS;
    // Normal traffic is ~30 msgs/s; anything far above that is abuse.
    this.maxMessagesPerSecond = 120;
    this.state = new NiddyRoomState();
    this.bodies = new PlayerBodies();
    this.spawns = new SpawnSystem(this.bodies);
    this.propSystem = new PropSystem(this.bodies);
    this.propActions = new PropActions(this.bodies, this.propSystem.records);
    this.combat = new CombatSystem(this.bodies);
    this.roundSys = new RoundSystem(this.bodies, this.bodies.map.round, timing);
    this.headJump = new HeadJumpSystem(this.bodies, this.combat.history);
    this.tractor = new TractorSystem(this.bodies);
    this.truck = new TruckSystem(this.bodies);
    this.state.dogs.set(DOG.key, new DogState());
    for (const h of this.horses) h.herd = this.horses;
    for (const key of HORSE_KEYS) this.state.horses.set(key, new HorseState());
    this.flushDog();
    for (const key of COW_KEYS) this.state.cows.set(key, new CowState());
    this.flushHorses();
    this.flushCows();
    for (let i = 0; i < this.bodies.map.round.objectives.length; i++) this.state.objectives.push(new ObjectiveState());
    this.abilities = new AbilitySystem(this.bodies, this.bodies.map);
    this.visibility = new VisibilitySystem(this.bodies);
    this.interactions = new InteractionSystem(this.bodies, this.bodies.map.interactives);
    for (let i = 0; i < this.bodies.map.round.prisons.length; i++) this.state.prisons.push(new PrisonState());
    for (let i = 0; i < this.bodies.map.round.escapes.length; i++) this.state.gates.push(new ObjectiveState());
    this.applyRoomSettings();
    const ix = this.bodies.map.interactives;
    for (let i = 0; i < ix.doors.length; i++) this.state.doors.push(new DoorState());
    for (let i = 0; i < ix.lightGroups.length; i++) this.state.lights.push(new LightState());
    for (let i = 0; i < ix.devices.length; i++) this.state.devices.push(new DeviceState());
    this.fx = this.roundEffects();
    for (const rec of this.propSystem.records) {
      const prop = new PropState();
      this.writeProp(prop, rec.pose);
      this.state.props.push(prop);
    }

    // Private rooms are not listed for matchmaking but can be joined by id (code).
    void this.setPrivate(true);

    this.onMessage(ClientMessage.Input, (client: Client, raw: unknown) => this.handleInput(client, raw));
    this.onMessage(ClientMessage.ProbeReply, (client: Client, raw: unknown) => this.runtime.get(client.sessionId)?.ping.answer(raw, performance.now()));
    if (config.testHooks) {
      // Test-only: put a player somewhere (browser tests set up scenes quickly). Never enabled in production.
      this.onMessage(ClientMessage.TestTeleport, (client: Client, raw: unknown) => {
        if (!Array.isArray(raw) || raw.length !== 3 || !raw.every((v) => typeof v === "number" && Number.isFinite(v))) return;
        const p = this.players.get(client.sessionId);
        const body = this.bodies.get(client.sessionId);
        if (!p || !body) return;
        p.riding = 0;
        this.stopMilking(p);
        this.bodies.placeAt(client.sessionId, raw as [number, number, number], body.state.heading);
        this.runtime.get(client.sessionId)?.queue.discardPending();
        p.spawnSeq = (p.spawnSeq + 1) & 0xff;
        this.writeMove(p, body.state);
      });
    }
    this.onMessage(ClientMessage.Ready, (client: Client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || (this.match.phase !== "lobby" && this.match.phase !== "countdown")) return;
      // Ready needs an explicit role choice first; getting ready means you're on the farm.
      if (raw === true && p.pick === "") { this.notice(client.sessionId, "pick_role"); return; }
      p.ready = raw === true;
      if (p.ready) p.lineup = false;
    });
    this.onMessage(ClientMessage.Lineup, (client: Client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || typeof raw !== "boolean" || (this.match.phase !== "lobby" && this.match.phase !== "countdown")) return;
      if (!raw && p.pick === "") { this.notice(client.sessionId, "pick_role"); return; }
      p.lineup = raw;
      if (raw) p.ready = false; // back to choosing: not ready (a running countdown stops)
    });
    this.onMessage(ClientMessage.Rename, (client: Client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (p && (this.match.phase === "lobby" || this.match.phase === "countdown")) p.name = sanitizePlayerName(raw, p.name);
    });
    this.onMessage(ClientMessage.PickRole, (client: Client, raw: unknown) => {
      if (!isRolePick(raw)) return;
      const r = this.match.pickRole(this.playerMap() as unknown as Map<string, MatchPlayer>, client.sessionId, raw);
      if (r === "hunter_taken" || r === "role_locked") this.notice(client.sessionId, r);
    });
    this.onMessage(ClientMessage.VoiceMic, (client: Client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (p && isMicState(raw)) p.mic = raw;
    });
    this.onMessage(ClientMessage.VoiceSignal, (client: Client, raw: unknown) => this.relayVoice(client.sessionId, raw));
    // Testing branch: room switches, changeable only between rounds (lobby / countdown), for everyone.
    this.onMessage(ClientMessage.ShortTimers, (client: Client, raw: unknown) => this.setRoomSwitch(client.sessionId, "short_timers", raw));
    this.onMessage(ClientMessage.TimeLimit, (client: Client, raw: unknown) => this.setRoomSwitch(client.sessionId, "time_limit", raw));
    this.onMessage(ClientMessage.TeamMap, (client: Client, raw: unknown) => this.setRoomSwitch(client.sessionId, "team_map", raw));
    this.onMessage(ClientMessage.VoiceMode, (client: Client, raw: unknown) => {
      const p = this.players.get(client.sessionId);
      if (!p || typeof raw !== "boolean" || raw === this.state.voiceGlobal) return;
      const tick = this.state.tick;
      if (tick - p.voiceModeTick < VOICE.modeCooldownTicks) { this.notice(client.sessionId, "voice_cooldown"); return; }
      p.voiceModeTick = tick;
      this.state.voiceGlobal = raw;
      this.sendEvent({ kind: "voice_mode", who: client.sessionId, global: raw });
    });

    // Framework-owned accumulator: runs tick() a whole number of times per frame
    // with a constant dt, which is what client prediction assumes.
    this.setFixedTimestep(() => this.tick(), SIM_HZ);

    console.log(`[room ${this.code}] created`);
  }

  override onJoin(client: Client, options?: JoinOptions): void {
    const colorIndex = this.lowestFreeColorIndex();
    const name = sanitizePlayerName(options?.name, `Player ${colorIndex + 1}`);
    const move = this.bodies.spawn(client.sessionId, this.spawns.lobbySpot(this.animalBodies()));

    const player = new PlayerRecord();
    player.name = name;
    player.colorIndex = colorIndex;
    player.connected = true;
    player.role = this.match.roleForNewcomer();
    player.alive = player.role !== "spectator";
    player.health = BALANCE.survivor.maxHealth;
    // Newcomers to the lobby start in the character lineup; mid-match joiners spectate.
    player.lineup = player.role === "none";
    // Test hook: pick Hunter straight away (if the slot is free) so scripted tests can start matches.
    if (config.testHooks && options?.preferHunter === true && player.role === "none" && ![...this.players.values()].some((q) => q.pick === "hunter")) player.pick = "hunter";
    this.writeMove(player, move);
    this.players.set(client.sessionId, player);
    this.state.players.set(client.sessionId, new PlayerState());
    this.state.bodies.set(client.sessionId, new BodyState());
    this.state.teams.set(client.sessionId, new TeamState());
    // Per-client filtered state: this client only receives what its view holds.
    client.view = new StateView();

    this.runtime.set(client.sessionId, {
      client,
      queue: new InputQueue(MAX_QUEUED_INPUTS, MAX_CATCHUP_BUDGET),
      violations: 0,
      prevButtons: 0,
      pressedInteract: false,
      pressedSeq: null,
      ping: new PingMeter(),
    });

    // ICE servers first: they must be known before the first voice peer list arrives.
    this.sendVoiceConfig(client);
    this.voice.invalidate();
    this.flushPlayers();
    this.updateVisibility();
    console.log(`[room ${this.code}] ${name} (${client.sessionId}) joined, ${this.clients.length}/${MAX_PLAYERS}`);
  }

  /** STUN / TURN servers for this client's voice connections. */
  private sendVoiceConfig(client: Client): void {
    const msg: VoiceConfigMessage = { iceServers: iceServersFor(voiceIce, client.sessionId) };
    client.send(ServerMessage.VoiceConfig, msg);
  }

  /** Non-consented disconnect (tab crash, network loss): hold the slot for a while. */
  override onDrop(client: Client, code?: number): void {
    const player = this.players.get(client.sessionId);
    if (player) player.connected = false;
    this.voice.invalidate(); // nobody keeps a voice connection with a dropped player
    console.log(`[room ${this.code}] ${client.sessionId} dropped (code ${code}), holding slot ${RECONNECT_GRACE_SECONDS}s`);
    // If this times out, Colyseus calls onLeave() for us.
    this.allowReconnection(client, RECONNECT_GRACE_SECONDS);
  }

  override onReconnect(client: Client): void {
    const player = this.players.get(client.sessionId);
    if (player) player.connected = true;
    // Same session, same body, same prop (if transformed): nothing to rebuild.
    const rt = this.runtime.get(client.sessionId);
    if (rt) { rt.client = client; rt.ping.reset(); }
    // A fresh view: everything this client may see is re-sent.
    client.view = new StateView();
    this.visibility.reset(client.sessionId);
    // Voice and the proximity level are re-sent from scratch (the client rebuilt its peer connections),
    // with fresh TURN credentials (minted ones expire).
    this.sendVoiceConfig(client);
    this.voice.resend(client.sessionId);
    if (player) { player.dreadSent = -1; player.dreadSentTick = -Infinity; }
    this.flushPlayers();
    this.updateVisibility();
    console.log(`[room ${this.code}] ${client.sessionId} reconnected`);
  }

  /** Final removal: consented leave, or reconnection window expired. */
  override onLeave(client: Client, code?: number): void {
    const q = this.runtime.get(client.sessionId)?.queue;
    if (q) console.log(`[room ${this.code}] ${client.sessionId} input stats: idle steps ${q.idleSteps}, dropped frames ${q.droppedFrames}`);
    // A transformed player's prop becomes an ordinary object again, where it was left.
    this.propSystem.forceRelease(client.sessionId, this.state.tick);
    this.flushProps();
    this.match.forget(client.sessionId);
    this.roundSys.forget(client.sessionId);
    this.combat.forget(client.sessionId);
    this.roundSys.dropCaptive(client.sessionId);
    this.headJump.forget(client.sessionId);
    const driver = this.players.get(client.sessionId);
    if (driver) this.stopMilking(driver);
    if (driver?.driving) this.dismount(driver, client.sessionId, this.state.tick, "out");
    this.abilities.removeOwner(client.sessionId);
    this.interactions.forget(client.sessionId);
    this.propActions.forget(client.sessionId);
    this.flushEntities();
    this.visibility.forget(client.sessionId);
    this.voice.forget(client.sessionId);
    this.players.delete(client.sessionId); // their role pick goes with them: a departed hunter frees the slot
    this.state.players.delete(client.sessionId);
    this.state.bodies.delete(client.sessionId);
    this.state.teams.delete(client.sessionId);
    const copy = this.copyKeys.get(client.sessionId);
    if (copy) this.state.entities.delete(copy.key);
    this.copyKeys.delete(client.sessionId);
    this.runtime.delete(client.sessionId);
    this.bodies.despawn(client.sessionId);
    console.log(`[room ${this.code}] ${client.sessionId} left (code ${code}), ${this.players.size} remaining`);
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
    const t0 = performance.now();
    this.simulate();
    const ms = performance.now() - t0;
    this.tickTimeTotal += ms;
    this.tickTimeMax = Math.max(this.tickTimeMax, ms);
    if (++this.tickSamples >= TICK_STATS_INTERVAL) {
      if (this.runtime.size > 0) {
        console.log(`[room ${this.code}] tick cost avg ${(this.tickTimeTotal / this.tickSamples).toFixed(3)} ms (state sync + visibility ${(this.syncTimeTotal / this.tickSamples).toFixed(3)} ms), max ${this.tickTimeMax.toFixed(3)} ms, ${this.runtime.size} players`);
      }
      this.tickTimeTotal = this.tickTimeMax = this.tickSamples = this.syncTimeTotal = 0;
    }
  }

  private simulate(): void {
    this.state.tick++;
    this.measurePings();

    for (const [id, rt] of this.runtime) {
      const player = this.players.get(id);
      // Frozen while awaiting reconnection; caged, carried, escaped and eliminated players and spectators are not simulated.
      if (!player || !player.connected || !player.alive || player.status === "captured" || player.status === "carried") {
        if (player && (!player.alive || player.status === "captured" || player.status === "carried")) rt.queue.discardPending();
        continue;
      }

      const q = rt.queue;
      q.beginTick();

      let move: MoveState | undefined;
      let frame = q.take();
      if (frame) {
        move = this.simulateFrame(id, rt, frame);
        // Drain a backlog (bursty arrival) a little faster, bounded by the budget.
        while (q.pending > TARGET_BUFFERED_INPUTS && (frame = q.take())) {
          move = this.simulateFrame(id, rt, frame);
        }
      } else {
        q.starvedTicks++;
        // A silent client (backgrounded tab, stalled connection) still falls
        // and decelerates. Jump is cleared so a held jump cannot repeat.
        if (q.starvedTicks > STARVATION_TICKS && !player.riding && !player.milking && q.spendIdle()) {
          const idle = { buttons: 0, yaw: q.lastInput.yaw, pitch: q.lastInput.pitch };
          const jumpHeld = this.bodies.get(id)?.state.jumpHeld ?? false;
          move = this.stepBody(id, idle);
          // Jump may still be held when the frames come: that is no fresh press (it would spend a prop's air jump).
          if (move) move.jumpHeld = jumpHeld;
        }
        // A silent client is not holding anything.
        if (q.starvedTicks > STARVATION_TICKS) q.lastInput = { ...q.lastInput, buttons: 0 };
      }

      if (move) this.writeMove(player, move);
      const prop = this.propSystem.propOf(id);
      player.prop = prop;
      // Any way out of a disguise (revert, capture, respawn, leaving) leaves no disguise pool.
      if (prop === NO_PROP && player.propHealth !== 0) HealthRules.undisguise(player);
      player.yaw = q.lastInput.yaw;
      player.pitch = q.lastInput.pitch;
      const body = this.bodies.get(id);
      const allowed = allowedButtons(player.role as Role, player.status as SurvivorStatus, this.match.phase, this.roundSys.carriedBy(id) !== null);
      player.sprinting = prop === NO_PROP && !player.driving && !player.riding && !player.milking && (allowed & Button.Sprint) !== 0 && isSprinting(q.lastInput) && q.starvedTicks <= STARVATION_TICKS && (!body || canSprint(body.state, body.form.params));
      player.ack = q.lastProcessedSeq;
    }
    this.separateBodies();
    this.flushProps();
    const tick = this.state.tick;
    // Where everyone is at the end of this tick, for the swept melee test (BALANCE.melee.sweepTicks).
    this.combat.record(tick, this.runtime.keys());
    // Decoys: prop bodies with no input (they settle, and react to hits and slams like a disguised player).
    for (const id of this.abilities.decoys.keys()) {
      const move = this.bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
      if (move && move.y < this.bodies.map.killY) this.abilities.remove(id);
    }
    for (const d of this.abilities.update(tick)) this.sendTo([d.owner], { kind: "decoy_gone" });
    this.flushEntities();

    this.holdCarried();
    const actors = this.actorMap();
    this.updateHeadJumps(tick, actors);
    this.roundSys.update(tick, actors, (pid) => this.roundInput(pid), this.match.active, this.fx);
    for (const rt of this.runtime.values()) rt.pressedSeq = null;
    this.updateHealth(tick);

    // Press-E interactions (doors, switches, devices), unless E started a channel.
    for (const [id, rt] of this.runtime) {
      if (!rt.pressedInteract) continue;
      rt.pressedInteract = false;
      const p = this.players.get(id);
      if (!p || !p.alive || !p.connected || p.status === "captured" || p.status === "downed" || p.riding || p.milking || p.action !== "" || this.match.phase === "ended") continue;
      // A press that just picked someone up or put them down (instant, so no channel is left showing) does nothing else.
      if (this.roundSys.grabbedOn(id, tick)) continue;
      // The vehicles first: E gets off one, or (in reach, ride still available) on it.
      if (p.driving) {
        this.roundSys.consume(id);
        this.dismount(p, id, tick, "left");
        continue;
      }
      const phase = this.match.phase;
      const rideMode = this.match.inRound ? "round" : (phase === "lobby" || phase === "countdown") && !p.lineup ? "warmup" : null;
      const ride = [this.tractor, this.truck].find((v) => v.inReach(id) && v.refusal(id, p, rideMode) === null);
      if (ride) {
        this.roundSys.consume(id);
        ride.mount(id, p, tick, rideMode === "warmup");
        const body = this.bodies.get(id);
        if (body) this.writeMove(p, body.state);
        this.sendEvent({ kind: ride === this.truck ? "truck_on" : "tractor_on", who: id, at: [ride.pose.x, ride.pose.y, ride.pose.z] });
        continue;
      }
      if (this.tryHorse(id, p, tick)) continue;
      if (this.tryCow(id, p, tick)) continue;
      const out = this.interactions.press(id, tick, p.role === "survivor" && this.match.inRound);
      if (out.ok) {
        this.roundSys.consume(id);
        if (out.kind === "device" && this.interactions.defs.devices[out.index]!.delayTicks !== 0) this.sendTo([id], { kind: "rigged" });
      } else if (out.kind === "none") {
        // Nothing of the farm's in reach: a cupboard or a birdhouse, if one is.
        const act = this.propActions.press(id, tick);
        if (act) {
          this.roundSys.consume(id);
          const at: [number, number, number] = [act.at.x, act.at.y, act.at.z];
          this.sendPropEvent(act.kind === "cupboard" ? { kind: "cupboard", at, open: act.open } : { kind: "birds", at }, act.body);
        }
      }
    }
    // Birdhouse copies / decoys knocked over: the birds burst out.
    for (const b of this.propActions.update(tick)) this.sendPropEvent({ kind: "birds", at: [b.x, b.y, b.z] }, b.body);
    this.flushProps();
    this.interactions.update(tick);
    this.flushInteractions();

    if (this.match.active && tick >= this.nextThunderTick) {
      this.nextThunderTick = tick + this.thunderGap();
      this.sendEvent({ kind: "thunder", seed: Math.floor(Math.random() * 1e9) });
    }
    for (const v of [this.tractor, this.truck]) {
      const ended = v.update(tick, this.players);
      if (ended) this.endRide(v, ended.at, ended.id, ended.reason);
    }
    this.flushVehicles();
    this.updateDog(tick);
    this.updateHorses(tick);
    this.updateCows(tick);
    this.flushRound();
    this.updateMatch();
    this.updateVoice();
    this.updateDread(this.state.tick);
    this.stepLayout(false);
    const s0 = performance.now();
    this.flushPlayers();
    this.flushEntities();
    this.updateVisibility();
    this.reportHits();
    this.syncTimeTotal += performance.now() - s0;
  }

  /** Mirrors the server's player records into the public / team / body maps (only changed values). */
  private flushPlayers(): void {
    for (const [id, r] of this.players) {
      const p = this.state.players.get(id), t = this.state.teams.get(id), b = this.state.bodies.get(id);
      if (!p || !t || !b) continue;
      set(p, "name", r.name); set(p, "colorIndex", r.colorIndex); set(p, "connected", r.connected); set(p, "role", r.role);
      set(p, "alive", r.alive); set(p, "ready", r.ready); set(p, "spawnSeq", r.spawnSeq); set(p, "publicStatus", r.publicStatus);
      set(p, "hunts", this.match.huntsOf(id)); set(p, "pick", r.pick); set(p, "mic", r.mic); set(p, "lineup", r.lineup);
      set(t, "health", r.health); set(t, "status", r.status); set(t, "captures", r.captures); set(t, "action", r.action);
      set(t, "actionProgress", r.actionProgress); set(t, "protectedUntil", r.protectedUntil); set(t, "abilityReadyTick", r.abilityReadyTick);
      set(t, "decoysLeft", r.decoysLeft); set(t, "propHealth", r.propHealth);
      set(t, "carrying", r.role === "hunter" && this.roundSys.carriedBy(id) !== null);
      set(t, "milkHealth", r.milkHealth); set(t, "milked", r.milked);
      set(t, "milkProgress", r.milking ? Math.min(1, (this.state.tick - r.milkSince) / (BALANCE.milk.milkTicks + BALANCE.milk.drinkTicks)) : 0);
      set(t, "tractorUsed", r.tractorUsed); set(t, "tractorFuel", r.tractorFuel);
      const down = r.status === "downed";
      set(t, "downedTick", down ? this.roundSys.downedTickOf(id) : 0);
      set(t, "recoverTick", down ? this.roundSys.recoverTickOf(id) : 0);
      r.flags = this.propActions.flagsFor(id, r.prop);
      for (const k of BODY_FIELDS) set(b, k, r[k]);
    }
  }

  /**
   * Copies of disguised survivors (during a round) and decoys, as identical
   * anonymous entities. A copy gets a new random key on every transform, so an
   * entity can't be followed across disguises; decoys get their own keys.
   */
  private flushEntities(): void {
    const inRound = this.match.inRound;
    for (const [id, r] of this.players) {
      const want = inRound && r.role === "survivor" && r.alive && r.prop !== NO_PROP && (r.status === "active" || r.status === "downed" || r.status === "carried");
      let c = this.copyKeys.get(id);
      if (c && (!want || c.prop !== r.prop)) {
        this.state.entities.delete(c.key);
        this.copyKeys.delete(id);
        c = undefined;
      }
      if (!want) continue;
      if (!c) {
        c = { key: entityKey(), prop: r.prop };
        this.copyKeys.set(id, c);
        const e = new EntityState();
        e.type = this.bodies.map.props[r.prop]!.type;
        this.state.entities.set(c.key, e);
      }
      this.writeEntity(c.key, this.bodies.get(id)?.state, this.propActions.flagsFor(id, r.prop));
    }
    for (const [id, d] of this.abilities.decoys) {
      let key = this.decoyKeys.get(id);
      if (!key) {
        key = entityKey();
        this.decoyKeys.set(id, key);
        const e = new EntityState();
        e.type = d.type;
        this.state.entities.set(key, e);
      }
      this.writeEntity(key, this.bodies.get(id)?.state, this.propActions.flagsOf(id));
    }
    for (const [id, key] of this.decoyKeys) {
      if (this.abilities.decoys.has(id)) continue;
      this.state.entities.delete(key);
      this.decoyKeys.delete(id);
      this.propActions.forget(id);
    }
  }

  private writeEntity(key: string, m: MoveState | undefined, flags: number): void {
    const e = this.state.entities.get(key);
    if (!e || !m) return;
    set(e, "x", m.x); set(e, "y", m.y); set(e, "z", m.z); set(e, "heading", m.heading); set(e, "tiltX", m.tiltX); set(e, "tiltZ", m.tiltZ);
    set(e, "flags", flags);
  }

  /** Applies the per-client visibility rules to every client's StateView. */
  private updateVisibility(): void {
    const views = new Map<string, StateView>();
    for (const [id, rt] of this.runtime) if (rt.client.view) views.set(id, rt.client.view);
    const sources: EntitySource[] = [];
    for (const [id, c] of this.copyKeys) sources.push({ key: c.key, bodyId: id, decoy: false });
    for (const [id, key] of this.decoyKeys) sources.push({ key, bodyId: id, decoy: true });
    this.visibility.update(this.state.tick, this.match.phase, this.players, sources, views, this.state);
  }

  /** Players plus decoys, as the round and combat rules see them. */
  private actorMap(): Map<string, RoundPlayer & Combatant> {
    const m = new Map<string, RoundPlayer & Combatant>();
    this.players.forEach((p, id) => m.set(id, p));
    for (const [id, d] of this.abilities.decoys) m.set(id, d);
    return m;
  }

  private thunderGap(): number {
    if (this.thunderEvery > 0) return this.thunderEvery;
    const a = BALANCE.atmosphere;
    return a.thunderMinTicks + Math.floor(Math.random() * (a.thunderMaxTicks - a.thunderMinTicks));
  }

  private flushInteractions(): void {
    this.state.doors.forEach((d, i) => {
      const open = this.interactions.doorOpen(i);
      if (d.open !== open) d.open = open;
    });
    this.state.lights.forEach((l, i) => {
      const r = this.interactions.lights[i]!;
      if (l.on !== r.on) l.on = r.on;
      if (l.flickerUntil !== r.flickerUntil) l.flickerUntil = r.flickerUntil;
    });
    this.state.devices.forEach((d, i) => {
      const r = this.interactions.devices[i]!;
      if (d.firedTick !== r.firedTick) d.firedTick = r.firedTick;
    });
  }

  /** Sends an event to some players only. */
  private sendTo(ids: string[], e: RoundEventMessage): void {
    for (const id of ids) this.runtime.get(id)?.client.send(ServerMessage.Event, e);
  }

  /** A player's simulated input this tick for the round rules: Interact held (after the role/state button rules), a fresh press and its frame. */
  private roundInput(id: string): RoundInput {
    const p = this.players.get(id);
    const rt = this.runtime.get(id);
    const q = rt?.queue;
    if (!p || !q || !rt) return { holding: false, pressedSeq: null, seq: 0 };
    const buttons = q.lastInput.buttons & allowedButtons(p.role as Role, p.status as SurvivorStatus, this.match.phase, this.roundSys.carriedBy(id) !== null);
    const stunned = (this.bodies.get(id)?.state.stun ?? 0) > 0;
    return { holding: !stunned && !p.driving && !p.riding && !p.milking && (buttons & Button.Interact) !== 0, pressedSeq: rt.pressedSeq, seq: q.lastProcessedSeq };
  }

  /** Milestone 8: lays the props out for a seed (validated against the static world) and syncs the poses. */
  /**
   * Milestone 8: the next match's prop layout, computed during the countdown in
   * slices of at most LAYOUT_SLICE_MS per tick (a whole layout in one tick took
   * 9–18 ms on the reference machine, a visible hitch). Only static map
   * geometry is consulted (props, doors and sensors such as players are
   * excluded), so where people stand in the lobby doesn't change the result.
   */
  private pendingLayout: { seed: number; steps: Generator<void, LayoutResult, void>; result: LayoutResult | null; ms: number; slices: number } | null = null;

  private beginLayout(): void {
    const seed = this.fixedLayoutSeed ?? (Math.floor(Math.random() * 0xfffffffe) + 1);
    const b = this.bodies;
    const isStatic = (c: RAPIER.Collider) => b.props.propOf(c) === undefined && !b.doors.isDoor(c);
    this.pendingLayout = { seed, steps: propLayoutSteps(b.map, seed, b.phys, isStatic), result: null, ms: 0, slices: 0 };
  }

  /** Advances the pending layout; with `finish`, runs it to the end. */
  private stepLayout(finish: boolean): void {
    const pl = this.pendingLayout;
    if (!pl || pl.result) return;
    const t0 = performance.now();
    pl.slices++;
    for (;;) {
      const r = pl.steps.next();
      if (r.done) { pl.result = r.value; break; }
      if (!finish && performance.now() - t0 > LAYOUT_SLICE_MS) break;
    }
    pl.ms += performance.now() - t0;
  }

  /** Round start: apply the layout (finishing it now if the countdown was too short). */
  private applyLayout(): void {
    if (!this.pendingLayout) this.beginLayout();
    const t0 = performance.now();
    this.stepLayout(true);
    const pl = this.pendingLayout!;
    const layout = pl.result!;
    this.pendingLayout = null;
    this.propSystem.applyLayout(layout.poses);
    this.state.layoutSeed = pl.seed;
    this.flushProps();
    console.log(`[room ${this.code}] prop layout ${pl.seed}: ${layout.moved} moved, ${layout.fallbacks} at their authored spot, ${pl.ms.toFixed(1)} ms over ${pl.slices} tick(s), ${(performance.now() - t0).toFixed(1)} ms at round start`);
  }

  /** Carried survivors ride on their hunter's shoulder (shared carryPose), after the hunter has moved. */
  private holdCarried(): void {
    for (const [hid, vid] of this.roundSys.carries()) {
      const hb = this.bodies.get(hid), vb = this.bodies.get(vid), vp = this.players.get(vid);
      if (!hb || !vb || !vp) continue;
      const s = vb.state;
      carryPose(hb.state, vb.form.centerToBase, vb.form.shape.radius, s);
      s.x = Math.fround(s.x); s.y = Math.fround(s.y); s.z = Math.fround(s.z);
      s.vx = s.vy = s.vz = 0;
      s.tiltX = s.tiltZ = s.tiltVX = s.tiltVZ = 0;
      s.pose = s.poseTicks = 0;
      s.heading = hb.state.heading;
      s.grounded = false;
      vb.collider.setTranslation({ x: s.x, y: s.y, z: s.z });
      this.writeMove(vp, s);
    }
  }

  /** Disguised survivors landing on the hunter's head (after every body has moved this tick): a stun drops whoever the hunter carries. */
  private updateHeadJumps(tick: number, actors: Map<string, RoundPlayer & Combatant>): void {
    const outcomes = this.headJump.update(tick, this.players, this.match.active, this.pingTicks);
    for (const o of outcomes) {
      const hb = this.bodies.get(o.hunter)!.state;
      const at: [number, number, number] = [hb.x, hb.y + PLAYER_CENTER_HEIGHT, hb.z];
      const jp = this.players.get(o.jumper);
      const jb = this.bodies.get(o.jumper);
      if (jp && jb) this.writeMove(jp, jb.state); // the bounce
      if (o.kind === "bonk") {
        this.sendEvent({ kind: "head_bonk", at });
        continue;
      }
      const hp = this.players.get(o.hunter);
      const hunter = actors.get(o.hunter);
      if (hunter) this.roundSys.interrupt(o.hunter, hunter); // drops a pick-up / imprison in progress
      if (hp) this.writeMove(hp, hb);
      this.sendEvent({ kind: "stunned", who: o.hunter, until: tick + BALANCE.headJump.stunTicks, at });
      this.roundSys.dropCarried(o.hunter, tick, actors, this.fx, "jump_rescue");
    }
  }

  /** Mirrors objective stations and the gate into the synchronised state. */
  private flushRound(): void {
    this.roundSys.objectives.forEach((o, i) => {
      const s = this.state.objectives.at(i);
      if (!s) return;
      const progress = Math.min(1, o.work / this.roundSys.timing.objectiveWorkTicks);
      if (s.progress !== progress) s.progress = progress;
      if (s.done !== o.done) s.done = o.done;
      const busy = o.workers > 0;
      if (s.busy !== busy) s.busy = busy;
    });
    this.roundSys.prisonCounts().forEach((n, i) => {
      const s = this.state.prisons.at(i);
      if (s && s.count !== n) s.count = n;
    });
    this.roundSys.gates.forEach((g, i) => {
      const s = this.state.gates.at(i);
      if (!s) return;
      const progress = Math.min(1, g.work / this.roundSys.timing.gateWorkTicks);
      if (s.progress !== progress) s.progress = progress;
      if (s.done !== g.done) s.done = g.done;
      const busy = g.workers > 0;
      if (s.busy !== busy) s.busy = busy;
    });
    this.state.objectivesDone = this.roundSys.objectivesDone;
    this.state.escapeOpen = this.roundSys.escapeOpen;
    this.state.gatesPowered = this.roundSys.gatesPowered;
  }

  /** How round state changes act on the world and reach clients. */
  private roundEffects(): RoundEffects {
    return {
      capture: (id, slot) => {
        this.respawnAs(id, "survivor", slot);
        const p = this.players.get(id);
        if (p) p.status = "captured";
      },
      release: (id, near) => {
        const body = this.bodies.get(id);
        if (!body) return;
        const spot = findFreeSpot(this.bodies.phys, HUMAN_FORM, { x: near[0], y: near[1], z: near[2] }, Math.PI / 2);
        this.respawnAs(id, "survivor", spot ? [spot.x, spot.y + HUMAN_FORM.centerToBase, spot.z] : near);
      },
      pickUp: (id) => {
        this.runtime.get(id)?.queue.discardPending();
      },
      remove: (id) => {
        const p = this.players.get(id);
        this.propSystem.forceRelease(id, this.state.tick);
        if (p) p.prop = NO_PROP;
        this.runtime.get(id)?.queue.discardPending();
        this.flushProps();
      },
      event: (e, survivorsOnly) => {
        this.sendEvent(e, survivorsOnly);
        // Brief light disturbances on the big moments.
        const tick = this.state.tick;
        const L = BALANCE.environment.lights;
        const map = this.bodies.map;
        if (e.kind === "objective_done" && e.objective !== undefined) {
          const pt = map.round.objectives[e.objective]!.point;
          this.interactions.flicker(tick, L.flickerObjectiveTicks, this.interactions.groupsNear(map.lights, pt, 15));
        } else if (e.kind === "escape_open" || e.kind === "gates_powered") {
          this.interactions.flicker(tick, L.flickerGateTicks);
        } else if (e.kind === "captured" && e.prison !== undefined) {
          const lock = map.round.prisons[e.prison]!.lock.point;
          this.interactions.flicker(tick, L.flickerCaptureTicks, this.interactions.groupsNear(map.lights, lock, 15));
        }
      },
      private: (id, e) => this.sendTo([id], e),
      skillCheck: (id, msg) => this.runtime.get(id)?.client.send(ServerMessage.SkillCheck, msg),
      decoyFound: (id) => {
        const d = this.abilities.decoys.get(id);
        if (!d) return;
        const hunters: string[] = [];
        this.players.forEach((p, pid) => { if (p.role === "hunter") hunters.push(pid); });
        const b = this.bodies.get(id)?.state;
        const at: [number, number, number] | undefined = b && [b.x, b.y, b.z];
        this.abilities.remove(id);
        this.flushEntities();
        this.sendTo([...hunters, d.owner], { kind: "decoy_found", at });
      },
    };
  }

  /**
   * An event at a prop. An original's position is public, so everyone gets it. A copy's
   * or a decoy's (`body`) gives away where it is, so during a round it goes only to
   * survivors and to clients that are already being sent that entity.
   */
  private sendPropEvent(e: RoundEventMessage, body: string | null): void {
    if (body === null || !this.match.inRound) return this.sendEvent(e);
    const key = this.copyKeys.get(body)?.key ?? this.decoyKeys.get(body);
    for (const [id, rt] of this.runtime) {
      if (this.players.get(id)?.role !== "survivor" && !(key && this.visibility.visible(id)?.entities.has(key))) continue;
      rt.client.send(ServerMessage.Event, e);
    }
  }

  private sendEvent(e: RoundEventMessage, survivorsOnly = false): void {
    for (const [id, rt] of this.runtime) {
      // Team-only events go to survivors alone: never the hunter, never a mid-round spectator.
      if (survivorsOnly && this.players.get(id)?.role !== "survivor") continue;
      rt.client.send(ServerMessage.Event, e);
    }
  }

  /** Match lifecycle: countdown, role assignment and spawns, end conditions, return to the lobby. */
  private updateMatch(): void {
    const tick = this.state.tick;
    for (const ev of this.match.tick(tick, this.playerMap() as unknown as Map<string, MatchPlayer>)) {
      if (ev.kind === "start" || ev.kind === "reset") this.voice.invalidate(); // roles changed
      if (ev.kind === "start") {
        this.combat.reset();
        this.roundSys.reset();
        this.headJump.reset();
        this.resetVehicles(tick);
        this.dog.reset(tick);
        for (const h of this.horses) h.reset(tick);
        for (const p of this.players.values()) p.riding = 0;
        this.resetCows(tick);
        this.resetChaos();
        this.nextThunderTick = tick + this.thunderGap();
        this.players.forEach((p) => {
          p.action = ""; p.actionProgress = 0; p.protectedUntil = 0;
          p.abilityReadyTick = 0; p.scanTick = 0;
          p.decoysLeft = BALANCE.abilities.decoy.maxPerSurvivorPerRound;
        });
        const at = this.spawns.matchSpawns(ev.survivors.length);
        ev.survivors.forEach((id, i) => this.respawnAs(id, "survivor", at.survivors[i]!));
        this.respawnAs(ev.hunter, "hunter", at.hunter);
        // Milestone 8: a fresh prop layout for the match (everyone is human now, so nobody holds a copy).
        this.applyLayout();
        console.log(`[room ${this.code}] round ${this.match.round} started, hunter ${ev.hunter}`);
      } else if (ev.kind === "countdown") {
        this.beginLayout();
      } else if (ev.kind === "countdown_cancelled") {
        this.pendingLayout = null;
      } else if (ev.kind === "released") {
        this.sendEvent({ kind: "hunter_released" });
      } else if (ev.kind === "end") {
        // Effects in flight end with the round: decoys vanish, the vehicles stop.
        this.abilities.reset();
        for (const at of [this.tractor.driver, this.truck.driver]) {
          const p = at !== null ? this.players.get(at) : undefined;
          if (p) this.dismount(p, at!, tick, "out");
        }
        this.flushEntities();
        this.state.winner = ev.winner;
        this.state.escapedCount = this.match.escapedCount;
        this.state.capturedCount = this.match.capturedCount;
        this.state.roundSeconds = this.match.roundSeconds;
        this.state.objectivesDone = this.roundSys.objectivesDone;
        console.log(`[room ${this.code}] round ${this.match.round} ended: ${ev.result}, ${ev.winner} win`);
      } else if (ev.kind === "reset") {
        this.roundSys.reset();
        this.headJump.reset();
        this.resetVehicles(tick);
        this.dog.reset(tick);
        for (const h of this.horses) h.reset(tick);
        for (const p of this.players.values()) p.riding = 0;
        this.resetCows(tick);
        this.resetChaos();
        this.flushRound();
        this.state.winner = "";
        this.state.voiceGlobal = false; // every match starts in team voice
        // Everyone moves at once: only those already placed are in the way.
        const leaving = new Set(this.players.keys());
        for (const id of this.players.keys()) {
          this.respawnAs(id, "none", this.spawns.lobbySpot(this.animalBodies(), leaving));
          leaving.delete(id);
        }
      }
    }
    this.state.phase = this.match.phase;
    this.state.phaseEndsTick = this.match.phaseEndsTick;
    this.state.round = this.match.round;
    this.state.result = this.match.result;
  }

  /** A lobby switch from a player (Short timers / round time limit / teammates on the minimap). */
  private setRoomSwitch(id: string, setting: "short_timers" | "time_limit" | "team_map", raw: unknown): void {
    const p = this.players.get(id);
    const field = setting === "short_timers" ? "shortTimers" : setting === "time_limit" ? "timeLimit" : "teamMap";
    if (!p || typeof raw !== "boolean" || raw === this.state[field]) return;
    if (this.match.phase !== "lobby" && this.match.phase !== "countdown") { this.notice(id, "setting_locked"); return; }
    const tick = this.state.tick;
    if (tick - p.settingTick < VOICE.modeCooldownTicks) { this.notice(id, "setting_cooldown"); return; }
    p.settingTick = tick;
    this.state[field] = raw;
    this.applyRoomSettings();
    this.sendEvent({ kind: "room_setting", who: id, setting, on: raw });
  }

  /**
   * Testing branch: the timing and cooldowns the next round uses, from the room switches.
   * Only called between rounds (the switches are refused mid-round), so a round never changes under way.
   * Short timers never lengthen a test room's fast timing; the time limit switch only applies to normal rooms.
   */
  private applyRoomSettings(): void {
    const base = this.baseTiming, T = TESTING_SHORT_TIMERS, short = this.state.shortTimers;
    const timing: RoundTiming = { ...base };
    if (short) {
      timing.preparationTicks = Math.min(base.preparationTicks, T.preparationTicks);
      timing.downedRecoverTicks = Math.min(base.downedRecoverTicks, T.downedRecoverTicks);
    }
    if (base === DEFAULT_TIMING && !this.state.timeLimit) timing.roundTicks = 0;
    this.match.timing = timing;
    this.roundSys.timing = timing;
    this.abilities.scanCooldownTicks = short ? T.scanCooldownTicks : BALANCE.abilities.scan.cooldownTicks;
    this.headJump.cooldownTicks = short ? T.headJumpCooldownTicks : BALANCE.headJump.cooldownTicks;
  }

  /** Decoys, doors, lights and devices back to a fresh round. */
  private resetChaos(): void {
    this.abilities.reset();
    this.interactions.reset();
    this.propActions.reset();
    this.flushEntities();
    this.flushInteractions();
  }

  /** The synchronised players as a plain Map (the systems take ReadonlyMap views and mutate fields). */
  private playerMap(): Map<string, PlayerRecord> {
    return this.players;
  }

  /** Ends any transformation, sets the role's body, and teleports to a spawn. */
  private respawnAs(id: string, role: Role, feet: readonly [number, number, number]): void {
    const player = this.players.get(id);
    const body = this.bodies.get(id);
    if (!player || !body) return;
    this.propSystem.forceRelease(id, this.state.tick);
    // Teleported (match start, prison release...): no disguise any more. The regeneration wait is kept
    // (a rescue restarts it itself); at a match start health is full anyway.
    HealthRules.undisguise(player);
    HealthRules.freshDisguise(player);
    player.disguiseLockedUntil = 0;
    const hunterForm = this.state.shortTimers ? HUNTER_FORM_QUICK : HUNTER_FORM;
    this.bodies.setForm(id, role === "hunter" ? hunterForm : HUMAN_FORM, body.state, this.state.tick - 10_000);
    body.state.skillCd = 0;
    body.state.skillTicks = 0;
    body.state.stun = 0;
    body.state.stamina = STAMINA.full;
    body.state.winded = false;
    // Face the middle of the farm.
    this.bodies.placeAt(id, feet, Math.atan2(-(-4 - feet[0]), -(-6 - feet[2])));
    this.runtime.get(id)?.queue.discardPending();
    player.prop = NO_PROP;
    player.spawnSeq = (player.spawnSeq + 1) & 0xff;
    this.writeMove(player, body.state);
    this.flushProps();
  }

  /**
   * One input frame: prop actions first (validated against the state the
   * client was in when it pressed), then movement in the resulting form.
   */
  private simulateFrame(id: string, rt: PlayerRuntime, frame: ParsedFrame): MoveState | undefined {
    const tick = this.state.tick;
    const player = this.players.get(id)!;
    const phase = this.match.phase;
    // On a horse: holding on for dear life. The frame is acknowledged and nothing else (updateHorses holds the body).
    if (player.riding) {
      rt.prevButtons = frame.input.buttons;
      if (frame.target !== undefined) this.report(rt, frame.seq, { ok: false, code: "invalid" });
      return undefined;
    }
    // At a cow: seated, until a fresh press of a movement key, jump or E gets them up (updateCows holds the body).
    if (player.milking) {
      const up = Button.Forward | Button.Back | Button.Left | Button.Right | Button.Jump | Button.Interact;
      if ((frame.input.buttons & ~rt.prevButtons & up) !== 0) this.stopMilking(player);
      rt.prevButtons = frame.input.buttons;
      if (frame.target !== undefined) this.report(rt, frame.seq, { ok: false, code: "invalid" });
      return undefined;
    }
    // The role/state rules mask the input exactly like client prediction does (held hunter, downed survivor).
    const input = { ...frame.input, buttons: frame.input.buttons & allowedButtons(player.role as Role, player.status as SurvivorStatus, phase, this.roundSys.carriedBy(id) !== null) };
    // Stunned (head-jump): no swing, no abilities, no E. Movement is frozen by the shared step itself.
    if ((this.bodies.get(id)?.state.stun ?? 0) > 0) input.buttons &= ~(Button.Attack | Button.Ability1 | Button.Ability2 | Button.Interact);
    // Driving: no abilities (E still gets off).
    if (player.driving) input.buttons &= ~(Button.Ability1 | Button.Ability2);
    // Active survivors (and everyone in the lobby, as warm-up) may transform; the hunter never.
    const mayTransform = player.alive && !player.driving && (this.match.inRound ? player.role === "survivor" && player.status === "active" : phase !== "ended" && player.role === "none");
    if ((input.buttons & Button.Attack) !== 0 && (rt.prevButtons & Button.Attack) === 0) this.swing(id, input, tick);
    if ((input.buttons & Button.Ability1) !== 0 && (rt.prevButtons & Button.Ability1) === 0) this.ability1(id, rt, frame.seq, input, tick);
    if ((input.buttons & Button.Interact) !== 0 && (rt.prevButtons & Button.Interact) === 0) {
      rt.pressedInteract = true;
      if (rt.pressedSeq === null) rt.pressedSeq = frame.seq;
    }
    if (frame.target !== undefined) {
      if (mayTransform && HealthRules.mayDisguise(player, tick)) {
        const result = this.propSystem.transform(id, frame.target, input, tick);
        const size = this.bodies.get(id)?.form.type?.size;
        if (result.ok && result.changed && size) HealthRules.disguise(player, size, tick);
        this.report(rt, frame.seq, result);
      } else this.report(rt, frame.seq, { ok: false, code: mayTransform ? "disguise_broken" : "invalid" });
    } else if ((input.buttons & Button.Revert) !== 0) {
      const result = this.propSystem.revert(id, input, tick);
      if (result.ok && result.changed) HealthRules.undisguise(player);
      // Holding R retries every frame (e.g. until a mid-air prop lands); only a fresh press reports a refusal.
      if ((rt.prevButtons & Button.Revert) === 0) this.report(rt, frame.seq, result);
    }
    rt.prevButtons = input.buttons;
    return this.stepBody(id, input);
  }

  /** Everyone in the round is probed at the same pace, whatever their role or disguise: a probe tells its receiver nothing. */
  private measurePings(): void {
    if (!this.match.inRound) return;
    const now = performance.now();
    for (const [id, rt] of this.runtime) {
      const p = this.players.get(id);
      if (!p?.connected || (p.role !== "hunter" && p.role !== "survivor")) continue;
      const probe = rt.ping.probe(now);
      if (probe !== null) rt.client.send(ServerMessage.Probe, probe);
    }
  }

  /** A player's round trip in ticks, as measured (0: not yet, or they don't answer). */
  private readonly pingTicks = (id: string): number => (this.runtime.get(id)?.ping.ms ?? 0) / FIXED_DT_MS;

  /** A hunter swing (rising edge of the Attack button), fully validated and resolved here. */
  private swing(id: string, input: { buttons: number; yaw: number; pitch: number }, tick: number): void {
    const actors = this.actorMap();
    const result = this.combat.swing(id, input, tick, actors, this.match.active, this.pingTicks(id));
    if (!result.ok) return;
    // Identical for a wall, an ordinary prop, a decoy or a disguised player.
    const msg: AttackMessage = { by: id, impact: result.impact ? [result.impact.x, result.impact.y, result.impact.z] : null };
    // Only to those who can see the hunter (or are close enough to hear the swing).
    const hb = this.bodies.get(id)!.state;
    for (const [rid, rt] of this.runtime) {
      const rb = this.bodies.get(rid)?.state;
      const near = !!rb && Math.hypot(rb.x - hb.x, rb.y - hb.y, rb.z - hb.z) <= ATTACK_HEARING_RADIUS;
      if (rid === id || near || this.visibility.seesBody(rid, id) || !this.match.inRound) rt.client.send(ServerMessage.Attack, msg);
    }
    const birds = this.propActions.struck(tick, result.impact, result.victim);
    if (birds) this.sendPropEvent({ kind: "birds", at: [birds.x, birds.y, birds.z] }, birds.body);
    if (!result.victim) return;
    const rider = this.players.get(result.victim);
    if (rider?.driving) {
      // One hit knocks the driver off (BALANCE.tractor.knockOffDamage), thrown clear of the hunter.
      this.dismount(rider, result.victim, tick, "hit");
      const vb = this.bodies.get(result.victim);
      if (vb && !result.downed) {
        const m = BALANCE.melee;
        applyKnockback(this.bodies.get(id)!, vb, m.knockbackHorizontal, m.knockbackVertical, m.knockbackTilt);
      }
    }
    this.hurt(id, result.victim, result.damage, actors.get(result.victim)!, tick);
    if (result.downed) {
      this.roundSys.down(result.victim, actors.get(result.victim)!, tick, this.fx);
      this.downInHumanForm(result.victim, tick);
    }
  }

  /**
   * A downed survivor drops their disguise: they go down in human form where the copy was
   * (or nearby). Decoys never get here: they are gone (RoundSystem.down).
   */
  private downInHumanForm(id: string, tick: number): void {
    const p = this.players.get(id);
    if (!p) return;
    HealthRules.freshDisguise(p);
    if (this.propSystem.propOf(id) === NO_PROP) return;
    const yaw = this.runtime.get(id)?.queue.lastInput.yaw ?? 0;
    if (!this.propSystem.breakDisguise(id, yaw, tick)) this.propSystem.forceRelease(id, tick);
    HealthRules.undisguise(p);
    p.prop = NO_PROP;
    const body = this.bodies.get(id);
    if (body) this.writeMove(p, body.state);
    this.flushProps();
  }

  /**
   * Health rules each tick (server-side only): a broken disguise that had no
   * room to turn back yet tries again; human health regenerates slowly.
   */
  private updateHealth(tick: number): void {
    for (const [id, p] of this.players) {
      if (p.breakPending) this.breakDisguise(id, tick);
      HealthRules.regen(p, tick, this.match.active);
    }
  }

  /** A disguise ran out of health: back to human form (or as soon as there is room). */
  private breakDisguise(id: string, tick: number): void {
    const p = this.players.get(id);
    const rt = this.runtime.get(id);
    if (!p) return;
    if (p.status !== "active" || !p.alive) {
      p.breakPending = false;
      return;
    }
    const yaw = rt?.queue.lastInput.yaw ?? 0;
    if (!this.propSystem.breakDisguise(id, yaw, tick)) return;
    HealthRules.undisguise(p);
    p.prop = NO_PROP;
    const body = this.bodies.get(id);
    if (body) this.writeMove(p, body.state);
    this.flushProps();
  }

  /**
   * Tells the hunter the health of whoever they hit this tick, named by what the hunter
   * receives for them. After updateVisibility, so a disguise that just broke or a survivor who
   * went down is already named as the body they now are. A target the hunter isn't sent is skipped.
   * So is a broken disguise with no room to turn back: hits reach the human in it. The hit that destroyed
   * a decoy still counts, under the key the hunter knew it by when they struck.
   */
  private reportHits(): void {
    for (const h of this.hits) {
      const destroyed = h.decoyKey !== null && !this.decoyKeys.has(h.victim);
      const key = h.decoyKey ?? this.copyKeys.get(h.victim)?.key;
      const seen = destroyed || (key ? this.visibility.visible(h.hunter)?.entities.has(key) : this.visibility.seesBody(h.hunter, h.victim));
      if (!seen || (key && !h.pool)) continue;
      const msg: HitMessage = { target: key ?? h.victim, damage: h.damage, health: h.health, max: h.max };
      this.runtime.get(h.hunter)?.client.send(ServerMessage.Hit, msg);
    }
    this.hits.length = 0;
  }

  /** After a hit (swing or slam): note it for the hunter (reportHits), tell the victim (players only), sync the push, interrupt channels. */
  private hurt(hunterId: string, victimId: string, damage: number, victim: RoundPlayer & Combatant, tick: number): void {
    const hunterBody = this.bodies.get(hunterId)!;
    const vb = this.bodies.get(victimId);
    const player = this.players.get(victimId);
    const decoyKey = this.decoyKeys.get(victimId) ?? null;
    this.hits.push({ hunter: hunterId, victim: victimId, pool: victim.poolHit === true, decoyKey, ...seenByHunter(victim, damage) });
    if (player) {
      const broke = HealthRules.hurt(player, tick);
      if (broke) this.breakDisguise(victimId, tick);
      const hurt: HurtMessage = { damage, health: player.health, fromX: hunterBody.state.x, fromZ: hunterBody.state.z, propHealth: player.propHealth, disguiseBroken: broke };
      this.runtime.get(victimId)?.client.send(ServerMessage.Hurt, hurt);
      if (vb) this.writeMove(player, vb.state);
    } else {
      this.flushEntities();
    }
    this.roundSys.interrupt(victimId, victim);
    if (player) this.stopMilking(player);
  }

  /** Q: the hunter scans, a survivor drops a decoy. */
  private ability1(id: string, rt: PlayerRuntime, seq: number, input: { yaw: number }, tick: number): void {
    const p = this.players.get(id);
    if (!p) return;
    if (p.role === "hunter") {
      const players = this.playerMap();
      const r = this.abilities.scan(id, p, input.yaw, tick, players, this.match.active);
      if (!r.ok) return;
      const msg: ScanResultMessage = { count: r.count, quadrants: r.quadrants };
      rt.client.send(ServerMessage.Scan, msg);
      const detected = new Set(r.detected);
      players.forEach((q, qid) => {
        if (q.role === "survivor") this.sendTo([qid], { kind: "scanned", detected: detected.has(qid) });
      });
      return;
    }
    const r = this.abilities.placeDecoy(id, p, tick, this.match.inRound);
    if (!r.ok) {
      this.report(rt, seq, { ok: false, code: r.code });
      return;
    }
    p.decoysLeft = this.abilities.decoysLeft(id);
    this.flushEntities();
  }

  private stepBody(id: string, input: { buttons: number; yaw: number; pitch: number }): MoveState | undefined {
    const before = this.bodies.get(id)?.state.skillTicks ?? 0;
    const move = this.bodies.step(id, input, FIXED_DT, this.players.get(id)?.status === "downed", this.roundSys.carriedBy(id) !== null);
    // A slam just started: resolve the shockwave at once (the movement step owns the cooldown and the recovery).
    if (move && this.bodies.get(id)?.form.params.skill?.kind === "slam" && before === 0 && move.skillTicks > 0) this.slam(id);
    // Safety net: anyone who somehow leaves the world goes back to a free spawn point, as a human.
    if (move && move.y < this.bodies.map.killY) {
      this.propSystem.forceRelease(id, this.state.tick);
      this.bodies.placeAt(id, this.spawns.lobbySpot(this.animalBodies(), new Set([id])), move.heading);
    }
    return move;
  }

  /** Ground Slam shockwave: knockback, a little damage, a nearby light flicker. */
  private slam(id: string): void {
    const tick = this.state.tick;
    if (!this.match.active) return;
    const actors = this.actorMap();
    for (const hit of this.abilities.slam(id, tick, actors)) {
      const actor = actors.get(hit.id)!;
      this.hurt(id, hit.id, hit.damage, actor, tick);
      if (hit.downed) this.roundSys.down(hit.id, actor, tick, this.fx);
    }
    const b = this.bodies.get(id)!;
    const L = BALANCE.environment.lights;
    this.interactions.flicker(tick, L.flickerSlamTicks, this.interactions.groupsNear(this.bodies.map.lights, [b.state.x, b.state.y, b.state.z], L.slamFlickerRadius));
  }

  /** A lobby / voice refusal for one player (seq 0: not tied to an input frame). */
  private notice(id: string, code: NoticeMessage["code"]): void {
    const msg: NoticeMessage = { code, seq: 0 };
    this.runtime.get(id)?.client.send(ServerMessage.Notice, msg);
  }

  /** Sends each player their voice peer list when it changes (see VoiceSystem). */
  private updateVoice(): void {
    this.voice.update(this.match.phase, this.state.voiceGlobal, this.players, (id, peers) => {
      this.runtime.get(id)?.client.send(ServerMessage.VoicePeers, peers);
    });
  }

  /**
   * Relays a WebRTC signal to its peer, only if the pair may talk right now
   * (a "bye" always goes through, so a revoked pair can hang up). Audio never
   * touches the server.
   */
  private relayVoice(from: string, raw: unknown): void {
    const sig = parseVoiceSignal(raw);
    const rt = this.runtime.get(from);
    if (!sig || !rt) {
      if (rt && ++rt.violations > MAX_VIOLATIONS) rt.client.leave(CloseCode.WITH_ERROR, "malformed voice signal");
      return;
    }
    const target = this.runtime.get(sig.to);
    if (!target) return;
    if (sig.kind !== "bye" && !this.voice.allowed(from, sig.to)) return;
    const out: VoiceSignalIn = sig.kind === "ice" ? { from, kind: "ice", candidates: sig.candidates }
      : sig.kind === "bye" ? { from, kind: "bye" }
      : { from, kind: sig.kind, sdp: sig.sdp };
    target.client.send(ServerMessage.VoiceSignal, out);
  }

  /**
   * Hunter proximity for each survivor, from the authoritative positions: a
   * coarse level (never a distance or direction), sent only to that survivor,
   * only when it changes and at most every few ticks. Zero outside a round,
   * for anyone not in play, and when there is no hunter.
   */
  private updateDread(tick: number): void {
    let hx = 0, hy = 0, hz = 0, hunter = false;
    if (this.match.inRound) {
      const hb = this.bodies.get(this.match.hunter);
      if (hb && this.players.has(this.match.hunter)) { hx = hb.state.x; hy = hb.state.y; hz = hb.state.z; hunter = true; }
    }
    for (const [id, p] of this.players) {
      let level = 0;
      if (hunter && p.role === "survivor" && (p.status === "active" || p.status === "downed" || p.status === "captured")) {
        const b = this.bodies.get(id);
        if (b) level = dreadLevel(Math.hypot(b.state.x - hx, b.state.y - hy, b.state.z - hz));
      }
      if (level === p.dreadSent || !p.connected) continue;
      if (tick - p.dreadSentTick < PROXIMITY.minIntervalTicks) continue; // sent again on a later tick
      p.dreadSent = level;
      p.dreadSentTick = tick;
      this.runtime.get(id)?.client.send(ServerMessage.Dread, level);
    }
  }

  private report(rt: PlayerRuntime, seq: number, result: ActionResult): void {
    if (result.ok) return;
    const msg: NoticeMessage = { code: result.code, seq };
    rt.client.send(ServerMessage.Notice, msg);
  }

  /** Mirrors changed prop records into the synchronised state. */
  private flushProps(): void {
    for (const id of this.propSystem.dirty) {
      const rec = this.propSystem.records[id]!;
      const prop = this.state.props.at(id);
      if (prop) this.writeProp(prop, rec.pose);
    }
    this.propSystem.dirty.clear();
    for (const id of this.propActions.dirtyProps) {
      const prop = this.state.props.at(id);
      if (prop) set(prop, "flags", this.propActions.propFlags[id]!);
    }
    this.propActions.dirtyProps.clear();
  }

  private writeProp(prop: PropState, pose: { x: number; y: number; z: number; yaw: number }): void {
    prop.x = pose.x;
    prop.y = pose.y;
    prop.z = pose.z;
    prop.yaw = pose.yaw;
  }

  /** Takes a driver off whichever vehicle they are driving. */
  private dismount(p: PlayerRecord, id: string, tick: number, reason: RideEnd["reason"]): void {
    const v = this.truck.driver === id ? this.truck : this.tractor;
    if (v.driver === id) this.endRide(v, v.dismount(p, tick), id, reason);
  }

  /** A ride ended (`at`: where the vehicle parked): the driver's body is human again; tell everyone. */
  private endRide(v: TractorSystem, at: TractorPose | null, id: string, reason: RideEnd["reason"]): void {
    if (!at) return;
    const p = this.players.get(id), body = this.bodies.get(id);
    if (p && body) this.writeMove(p, body.state);
    this.sendEvent({ kind: v === this.truck ? "truck_off" : "tractor_off", who: id, reason, at: [at.x, at.y, at.z] });
    this.flushVehicles();
  }

  /** New round / back to the lobby: the vehicles go home, the pickup runs again and everyone gets their tractor ride back. */
  private resetVehicles(tick: number): void {
    this.tractor.reset(this.players, tick);
    this.truck.reset(this.players, tick);
    this.players.forEach((p, id) => {
      p.driving = false; p.truck = false; p.tractorUsed = false; p.tractorFuel = 0;
      const body = this.bodies.get(id);
      if (body) this.writeMove(p, body.state);
    });
    this.flushVehicles();
  }

  /**
   * The room state is public, so a pose is only written while the vehicle is parked.
   * Driven, it is where the driver is: clients draw it from the driver's body, which
   * the visibility system sends only to those allowed to know.
   */
  private flushVehicles(): void {
    const t = this.tractor.pose, st = this.state, driver = this.tractor.driver;
    if (driver === null) {
      set(st, "tractorX", Math.fround(t.x)); set(st, "tractorY", Math.fround(t.y)); set(st, "tractorZ", Math.fround(t.z));
      set(st, "tractorHeading", Math.fround(t.heading));
    }
    set(st, "tractorDriver", driver ?? "");
    const k = this.truck.pose;
    if (this.truck.driver === null) {
      set(st, "truckX", Math.fround(k.x)); set(st, "truckY", Math.fround(k.y)); set(st, "truckZ", Math.fround(k.z));
      set(st, "truckHeading", Math.fround(k.heading));
    }
    set(st, "truckDriver", this.truck.driver ?? "");
    set(st, "truckDead", this.truck.dead);
  }

  /**
   * The farm dog: survivors in play are its targets, in an active round only (it just wanders
   * otherwise). Never the hunter. Those it picks or drops are told; nobody else is.
   */
  private updateDog(tick: number): void {
    if (this.calmDog) return; // stays lying where the round put it
    this.dogTargets.clear();
    const people: Array<{ x: number; z: number }> = [];
    for (const [id, p] of this.players) {
      const body = this.bodies.get(id);
      if (!body || !p.connected || !p.alive || p.lineup || p.driving) continue;
      const m = body.state, feet = m.y + body.form.centerToBase;
      const disguised = p.prop !== NO_PROP;
      if (!disguised && p.status !== "captured" && p.status !== "carried" && p.status !== "escaped" && Math.abs(feet) < 1) people.push(m);
      if (!this.match.active || p.role !== "survivor" || p.status !== "active" || p.protectedUntil > tick) continue;
      this.dogTargets.set(id, { x: m.x, y: feet, z: m.z, radius: body.form.shape.radius, speed: Math.hypot(m.vx, m.vz), disguised, health: p.health });
    }
    const ev = this.dog.update(tick, this.dogTargets, people, (except) => this.groundObstacles(except));
    if (ev?.kind === "bite") this.dogBite(ev.id, tick);
    else if (ev) this.sendTo([ev.id], { kind: ev.kind === "chase" ? "dog_chase" : "dog_lost" });
    this.flushDog();
  }
  private readonly dogTargets = new Map<string, DogTarget>();

  /** What the animals walk round. Copies and decoys count exactly like originals, so their paths give nobody away. */
  private *groundObstacles(except: string | null, self?: HorseSystem): Iterable<GroundObstacle> {
    const low = (y: number) => y > -0.6 && y < 1;
    const props = this.bodies.map.props;
    for (let i = 0; i < props.length; i++) {
      const p = this.state.props[i]!;
      const r = propType(props[i]!.type).collision.radius;
      if (low(p.y)) yield { x: p.x, z: p.z, hx: r, hz: r };
    }
    const copies = [...this.players].filter(([id, p]) => p.prop !== NO_PROP && p.alive && id !== except).map(([id]) => id);
    for (const id of [...copies, ...this.abilities.decoys.keys()]) {
      const b = this.bodies.get(id);
      if (!b?.form.type || !low(b.state.y + b.form.centerToBase)) continue;
      const r = b.form.type.collision.radius;
      yield { x: b.state.x, z: b.state.z, hx: r, hz: r };
    }
    for (let i = 0; i < this.bodies.map.interactives.doors.length; i++) {
      const { center, half } = doorLeafBox(this.bodies.map.interactives.doors[i]!, this.interactions.doorOpen(i));
      yield { x: center[0], z: center[2], hx: half[0], hz: half[2] };
    }
    for (const h of this.horses) if (h !== self) yield { x: h.x, z: h.z, hx: 1, hz: 1 };
    for (const v of [this.tractor, this.truck]) yield { x: v.pose.x, z: v.pose.z, hx: 1.5, hz: 1.5 };
  }

  /** The horses: they see people in human form only (not the one on their back). */
  private updateHorses(tick: number): void {
    const people: Array<{ x: number; z: number; speed: number }> = [];
    for (const [id, p] of this.players) {
      const m = this.bodies.get(id)?.state;
      if (!m || !p.connected || !p.alive || p.lineup || p.riding || p.prop !== NO_PROP || p.status === "captured" || p.status === "carried" || p.status === "escaped" || Math.abs(m.y) > 3) continue;
      people.push({ x: m.x, z: m.z, speed: Math.hypot(m.vx, m.vz) });
    }
    for (const h of this.horses) h.update(tick, people, () => this.groundObstacles(null, h));
    for (const [id, p] of this.players) if (p.riding) this.holdRider(id, p, tick);
    this.flushHorses();
  }

  /** In normal form, up and about, hands free. */
  private mayRide(id: string, p: PlayerRecord): boolean {
    if (!p.connected || !p.alive || p.prop !== NO_PROP || p.lineup || p.role === "spectator") return false;
    if (this.match.inRound && p.role === "survivor" && p.status !== "active") return false;
    return p.role !== "hunter" || this.roundSys.carriedBy(id) === null;
  }

  /** E beside a horse, in human form: up onto its back (holdRider keeps them there). True if the press was used. */
  private tryHorse(id: string, p: PlayerRecord, tick: number): boolean {
    const body = this.bodies.get(id);
    if (!body || p.riding || !this.mayRide(id, p)) return false;
    const m = body.state;
    if (!m.grounded || m.stun > 0 || m.skillTicks > 0 || Math.abs(m.y + body.form.centerToBase) > 0.5) return false;
    const far = (h: HorseSystem) => Math.hypot(h.x - m.x, h.z - m.z);
    const horse = this.horses.filter((h) => h.approachable && far(h) <= BALANCE.horse.mountRange).sort((a, b) => far(a) - far(b))[0];
    if (!horse) return false;
    this.roundSys.consume(id);
    horse.mount(tick);
    p.riding = this.horses.indexOf(horse) + 1;
    return true;
  }

  /** Keeps a rider on the horse's back, until it throws them over its tail. */
  private holdRider(id: string, p: PlayerRecord, tick: number): void {
    const B = BALANCE.horse, body = this.bodies.get(id), horse = this.horses[p.riding - 1];
    if (!body || !horse) { p.riding = 0; return; }
    const m = body.state, seat = horsePoint(horse, HORSES.seat);
    if (!this.mayRide(id, p)) {
      // Struck down in the saddle: they drop where they are. Gone from the game: they are left standing there.
      p.riding = 0;
      if (!p.connected) { this.bodies.placeAt(id, [seat.x, 0, seat.z], m.heading); this.writeMove(p, m); }
      return;
    }
    this.bodies.placeAt(id, [seat.x, HORSES.saddle, seat.z], horse.heading);
    if (horse.flings(tick)) {
      p.riding = 0;
      this.bodies.placeAt(id, [seat.x, HORSES.saddle + 0.3, seat.z], horse.heading); // it is up on its hind legs
      m.vx = Math.fround(Math.sin(horse.heading) * B.throwHorizontal);
      m.vz = Math.fround(Math.cos(horse.heading) * B.throwHorizontal);
      m.vy = B.throwVertical;
      m.stun = B.throwStunTicks;
      // Survivors in a round only: the hunter can't be hurt. The client shows it as they land (horse_threw).
      if (this.match.active && p.role === "survivor") {
        const damage = takeDamage(p, B.throwDamage, B.minHealth);
        if (damage > 0) HealthRules.hurt(p, tick);
      }
      for (const rid of this.runtime.keys()) if (rid === id || !this.match.inRound || this.visibility.seesBody(rid, id)) this.sendTo([rid], { kind: "horse_threw", who: id });
    }
    this.writeMove(p, m);
  }

  /** The animals as people and vehicles bump into them. */
  private animalBodies(): PushBody[] {
    this.horses.forEach((h, i) => horseBody(h, this.animals[i]!));
    dogBody(this.dog, this.animals[this.horses.length]!);
    return this.animals;
  }
  private readonly animals: PushBody[] = [...HORSES.home, DOG].map(() => ({ x: 0, z: 0, bottom: 0, top: 0, radius: 0 }));

  private flushHorses(): void {
    this.horses.forEach((h, i) => {
      const s = this.state.horses.get(HORSE_KEYS[i]!)!;
      set(s, "x", Math.fround(h.x)); set(s, "y", h.y); set(s, "z", Math.fround(h.z)); set(s, "heading", Math.fround(h.heading));
      set(s, "mode", h.mode); set(s, "neighs", h.neighs);
    });
  }

  /** Cows in their stalls, and whoever is milking one. The only person a cow notices is the hunter (always in human form). */
  private updateCows(tick: number): void {
    const hunters = this.match.active ? [...this.players].filter(([, p]) => p.role === "hunter" && p.alive && p.connected).map(([id]) => this.bodies.get(id)?.state) : [];
    this.cows.forEach((cow, i) => {
      const c = COWS[i]!;
      cow.update(tick, Math.min(Infinity, ...hunters.map((m) => (m && Math.abs(m.y) < 2.4 ? Math.hypot(m.x - c.x, m.z - c.z) : Infinity))));
    });
    for (const [id, p] of this.players) if (p.milking) this.holdMilker(id, p, tick);
    this.flushCows();
  }

  private mayMilk(p: PlayerRecord): boolean {
    if (!p.connected || !p.alive || p.prop !== NO_PROP || p.lineup) return false;
    return this.match.inRound ? p.role === "survivor" && p.status === "active" : this.match.phase !== "ended" && p.role === "none";
  }

  /** E beside a cow, in human form: hay in its trough, or down on the stool to milk it. True if the press was used. */
  private tryCow(id: string, p: PlayerRecord, tick: number): boolean {
    const body = this.bodies.get(id);
    if (!body || !this.mayMilk(p)) return false;
    const m = body.state;
    if (!m.grounded || m.stun > 0 || Math.abs(m.y + body.form.centerToBase) > 0.5) return false;
    const near = cowInReach(m.x, m.z);
    if (!near) return false;
    const cow = this.cows[near.index]!, def = COWS[near.index]!;
    if (near.kind === "feed") {
      const t = cowTrough(def);
      if (!this.interactions.openGround(m, t) || !cow.feed(tick)) return false;
      this.roundSys.consume(id);
      for (const rid of this.runtime.keys()) {
        const o = this.bodies.get(rid)?.state;
        if (o && Math.hypot(o.x - t.x, o.z - t.z) <= BALANCE.cow.feedHearRadius) this.sendTo([rid], { kind: "hay", at: [t.x, 0.6, t.z] });
      }
      return true;
    }
    const stool = cowStool(def);
    if (p.milked || cow.milker !== null || !this.interactions.openGround(m, stool)) return false;
    this.roundSys.consume(id);
    cow.milk(id, tick);
    p.milking = near.index + 1;
    p.milkSince = tick;
    p.drinking = false;
    return true;
  }

  /** Keeps a milker on the stool until the bucket is empty. */
  private holdMilker(id: string, p: PlayerRecord, tick: number): void {
    const body = this.bodies.get(id), c = COWS[p.milking - 1], M = BALANCE.milk;
    if (!body || !c || !this.mayMilk(p)) return this.stopMilking(p);
    const stool = cowStool(c), since = tick - p.milkSince;
    this.bodies.placeAt(id, [stool.x, 0, stool.z], stool.yaw);
    this.writeMove(p, body.state);
    p.drinking = since >= M.milkTicks;
    if (since < M.milkTicks + M.drinkTicks) return;
    // Warm-up: for practice, and as often as they like.
    if (this.match.inRound) {
      p.milkHealth = M.health;
      p.milked = true;
    }
    this.stopMilking(p);
  }

  /** Up from the stool, done or not (a survivor who didn't finish can start again). */
  private stopMilking(p: PlayerRecord): void {
    const cow = this.cows[p.milking - 1];
    if (cow) cow.milker = null;
    p.milking = 0;
    p.drinking = false;
  }

  private resetCows(tick: number): void {
    for (const c of this.cows) c.reset(tick);
    for (const p of this.players.values()) {
      p.milking = 0; p.drinking = false;
      p.milkHealth = p.milkSaved = 0; p.milked = false;
    }
  }

  private flushCows(): void {
    this.cows.forEach((c, i) => {
      const s = this.state.cows.get(COW_KEYS[i]!)!;
      set(s, "mode", c.mode); set(s, "moos", c.moos);
    });
  }

  /** A bite: a little human health, never below BALANCE.dog.minHealth; on a disguise, wear on its pool and no such floor. It doesn't stop what they are doing. */
  private dogBite(id: string, tick: number): void {
    const p = this.players.get(id);
    if (!p) return;
    const damage = takeDamage(p, BALANCE.dog.biteDamage, BALANCE.dog.minHealth);
    if (damage <= 0) return;
    const broke = HealthRules.hurt(p, tick);
    if (broke) this.breakDisguise(id, tick);
    const hurt: HurtMessage = { damage, health: p.health, fromX: this.dog.x, fromZ: this.dog.z, propHealth: p.propHealth, disguiseBroken: broke, by: "dog" };
    this.runtime.get(id)?.client.send(ServerMessage.Hurt, hurt);
  }

  private flushDog(): void {
    const s = this.state.dogs.get(DOG.key)!, d = this.dog;
    set(s, "x", Math.fround(d.x)); set(s, "y", d.y); set(s, "z", Math.fround(d.z)); set(s, "heading", Math.fround(d.heading));
    set(s, "mode", d.mode); set(s, "barks", d.barks); set(s, "bites", d.bites);
  }

  /**
   * Bodies don't overlap (BALANCE.bodyPush): players on the farm in human or prop
   * form and decoys are pushed apart after everyone has moved. Not the downed,
   * carried, caged or out of play, tractor drivers, players in the lineup or
   * frozen (disconnected) ones. Pushes happen only at touching range, where both
   * sides already receive each other's bodies, so nothing hidden is revealed.
   * Then the dog and the horses, which are solid: to all of these and to whoever is
   * driving, but to a disguised player only while that one moves (blockedByAnimals).
   */
  private separateBodies(): void {
    const ids = this.pushIds, drivers: string[] = [];
    ids.length = 0;
    for (const [id, p] of this.players) {
      if (!p.connected || !p.alive || p.lineup || p.riding) continue;
      if (p.driving) { drivers.push(id); continue; }
      if (p.status === "downed" || p.status === "carried" || p.status === "captured" || p.status === "escaped" || p.status === "eliminated") continue;
      ids.push(id);
    }
    for (const id of this.abilities.decoys.keys()) ids.push(id);
    const moved = this.bodies.separate(ids);
    for (const id of new Set([...moved, ...this.bodies.blockByAnimals([...ids, ...drivers], this.animalBodies())])) {
      const p = this.players.get(id);
      const body = this.bodies.get(id);
      if (p && body) this.writeMove(p, body.state);
    }
  }
  private readonly pushIds: string[] = [];

  private writeMove(player: PlayerRecord, m: MoveState): void {
    player.x = m.x;
    player.y = m.y;
    player.z = m.z;
    player.vx = m.vx;
    player.vy = m.vy;
    player.vz = m.vz;
    player.grounded = m.grounded;
    player.heading = m.heading;
    player.tiltX = m.tiltX;
    player.tiltZ = m.tiltZ;
    player.tiltVX = m.tiltVX;
    player.tiltVZ = m.tiltVZ;
    player.skillCd = m.skillCd;
    player.skillTicks = m.skillTicks;
    player.stun = m.stun;
    player.stamina = m.stamina;
    player.winded = m.winded;
    player.pose = m.pose;
    player.poseTicks = m.poseTicks;
    player.rollHeld = m.rollHeld;
    player.jumpHeld = m.jumpHeld;
    player.airJumped = m.airJumped;
    player.steer = m.steer;
  }

  private lowestFreeColorIndex(): number {
    const used = new Set<number>();
    this.players.forEach((p) => used.add(p.colorIndex));
    for (let i = 0; i < PLAYER_COLORS.length; i++) if (!used.has(i)) return i;
    return 0;
  }
}
