import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import {
  BALANCE,
  Button,
  ClientMessage,
  FARM_MAP,
  FIXED_DT,
  FIXED_DT_MS,
  NO_PROP,
  PROP_RULES,
  allowedButtons,
  SIM_TICKS_PER_INPUT_SEND,
  encodeInputFrame,
  formSpec,
  propType,
  rayUprightCylinder,
  viewDirection,
  viewOrigin,
  viewRayHit,
  type AttackMessage,
  type FormSpec,
  type HurtMessage,
  type InputFrame,
  type MoveInput,
  type NetPlayer,
  type NetProp,
  type NetRoomState,
  type NoticeMessage,
  type Role,
  type RoundEventMessage,
  type SurvivorStatus,
  type ScanResultMessage,
  type SkillCheckMessage,
  PLAYER_CENTER_HEIGHT,
  SLAM_SKILL,
  doorCenter,
} from "@niddynight/shared";
import type { RoundView } from "../world/RoundView.js";
import type { EnvironmentViews } from "../world/Environment.js";
import { AbilityFx } from "../fx/AbilityFx.js";
import { coarseStatus, copyBody, entityAsPlayer, makeMe, seenPlayer, type Me } from "../networking/views.js";
import type { LocalSource } from "../player/LocalPlayer.js";
import type { QualitySettings } from "./quality.js";
import { FirstPersonLook } from "../camera/FirstPersonLook.js";
import { Effects } from "../fx/Effects.js";
import { NetworkClient } from "../networking/NetworkClient.js";
import { ServerClock } from "../networking/ServerClock.js";
import { KeyboardInput } from "../player/KeyboardInput.js";
import { LocalPlayer } from "../player/LocalPlayer.js";
import { RemotePlayer, SWING_SECONDS } from "../player/RemotePlayer.js";
import type { CrosshairState, Hud } from "../ui/Hud.js";
import type { PropView } from "../world/PropView.js";
import type { Renderer } from "./Renderer.js";

/** Don't simulate more than this much catch-up after a stall (e.g. background tab). */
const MAX_FRAME_DT = 0.25;
/** Camera glide between first person (human) and third person (prop) when changing form. */
const CAMERA_BLEND_S = 0.45;
/** Third-person camera: pulls in instantly in front of a wall, eases back out at this rate (1/s). */
const CAMERA_EASE_OUT = 5;
/** Spectator camera distance behind the watched player. */
const SPECTATE_DISTANCE = 4;
/** After sending a transform, further clicks are ignored until the server answers (or this long passes). */
const ACTION_WAIT_MS = 700;
/** Swing cooldown as the client sees it (a little longer than the server's, so a local swing is never refused). */
const SWING_COOLDOWN_MS = (BALANCE.melee.cooldownTicks / 60) * 1000 + 60;

const NOTICE_TEXT: Record<NoticeMessage["code"], string> = {
  invalid: "You can't become that",
  taken: "Someone is already that prop",
  out_of_range: "Too far away",
  not_visible: "Can't see it from here",
  no_room: "Not enough room for that here",
  cooldown: "Too fast — wait a moment",
  no_exit: "No room to stand up here",
  not_disguised: "Disguise yourself first (a decoy copies your prop)",
  decoy_limit: "No decoys left",
  decoy_spot: "No room for a decoy here",
};

const RESULT_TEXT: Record<string, string> = {
  escaped: "Survivors escaped through the doors",
  all_captured: "Every survivor was captured",
  time_up: "Time ran out",
  hunter_left: "The hunter left the match",
  not_enough_players: "Not enough players to continue",
};
const ACTION_TEXT: Record<string, string> = { objective: "Working", capture: "Capturing", rescue: "Rescuing", escape: "Escaping" };
/** Hunter slam: skill ticks left at the moment of impact (wind-up over). */
const SLAM_IMPACT_AT = SLAM_SKILL.ticks - (SLAM_SKILL as { windupTicks: number }).windupTicks;
const SLAM_WINDUP = (SLAM_SKILL as { windupTicks: number }).windupTicks;
const AB = BALANCE.abilities;
const ENV = BALANCE.environment;
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * One joined room: owns the local player, remote players, input sampling and
 * the fixed-timestep loop. Created on join, disposed on leave.
 *
 * Data flow:
 *   keyboard + mouse -> MoveInput (every 1/60 s) -> LocalPlayer.predict()
 *                                              \-> batched to server (30 msg/s)
 *   server patch (30/s) -> LocalPlayer.reconcile() + RemotePlayer snapshots
 *
 * Roles: in the lobby everyone is a warm-up human (Enter = ready). In a match
 * the hunter's left click swings (server-judged), survivors' left click
 * transforms. Eliminated players and late joiners spectate.
 */
export class GameSession {
  private readonly keyboard = new KeyboardInput();
  private readonly look: FirstPersonLook;
  private readonly clock = new ServerClock();
  private readonly remotes = new Map<string, RemotePlayer>();
  private readonly effects: Effects;
  private local: LocalPlayer | null = null;
  private accumulator = 0;
  private ticks = 0;
  private outbox: InputFrame[] = [];
  private lastServerTick = -1;
  private pingTimer: number;
  private readonly renderPos = { x: 0, y: 0, z: 0 };
  private readonly renderTilt = { x: 0, z: 0 };
  private latestPing = 0;
  private fps = 0;
  private lastDebugUpdate = 0;
  private lastFrameTime = 0;
  private disposed = false;

  /** Latest room state (match phase etc.) and our own networked player. */
  private room: NetRoomState | null = null;
  private me: Me | null = null;
  /** Originals someone is copying right now (from the bodies we receive: teammates, or everyone in the lobby). */
  private readonly occupied = new Set<number>();

  /** Last networked state of every original prop (pose + who is copying it). */
  private readonly propState: NetProp[] = [];
  private readonly forms = new Map<number, FormSpec>();
  private readonly liveCopies = new Set<string>();
  private readonly groundRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  /** A click waiting for the next sim tick (which resolves the target and sends it). */
  private pendingClick = false;
  private actionLockUntil = 0;
  /** Hunter: a swing waiting for the next sim tick, and when the last one was sent. */
  private pendingSwing = false;
  private lastSwingAt = -Infinity;
  private crosshair: CrosshairState = "none";
  private crosshairProp = NO_PROP;
  private camBlend: { from: THREE.Vector3; t: number } | null = null;
  /** Current (smoothed) third-person distance. */
  private camDistance = 0;
  /** Where the camera should be this frame (before any form-change glide). */
  private readonly eye = new THREE.Vector3();
  private lastPrompt = "";
  /** Player being watched while spectating. */
  private spectating = "";
  /** First-person club for the hunter. */
  private readonly viewModel = new THREE.Group();
  private viewSwingT = -1;
  /** Test hook: keep the camera exactly where it is (pixel comparisons). */
  private cameraFrozen = false;

  private readonly propView: PropView;
  private readonly roundView: RoundView;
  private readonly abilityFx = new AbilityFx();
  /** Decoys, interpolated like remote players (no label, no body: drawn as prop copies). */
  private readonly entityTracks = new Map<string, RemotePlayer>();
  private readonly firstPropOfType = new Map<string, number>();
  /** Last seen skill ticks / scan ticks per remote (effects fire on transitions). */
  private readonly remoteSkill = new Map<string, number>();
  private readonly remoteScan = new Map<string, number>();
  private localSkillPrev = 0;
  private myScanSeen = -1;
  private myDecoysLeft = -1;
  /** The skill check on screen (only ever ours), and the last result. */
  private skillCheck: SkillCheckMessage | null = null;
  private skillResult: { ok: boolean; at: number } | null = null;
  /** Hunter: the machine that last banged (failed skill check) and until when it is marked. */
  private bangMark: { objective: number; until: number } | null = null;
  /** Wall-clock end of the latest hunter stun (feedback only; the stun itself is in the predicted move state). */
  private stunUntil = 0;
  private stunned = "";
  private nextStars = 0;
  private shakeT = Infinity;
  private shakeAmp = 0;
  private lastScan: ScanResultMessage | null = null;
  /** Thunder seeds heard (tests: everyone hears the same ones). */
  private readonly thunders: number[] = [];

  constructor(
    private readonly renderer: Renderer,
    private readonly net: NetworkClient,
    private readonly hud: Hud,
    private readonly env: EnvironmentViews,
  ) {
    this.propView = env.props;
    this.roundView = env.round;
    for (const p of FARM_MAP.props) if (!this.firstPropOfType.has(p.type)) this.firstPropOfType.set(p.type, p.id);
    this.look = new FirstPersonLook(renderer.canvas);
    this.look.onLockChanged((locked) => this.hud.showPause(!locked));
    this.keyboard.enabled = true;
    this.effects = new Effects(renderer.scene);
    renderer.scene.add(this.abilityFx.group);
    this.hud.setVolumeUI(this.effects.volume, this.effects.muted, this.effects.ambientVolume, this.effects.effectsVolume);
    this.hud.onReady(() => this.toggleReady());
    env.doors.resync();
    env.devices.resync();
    env.doors.onSwing = (i, open) => {
      const c = doorCenter(FARM_MAP.interactives.doors[i]!);
      this.effects.door(c[0], c[1], c[2], open);
    };
    env.devices.hooks = {
      fired: (d) => {
        const [x, y, z] = d.point;
        if (d.kind === "bell") this.effects.bell(x, y + 1.2, z);
        else if (d.kind === "crates") this.effects.crash(x, y, z);
        else this.effects.tractorChug(x, y + 1.2, z);
      },
      running: (d) => this.effects.tractorChug(d.point[0] + 0.3, d.point[1] + 1.4, d.point[2] - 0.4),
    };
    renderer.canvas.addEventListener("click", this.requestLock);
    window.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("mousedown", this.onMouseDown);

    // Hunter's club in first person (a child of the camera, so the camera joins the scene).
    const wood = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
    const club = new THREE.Group();
    club.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.55, 0.05).translate(0, 0.27, 0), wood));
    club.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.1).translate(0, 0.55, 0), wood));
    club.rotation.set(-0.5, 0, -0.35);
    this.viewModel.add(club);
    this.viewModel.position.set(0.32, -0.42, -0.55);
    this.viewModel.visible = false;
    renderer.camera.add(this.viewModel);
    if (!renderer.camera.parent) renderer.scene.add(renderer.camera);

    this.pingTimer = window.setInterval(() => {
      this.net.ping((ms) => {
        this.latestPing = ms;
        this.hud.setPing(ms);
        this.hud.setNetQuality(ms);
      });
    }, 2000);
  }

  get selfId(): string {
    return this.net.sessionId;
  }

  readonly requestLock = (): void => {
    this.effects.unlockAudio();
    void this.look.requestLock();
  };

  /** In play: alive, not caged, not spectating (escaped / eliminated / joined mid-round). */
  private get inPlay(): boolean {
    return (this.me?.alive ?? true) && this.me?.status !== "captured";
  }

  private get status(): SurvivorStatus {
    return (this.me?.status as SurvivorStatus) ?? "none";
  }

  /** When the latest patch arrived, to estimate the current server tick between patches. */
  private patchAt = 0;
  private workSparkAt = 0;

  /** Current server tick, estimated (patches arrive 30 times a second). */
  private serverTickNow(now: number): number {
    return (this.room?.tick ?? 0) + ((now - this.patchAt) * 60) / 1000;
  }

  private get role(): string {
    return this.me?.role ?? "none";
  }

  /** Apply a decoded server state patch (this client's filtered view of the room). */
  onState(state: NetRoomState): void {
    if (this.disposed) return;
    this.room = state;
    const now = performance.now();
    this.patchAt = now;
    const pub = state.players.get(this.selfId);
    const myBody = state.bodies?.get(this.selfId);
    const myTeam = state.teams?.get(this.selfId);
    this.me = pub ? makeMe(pub, myTeam, myBody) : null;

    // Props first: the prediction world must match before we replay inputs against it.
    state.props.forEach((p, id) => {
      const c = this.propState[id];
      if (c && c.x === p.x && c.y === p.y && c.z === p.z && c.yaw === p.yaw) return;
      this.propState[id] = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
      this.local?.syncProp(id, p);
    });
    this.local?.props.refresh();
    // Doors too: prediction must collide with the leaves the server has.
    if (this.local) {
      state.doors.forEach((d, i) => this.local!.doors.set(i, d.open));
      this.local.doors.refresh();
    }
    // Which originals are being copied right now (only knowable from bodies we receive: teammates, lobby).
    this.occupied.clear();
    state.bodies?.forEach((b, id) => { if (id !== this.selfId && b.prop !== NO_PROP) this.occupied.add(b.prop); });

    if (pub && myBody) {
      const src: LocalSource = { ...copyBody(myBody), role: pub.role, spawnSeq: pub.spawnSeq };
      if (!this.local) {
        this.local = new LocalPlayer(src);
        this.propState.forEach((p, id) => this.local!.syncProp(id, p));
        this.local.props.refresh();
        state.doors.forEach((d, i) => this.local!.doors.set(i, d.open));
        this.local.doors.refresh();
        this.look.yaw = myBody.yaw;
      } else if (this.local.reconcile(src)) {
        this.effects.transformPop(this.renderPos.x, this.renderPos.y - 0.6, this.renderPos.z);
        // Transformed, returned to normal or respawned: glide the camera to the new view.
        this.camBlend = { from: this.renderer.camera.position.clone(), t: 0 };
        this.camDistance = this.local.form.cameraDistance;
        this.actionLockUntil = 0;
      }
    }

    // Remote players: snapshots are stamped with server time so interpolation
    // follows the server's timeline, not packet arrival times.
    const newTick = state.tick !== this.lastServerTick;
    if (newTick) {
      this.lastServerTick = state.tick;
      this.clock.onServerTick(state.tick, now);
    }
    const t = state.tick * FIXED_DT_MS;

    // Diff against the authoritative player map. Keyed by sessionId, so a
    // repeated full-state sync (e.g. after reconnect) can never create duplicates.
    state.players.forEach((p, id) => {
      if (id === this.selfId) return;
      let remote = this.remotes.get(id);
      if (!remote) {
        remote = new RemotePlayer(id, p.colorIndex, p.name);
        remote.setCastShadow(this.env.quality.dynamicShadows !== "none");
        this.remotes.set(id, remote);
        this.renderer.scene.add(remote.root);
      }
      // In the reconnection grace window the server freezes the player: the human
      // body is hidden, but snapshots keep flowing so a prop they control stays put.
      remote.setConnected(p.connected);
      const team = state.teams?.get(id);
      const body = state.bodies?.get(id);
      remote.setPublic(p.role, p.alive, team?.status ?? coarseStatus(p));
      // No body: the server isn't telling us where they are (out of sight, or disguised for the hunter).
      if (!body) remote.setAbsent();
      else if (newTick) remote.pushSnapshot(t, seenPlayer(p, body, team));
    });
    for (const [id, remote] of this.remotes) {
      if (!state.players.get(id)) {
        remote.dispose();
        this.remotes.delete(id);
      }
    }

    // Anonymous moving props (copies and decoys, whatever we're allowed to see), interpolated
    // exactly like a remote disguised player, so they all move the same way.
    state.entities?.forEach((e, key) => {
      let track = this.entityTracks.get(key);
      if (!track) {
        track = new RemotePlayer(key, 0, "");
        this.entityTracks.set(key, track);
      }
      if (newTick) track.pushSnapshot(t, entityAsPlayer(e, this.firstPropOfType.get(e.type) ?? NO_PROP));
    });
    for (const [key, track] of this.entityTracks) {
      if (!state.entities?.get(key)) {
        track.dispose();
        this.entityTracks.delete(key);
      }
    }

    this.hud.updateRoster(state, this.selfId, pub?.role === "hunter");
  }

  /** Graphics quality changed: characters cast real shadows unless shadows are static-only. */
  applyQuality(q: QualitySettings): void {
    for (const r of this.remotes.values()) r.setCastShadow(q.dynamicShadows !== "none");
  }

  /** Hunter only: the Prop Scan result. */
  onScan(msg: ScanResultMessage): void {
    this.lastScan = msg;
    this.hud.showScan(msg.count, msg.quadrants, AB.scan.resultSeconds);
  }

  /** A skill check starts (only ours ever arrives). */
  onSkillCheck(msg: SkillCheckMessage): void {
    this.skillCheck = msg;
    this.skillResult = null;
    this.effects.skillCheckStart();
  }

  /** Needle position (0..1 along the arc) the server would judge for a press made now. */
  private needleNow(c: SkillCheckMessage): number {
    const seq = this.local?.upcomingSeq ?? 0;
    return (seq - c.startSeq - c.leadFrames) / c.travelFrames;
  }

  setVolume(v: number): void {
    this.effects.setVolume(v);
    this.hud.setVolumeUI(this.effects.volume, this.effects.muted, this.effects.ambientVolume, this.effects.effectsVolume);
  }

  setAmbientVolume(v: number): void {
    this.effects.setAmbientVolume(v);
  }

  setEffectsVolume(v: number): void {
    this.effects.setEffectsVolume(v);
  }

  toggleMute(): void {
    const muted = this.effects.toggleMute();
    this.hud.setVolumeUI(this.effects.volume, muted, this.effects.ambientVolume, this.effects.effectsVolume);
    this.hud.flashNotice(muted ? "Sound off (M)" : "Sound on");
  }

  /** The server refused a transform / return-to-normal request. */
  onNotice(msg: NoticeMessage): void {
    this.actionLockUntil = 0;
    this.hud.flashNotice(NOTICE_TEXT[msg.code] ?? "Can't do that");
  }

  /** The hunter swung (us or someone else). Same effect for any surface: nothing is revealed. */
  onAttack(msg: AttackMessage): void {
    if (msg.by !== this.selfId) {
      const r = this.remotes.get(msg.by);
      if (r) {
        r.playSwing();
        this.effects.swing(r.renderPos.x, r.renderPos.y + 0.7, r.renderPos.z);
      }
    }
    if (msg.impact) this.effects.impact(msg.impact[0], msg.impact[1], msg.impact[2]);
  }

  /** Round events: a short line in the feed (and a sound for the big ones). */
  onEvent(e: RoundEventMessage): void {
    if (e.kind === "thunder") {
      this.thunders.push(e.seed ?? 0);
      this.env.lights.thunder(e.seed ?? 0);
      this.effects.thunder(e.seed ?? 0);
      return;
    }
    const name = e.who ? (e.who === this.selfId ? "You" : this.nameOf(e.who) || "Someone") : "";
    const objectiveName = e.objective !== undefined ? FARM_MAP.round.objectives[e.objective]?.name ?? "An objective" : "";
    const hunter = this.role === "hunter";
    const R = FARM_MAP.round;
    const prison = e.prison !== undefined ? R.prisons[e.prison] : undefined;
    const prisonName = prison?.name ?? "a prison";
    const text: Record<Exclude<RoundEventMessage["kind"], "thunder">, string> = {
      scanned: e.detected ? "The hunter's scan picked you up!" : "The hunter used a scan",
      decoy_found: hunter ? "It was a decoy!" : "The hunter found your decoy",
      decoy_gone: "Your decoy faded away",
      rigged: `Rigged — it goes off in ${Math.round(ENV.distraction.armDelayTicks / 60)} s`,
      skill_ok: "Good repair",
      skill_miss: "The machine banged — the hunter heard that",
      machine_fail: hunter ? `${objectiveName} banged — someone botched a repair` : `${objectiveName} banged`,
      stunned: hunter ? "Something landed on your head — stunned!" : "The hunter is stunned!",
      jump_rescue: `A head-jump freed ${name === "You" ? "you" : name || "someone"}!`,
      head_bonk: hunter ? "Something bounced off your head" : "Bonk! Nothing to free — or the hunter shrugged it off",
      downed: `${name} ${name === "You" ? "are" : "is"} down!`,
      got_up: `${name} got back up`,
      captured: `${name} ${name === "You" ? "were" : "was"} captured — rescue at the ${prisonName}`,
      rescued: `${name} ${name === "You" ? "were" : "was"} rescued`,
      eliminated: `${name} ${name === "You" ? "are" : "is"} out of the round`,
      escaped: `${name} escaped!`,
      objective_done: `${objectiveName} repaired (${e.count ?? this.room?.objectivesDone ?? 0}/${BALANCE.objectives.required})`,
      escape_open: "Both escape doors are open — get out!",
      hunter_released: "The hunter is loose",
    };
    if (e.kind === "skill_ok" || e.kind === "skill_miss") {
      this.skillResult = { ok: e.kind === "skill_ok", at: performance.now() };
      this.skillCheck = null;
      this.effects.skillCheckResult(e.kind === "skill_ok");
      if (e.kind === "skill_ok") return; // no feed line for routine success
    }
    this.hud.feed(text[e.kind]);
    if (e.kind === "captured" && prison) this.effects.captureClank(prison.lock.point[0], 1.2, prison.lock.point[2]);
    else if (e.kind === "rescued" && prison) this.effects.rescueUnlock(prison.lock.point[0], 1.2, prison.lock.point[2]);
    else if (e.kind === "escape_open") for (const g of R.escapes) this.effects.gateCreak(g.lamp[0], 1.5, g.lamp[2]);
    else if (e.kind === "escaped" && e.gate !== undefined && R.escapes[e.gate]) {
      const g = R.escapes[e.gate]!;
      this.effects.escapeWhoosh(g.lamp[0], 1.2, g.lamp[2]);
    }
    else if (e.kind === "machine_fail" && e.objective !== undefined) {
      const pt = R.objectives[e.objective]!.point;
      this.effects.machineBang(pt[0], pt[1], pt[2]);
      if (hunter) this.bangMark = { objective: e.objective, until: performance.now() + BALANCE.skillCheck.failRevealSeconds * 1000 };
    }
    if ((e.kind === "stunned" || e.kind === "head_bonk") && e.at) this.effects.headBonk(e.at[0], e.at[1], e.at[2], e.kind === "stunned");
    if (e.kind === "stunned") {
      this.stunUntil = performance.now() + BALANCE.headJump.stunTicks * (1000 / 60);
      this.stunned = e.who ?? "";
    }
    if (e.kind === "jump_rescue") {
      this.effects.chime(true);
      if (prison) this.effects.rescueUnlock(prison.lock.point[0], 1.2, prison.lock.point[2]);
    }
    if (e.kind === "scanned" && e.detected) this.effects.chime(false);
    if (e.kind === "decoy_found" && hunter) {
      const c = this.renderer.camera.position;
      this.effects.decoyCrumble(c.x, c.y - 1, c.z);
    }
    if (e.kind === "objective_done" || e.kind === "escape_open" || e.kind === "rescued" || e.kind === "escaped") this.effects.chime(true);
    else if (e.kind === "downed" || e.kind === "captured" || e.kind === "hunter_released") this.effects.chime(false);
  }

  /** We were hit (sent only to the survivor who was struck). */
  onHurt(_msg: HurtMessage): void {
    this.hud.flashDamage();
    this.effects.hurt();
  }

  onDrop(): void {
    this.hud.showReconnect(true, "Reconnecting… your place in the room is held for a few seconds.");
  }

  onReconnect(): void {
    this.hud.showReconnect(false);
    this.hud.flashNotice("Reconnected");
    this.clock.reset();
  }

  /** Called every animation frame. */
  frame(now: number, frameDt: number): void {
    if (!this.local) return;
    this.lastFrameTime = now;
    this.fps += (1 / Math.max(frameDt, 1e-3) - this.fps) * 0.05;

    // Fixed-timestep simulation, decoupled from the display refresh rate.
    this.accumulator = Math.min(this.accumulator + frameDt, MAX_FRAME_DT);
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      if (this.inPlay) this.tick(this.local);
    }

    const alpha = this.accumulator / FIXED_DT;
    const local = this.local;
    local.renderPosition(alpha, frameDt, this.renderPos);
    local.renderTilt(alpha, this.renderTilt);
    const renderTime = this.clock.renderTime(now);
    for (const remote of this.remotes.values()) remote.update(renderTime, frameDt);
    for (const track of this.entityTracks.values()) track.update(renderTime, frameDt);

    this.updateCamera(frameDt);
    this.updateProps(alpha);
    this.updateRoundWorld(now, frameDt);
    this.updateChaosWorld(now, frameDt);
    this.updateWeather(now, frameDt);
    this.updateViewModel(frameDt);
    this.effects.setListener(this.renderer.camera.position, this.look.yaw);
    this.updateFootsteps();
    this.effects.update(frameDt);
    if (this.inPlay) this.updateCrosshair();
    else this.hud.setCrosshair("none");
    this.updateHud(now);

    // Throttled: writing DOM text every frame would cost layout work for nothing.
    if (now - this.lastDebugUpdate > 200) {
      this.lastDebugUpdate = now;
      this.hud.setDebugText(
        [
          `fps        ${this.fps.toFixed(0)}`,
          `ping       ${this.latestPing.toFixed(0)} ms`,
          `pending    ${local.pendingCount} inputs`,
          `correction ${local.lastCorrection.toFixed(4)} m (${local.corrections} total)`,
          `pos        ${local.state.x.toFixed(2)}, ${local.state.y.toFixed(2)}, ${local.state.z.toFixed(2)}`,
          `grounded   ${local.state.grounded}`,
          `form       ${local.form.type ? local.form.type.name : local.form.key}`,
          `tilt       ${(local.state.tiltX * 57.3).toFixed(1)}°, ${(local.state.tiltZ * 57.3).toFixed(1)}°`,
          `remotes    ${this.remotes.size}`,
        ].join("\n"),
      );
    }
  }

  /**
   * Human/hunter: first person at head height. Prop copy: third person,
   * orbiting above and behind the prop (shared viewOrigin()); it snaps in front
   * of a wall immediately and eases back out, so it never clips and never
   * jitters. Spectating: orbits the watched player.
   */
  private updateCamera(dt: number): void {
    const cam = this.renderer.camera;
    if (this.cameraFrozen) return;
    const { yaw, pitch } = this.look;
    if (this.status === "captured") {
      this.orbit(this.renderPos);
    } else if (!this.inPlay) {
      this.spectateCamera();
    } else {
      const form = this.local!.form;
      const view = viewOrigin(this.local!.phys, form, this.renderPos, yaw, pitch);
      if (form.cameraDistance > 0) {
        if (view.distance < this.camDistance) this.camDistance = view.distance;
        else this.camDistance += (view.distance - this.camDistance) * Math.min(1, dt * CAMERA_EASE_OUT);
        const d = viewDirection(yaw, pitch);
        this.eye.set(view.pivot.x - d.x * this.camDistance, view.pivot.y - d.y * this.camDistance, view.pivot.z - d.z * this.camDistance);
      } else {
        this.eye.set(view.camera.x, view.camera.y, view.camera.z);
      }
    }
    if (this.camBlend) {
      this.camBlend.t = Math.min(1, this.camBlend.t + dt / CAMERA_BLEND_S);
      const k = this.camBlend.t * this.camBlend.t * (3 - 2 * this.camBlend.t);
      cam.position.lerpVectors(this.camBlend.from, this.eye, k);
      if (this.camBlend.t >= 1) this.camBlend = null;
    } else {
      cam.position.copy(this.eye);
    }
    // A nearby slam shakes the view briefly.
    if (this.shakeT < 0.35) {
      this.shakeT += dt;
      const a = this.shakeAmp * (1 - this.shakeT / 0.35);
      cam.position.x += Math.sin(this.shakeT * 90) * a;
      cam.position.y += Math.sin(this.shakeT * 70 + 1) * a;
    }
    cam.rotation.order = "YXZ";
    cam.rotation.set(pitch, yaw, 0);
  }

  /** Spectator view: orbit behind the watched living player (click to switch), never through walls. */
  private spectateCamera(): void {
    const target = this.spectateTarget();
    if (target) this.orbit(target.renderPos);
  }

  /** Orbit camera around a body (spectating, or watching yourself in the cage). */
  private orbit(at: { x: number; y: number; z: number }): void {
    const { yaw, pitch } = this.look;
    const d = viewDirection(yaw, pitch);
    const pivot = { x: at.x, y: at.y + 0.9, z: at.z };
    const hit = this.local!.phys.world.castRay(new RAPIER.Ray(pivot, { x: -d.x, y: -d.y, z: -d.z }), SPECTATE_DISTANCE, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const dist = hit ? Math.max(0.3, hit.timeOfImpact - 0.2) : SPECTATE_DISTANCE;
    this.eye.set(pivot.x - d.x * dist, pivot.y - d.y * dist, pivot.z - d.z * dist);
  }

  private spectateTarget(): RemotePlayer | null {
    // Mid-round spectators watch the hunter (they receive what the hunter sees); survivors who are out
    // watch their teammates (and the hunter when a teammate can see them).
    const roles = this.role === "spectator" ? ["hunter"] : ["survivor", "hunter"];
    const alive = [...this.remotes.values()].filter((r) => r.inPlay && r.status !== "captured" && roles.includes(r.role));
    if (alive.length === 0) return null;
    const cur = alive.find((r) => r.sessionId === this.spectating);
    if (cur) return cur;
    this.spectating = alive[0]!.sessionId;
    return alive[0]!;
  }

  private tick(local: LocalPlayer): void {
    // The same role/state rules the server applies (held hunter, downed survivor), so prediction agrees.
    let buttons = this.keyboard.sample() & allowedButtons(this.role as Role, this.status, this.room?.phase ?? "lobby");
    // Stunned by a head-jump: the server ignores these too (movement is frozen by the shared step).
    if (local.state.stun > 0) buttons &= ~(Button.Attack | Button.Ability1 | Button.Ability2 | Button.Interact);
    if (this.pendingSwing) {
      this.pendingSwing = false;
      buttons |= Button.Attack;
    }
    const input: MoveInput = { buttons, yaw: this.look.yaw, pitch: this.look.pitch };
    // A click becomes a transform request on this frame, with the target resolved
    // from the same state and view direction the server will validate it with.
    let target: number | undefined;
    if (this.pendingClick) {
      this.pendingClick = false;
      const t = this.crosshair === "occupied" ? null : local.transformTarget(input.yaw, input.pitch);
      if (t !== null && t !== local.form.prop && !this.occupied.has(t)) {
        target = t;
        this.actionLockUntil = performance.now() + ACTION_WAIT_MS;
      }
    }
    const seq = local.predict(input);
    this.outbox.push(encodeInputFrame(seq, input, target));
    this.ticks++;
    // Batch 2 ticks per message: ~30 msgs/s instead of 60, same input fidelity.
    // Transform requests and swings go out immediately.
    if (this.ticks % SIM_TICKS_PER_INPUT_SEND === 0 || target !== undefined || (buttons & Button.Attack) !== 0) {
      this.net.sendInputs(this.outbox);
      this.outbox = [];
    }
  }

  private formOf(prop: number): FormSpec {
    let f = this.forms.get(prop);
    if (!f) this.forms.set(prop, (f = formSpec(FARM_MAP.props, prop)));
    return f;
  }

  /**
   * Originals sit at their networked poses (they never move). Every
   * transformed player is drawn as a copy of their prop, following them
   * (predicted for us, interpolated for others) and tipped by its
   * pitch/roll. A copy whose player switched, returned or was eliminated is removed.
   */
  private updateProps(alpha: number): void {
    const local = this.local!;
    for (let id = 0; id < this.propState.length; id++) {
      const p = this.propState[id];
      if (p) this.propView.setPose(id, p.x, p.y, p.z, p.yaw);
    }
    const live = this.liveCopies;
    live.clear();
    if (local.form.type && this.inPlay) {
      const tilted = this.renderTilt.x !== 0 || this.renderTilt.z !== 0;
      const base = tilted ? this.renderPos.y + local.form.centerToBase : this.settleOnGround(this.renderPos.x, this.renderPos.y + local.form.centerToBase, this.renderPos.z, local.form.prop);
      this.propView.setCopy(this.selfId, local.form.type.id, this.renderPos.x, base, this.renderPos.z, local.renderHeading(alpha), this.renderTilt.x, this.renderTilt.z);
      live.add(this.selfId);
    }
    for (const [id, r] of this.remotes) {
      if (r.renderProp === NO_PROP || !r.inPlay) continue;
      const f = this.formOf(r.renderProp);
      const tilted = r.renderTiltX !== 0 || r.renderTiltZ !== 0;
      const base = tilted ? r.renderPos.y + f.centerToBase : this.settleOnGround(r.renderPos.x, r.renderPos.y + f.centerToBase, r.renderPos.z, r.renderProp);
      this.propView.setCopy(id, f.type!.id, r.renderPos.x, base, r.renderPos.z, r.renderHeading, r.renderTiltX, r.renderTiltZ);
      live.add(id);
    }
    // Decoys: drawn exactly like a player's copy (same geometry, same settling on the ground).
    for (const [id, r] of this.entityTracks) {
      if (r.renderProp === NO_PROP) continue;
      const f = this.formOf(r.renderProp);
      const tilted = r.renderTiltX !== 0 || r.renderTiltZ !== 0;
      const base = tilted ? r.renderPos.y + f.centerToBase : this.settleOnGround(r.renderPos.x, r.renderPos.y + f.centerToBase, r.renderPos.z, r.renderProp);
      const key = `entity:${id}`;
      this.propView.setCopy(key, f.type!.id, r.renderPos.x, base, r.renderPos.z, r.renderHeading, r.renderTiltX, r.renderTiltZ);
      live.add(key);
    }
    this.propView.pruneCopies(live);
    // Distance culling (same rule for originals, copies and decoys).
    const cam = this.renderer.camera.position;
    this.propView.updateCulling(cam.x, cam.z, this.env.quality.propDistance);
    this.updateBlobShadows();
  }

  /**
   * Soft contact shadows where real-time shadows are off: under every original
   * prop, every copy and decoy (the same blob for the same type: nothing to
   * tell them apart) and, when characters don't cast real shadows, under people.
   */
  private updateBlobShadows(): void {
    const q = this.env.quality;
    const blobs = this.env.blobs;
    blobs.begin();
    if (q.dynamicShadows !== "all") {
      for (let id = 0; id < this.propState.length; id++) {
        const p = this.propState[id];
        if (p) blobs.add(p.x, p.y, p.z, propType(FARM_MAP.props[id]!.type).collision.radius);
      }
      for (const c of this.propView.copyList()) blobs.add(c.x, c.y, c.z, propType(c.type).collision.radius);
    }
    if (q.dynamicShadows === "none") {
      if (this.inPlay && !this.local?.form.type) blobs.add(this.renderPos.x, this.renderPos.y + (this.local?.form.centerToBase ?? -0.9), this.renderPos.z, 0.35);
      for (const r of this.remotes.values()) if (r.inPlay && r.renderProp === NO_PROP && r.root.visible) blobs.add(r.renderPos.x, r.renderPos.y - 0.9, r.renderPos.z, 0.35);
    }
    blobs.end();
  }

  /**
   * Milestone 6 world: light groups (switches, flicker, thunder), doors,
   * distraction devices, ability visuals (scan pulse, slam ring and shockwave,
   * burst puffs) and machinery hum. Effects fire on transitions of the synced
   * (or, for ourselves, predicted) skill state, so they line up with movement.
   */
  private updateChaosWorld(now: number, dt: number): void {
    const room = this.room;
    if (!room) return;
    const tick = this.serverTickNow(now);
    const lights: Array<{ on: boolean; flickerUntil: number } | undefined> = [];
    room.lights.forEach((l, i) => { lights[i] = l; });
    this.env.lights.update(lights, tick, dt);
    const doors: Array<{ open: boolean } | undefined> = [];
    room.doors.forEach((d, i) => { doors[i] = d; });
    this.env.doors.update(doors, dt);
    const devices: Array<{ firedTick: number } | undefined> = [];
    room.devices.forEach((d, i) => { devices[i] = d; });
    this.env.devices.update(devices, tick, this.renderPos);

    // Ability visuals.
    let windup: { x: number; y: number; z: number } | null = null;
    let windupProgress = 0;
    const listener = this.renderer.camera.position;
    const hunterSkill = (st: number, prev: number, at: { x: number; y: number; z: number }) => {
      const feet = { x: at.x, y: at.y - PLAYER_CENTER_HEIGHT, z: at.z };
      if (st > SLAM_IMPACT_AT) {
        windup = feet;
        windupProgress = (SLAM_SKILL.ticks - st) / SLAM_WINDUP;
        if (prev <= SLAM_IMPACT_AT) this.effects.slamWindup(feet.x, feet.y, feet.z);
      } else if (prev > SLAM_IMPACT_AT && st <= SLAM_IMPACT_AT && st > 0) {
        this.abilityFx.impact(feet.x, feet.y, feet.z);
        this.effects.slamImpact(feet.x, feet.y, feet.z);
        const d = Math.hypot(listener.x - feet.x, listener.z - feet.z);
        if (d < 10) {
          this.shakeT = 0;
          this.shakeAmp = 0.06 * (1 - d / 10);
        }
      }
    };
    for (const [id, r] of this.remotes) {
      const st = r.renderSkillTicks;
      const prev = this.remoteSkill.get(id) ?? 0;
      this.remoteSkill.set(id, st);
      if (!r.inPlay) continue;
      if (r.role === "hunter") {
        hunterSkill(st, prev, r.renderPos);
        const seen = this.remoteScan.get(id);
        this.remoteScan.set(id, r.scanTick);
        if (seen !== undefined && r.scanTick !== seen && r.scanTick > 0 && Math.hypot(r.renderPos.x - listener.x, r.renderPos.z - listener.z) <= AB.scan.visibleRadius) {
          this.abilityFx.scan(r.renderPos.x, r.renderPos.y, r.renderPos.z);
          this.effects.scanPing(r.renderPos.x, r.renderPos.y, r.renderPos.z);
        }
      } else if (r.renderProp !== NO_PROP && prev === 0 && st > 0) {
        const f = this.formOf(r.renderProp);
        this.effects.burst(r.renderPos.x, r.renderPos.y + f.centerToBase, r.renderPos.z);
      }
    }
    const local = this.local;
    if (local && this.inPlay) {
      const st = local.state.skillTicks;
      const prev = this.localSkillPrev;
      this.localSkillPrev = st;
      if (this.role === "hunter") hunterSkill(st, prev, this.renderPos);
      else if (local.form.type && prev === 0 && st > 0) this.effects.burst(this.renderPos.x, this.renderPos.y + local.form.centerToBase, this.renderPos.z);
      const me = this.me;
      if (me && this.role === "hunter" && me.scanTick !== this.myScanSeen) {
        if (this.myScanSeen >= 0 && me.scanTick > 0) {
          this.abilityFx.scan(this.renderPos.x, this.renderPos.y, this.renderPos.z);
          this.effects.scanPing(this.renderPos.x, this.renderPos.y, this.renderPos.z);
        }
        this.myScanSeen = me.scanTick;
      }
      if (me && this.role === "survivor") {
        if (this.myDecoysLeft >= 0 && me.decoysLeft < this.myDecoysLeft) {
          this.effects.decoyPlaced();
          this.hud.feed(`Decoy placed (${me.decoysLeft} left)`);
        }
        this.myDecoysLeft = me.decoysLeft;
      }
    }
    this.abilityFx.windup(windup, windupProgress);
    this.abilityFx.update(dt);

    // Machinery hum at the finished generator (1) and auger (2).
    [1, 2].forEach((oi, slot) => {
      const o = room.objectives.at(oi);
      const pt = FARM_MAP.round.objectives[oi]?.point;
      this.effects.setHum(slot, o?.done && pt ? { x: pt[0], y: pt[1], z: pt[2] } : null);
    });
  }

  /** Distance walked since the last footstep, per player (local = selfId), and last form per remote (transform pops). */
  private readonly stride = new Map<string, { x: number; z: number; d: number }>();
  private readonly lastRemoteProp = new Map<string, number>();
  private wasGrounded = true;

  /**
   * Footsteps for people we can see in human form (and ourselves): grass,
   * wooden floors (indoors above ground), stone (the cellar). Disguised
   * players make no movement sound for anyone but themselves (originals never
   * move, so a sound would give a copy away); a disguised player hears a soft
   * thump when their own prop lands. Remote transformations pop where they happen.
   */
  private updateFootsteps(): void {
    const surface = (y: number, x: number, z: number): "grass" | "wood" | "stone" =>
      y < -1 ? "stone" : y > 0.3 && x > -26.2 && x < -7.8 && z > 3.8 && z < 16.2 ? "wood" : (x > 6 && x < 26 && z > -16 && z < 4) ? "wood" : "grass";
    const step = (id: string, x: number, feetY: number, z: number, sprint: boolean, heavy: boolean) => {
      let s = this.stride.get(id);
      if (!s) this.stride.set(id, (s = { x, z, d: 0 }));
      s.d += Math.min(1, Math.hypot(x - s.x, z - s.z));
      s.x = x;
      s.z = z;
      if (s.d >= (sprint ? 1.15 : 0.8)) {
        s.d = 0;
        this.effects.footstep(x, feetY, z, surface(feetY, x, z), sprint || heavy);
      }
    };
    const local = this.local;
    if (local && this.inPlay) {
      const feet = this.renderPos.y + local.form.centerToBase;
      if (!local.form.type && local.state.grounded) step(this.selfId, this.renderPos.x, feet, this.renderPos.z, Math.hypot(local.state.vx, local.state.vz) > 5.2, this.role === "hunter");
      if (local.form.type && local.state.grounded && !this.wasGrounded && local.state.vy <= 0) this.effects.footstep(this.renderPos.x, feet, this.renderPos.z, surface(feet, this.renderPos.x, this.renderPos.z), true);
      this.wasGrounded = local.state.grounded;
    }
    for (const [id, r] of this.remotes) {
      const prev = this.lastRemoteProp.get(id);
      this.lastRemoteProp.set(id, r.renderProp);
      if (prev !== undefined && prev !== r.renderProp && r.inPlay) this.effects.transformPop(r.renderPos.x, r.renderPos.y - 0.6, r.renderPos.z);
      if (!r.inPlay || r.renderProp !== NO_PROP || !r.root.visible) { this.stride.delete(id); continue; }
      step(id, r.renderPos.x, r.renderPos.y - 0.9, r.renderPos.z, false, r.role === "hunter");
    }
  }

  private roofCheckAt = 0;
  private underRoof = false;

  /** Rain follows the server tick (same weather for everyone) and stops under roofs. */
  private updateWeather(now: number, dt: number): void {
    const cam = this.renderer.camera.position;
    if (now - this.roofCheckAt > 150 && this.local) {
      this.roofCheckAt = now;
      this.groundRay.origin.x = cam.x;
      this.groundRay.origin.y = cam.y;
      this.groundRay.origin.z = cam.z;
      this.groundRay.dir.y = 1;
      this.underRoof = this.local.phys.world.castRay(this.groundRay, 25, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS) !== null;
      this.effects.setIndoors(this.underRoof);
      this.groundRay.dir.y = -1;
    }
    this.env.updateWeather(this.serverTickNow(now), dt, cam, this.underRoof);
  }

  /** What pressing E would do here (for the prompt): the nearest door, switch or device in reach. */
  private interactPrompt(): string {
    const local = this.local;
    const room = this.room;
    if (!local || !room) return "";
    const s = local.state;
    const feet = s.y + local.form.centerToBase;
    let best = "", bestD = Infinity;
    FARM_MAP.interactives.doors.forEach((d, i) => {
      const c = doorCenter(d);
      const dist = Math.hypot(c[0] - s.x, c[2] - s.z);
      if (dist <= ENV.door.range && Math.abs(feet - d.hinge[1]) < 0.8 && dist < bestD) {
        bestD = dist;
        best = `E  ${room.doors.at(i)?.open ? "Close" : "Open"} the ${d.name.toLowerCase()}`;
      }
    });
    FARM_MAP.interactives.switches.forEach((sw) => {
      const dist = Math.hypot(sw.stand[0] - s.x, sw.stand[2] - s.z);
      const g = FARM_MAP.interactives.lightGroups.indexOf(sw.group);
      if (dist <= ENV.lights.range && Math.abs(feet - sw.stand[1]) < 0.6 && dist < bestD) {
        bestD = dist;
        best = `E  ${room.lights.at(g)?.on === false ? "Switch on" : "Switch off"}: ${sw.name.toLowerCase()}`;
      }
    });
    if (this.role === "survivor" && room.phase === "active") {
      FARM_MAP.interactives.devices.forEach((dv) => {
        const dist = Math.hypot(dv.stand[0] - s.x, dv.stand[2] - s.z);
        if (dist <= ENV.distraction.range && Math.abs(feet - dv.stand[1]) < 0.6 && dist < bestD) {
          bestD = dist;
          best = `E  Rig the ${dv.name.toLowerCase()} (goes off in ${Math.round(ENV.distraction.armDelayTicks / 60)} s)`;
        }
      });
    }
    return best;
  }

  /** Station lamps, gate, escape zone, and sparks at stations someone is working on. */
  private updateRoundWorld(now: number, dt: number): void {
    const room = this.room;
    if (!room) return;
    const objectives: Array<{ progress: number; done: boolean; busy: boolean } | undefined> = [];
    room.objectives.forEach((o, i) => { objectives[i] = o; });
    const counts: number[] = [];
    room.prisons.forEach((p, i) => { counts[i] = p.count; });
    this.roundView.update(objectives, counts, room.escapeOpen, now / 1000, dt);
    if (now - this.workSparkAt > 450) {
      this.workSparkAt = now;
      objectives.forEach((o, i) => {
        if (o?.busy) {
          const pt = FARM_MAP.round.objectives[i]!.point;
          this.effects.work(pt[0], pt[1], pt[2]);
        }
      });
    }
  }

  /**
   * The character controller keeps its skin gap to the ground only to within
   * about a millimetre, so an upright copy's physics base can sit a hair above
   * or below the floor. Draw it exactly on the surface right under it (when
   * within 3 cm), so it matches an original resting there. The copy's own
   * original (which it may still overlap) is ignored.
   */
  private settleOnGround(x: number, baseY: number, z: number, original: number): number {
    const local = this.local!;
    const ray = this.groundRay;
    ray.origin.x = x;
    ray.origin.y = baseY + 0.03;
    ray.origin.z = z;
    const hit = local.phys.world.castRay(ray, 0.06, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, local.props.collider(original));
    return hit ? baseY + 0.03 - hit.timeOfImpact : baseY;
  }

  /** Hunter's first-person club: shown only for the hunter in play; swings on attack. */
  private updateViewModel(dt: number): void {
    this.viewModel.visible = this.role === "hunter" && this.inPlay;
    // Ground Slam in first person: the club rises over the head during the wind-up, then drives down.
    const st = this.local?.state.skillTicks ?? 0;
    const club = this.viewModel.children[0]!;
    if (this.role === "hunter" && st > 0) {
      if (st > SLAM_IMPACT_AT) {
        const k = (SLAM_SKILL.ticks - st) / SLAM_WINDUP;
        club.rotation.set(-0.5 + k * 1.6, 0, -0.35 + k * 0.3);
        this.viewModel.position.y = -0.42 + k * 0.22;
      } else {
        const k = 1 - st / SLAM_IMPACT_AT;
        club.rotation.set(Math.max(-1.4, 1.1 - k * 8), 0, -0.05);
        this.viewModel.position.y = -0.2 - Math.min(1, k * 6) * 0.3;
      }
      return;
    }
    if (this.viewModel.position.y !== -0.42 && this.viewSwingT < 0) {
      this.viewModel.position.y = -0.42;
      club.rotation.set(-0.5, 0, -0.35);
    }
    if (this.viewSwingT < 0) return;
    this.viewSwingT += dt;
    const k = Math.min(1, this.viewSwingT / SWING_SECONDS);
    // Raise, then strike down and across, then settle back.
    const settle = 1 - Math.max(0, k - 0.85) / 0.15;
    club.rotation.x = -0.5 + (k < 0.3 ? (k / 0.3) * 0.9 : 0.9 - ((k - 0.3) / 0.7) * 2.2) * settle;
    club.rotation.z = -0.35 + (k < 0.3 ? 0 : ((k - 0.3) / 0.7) * 0.8) * settle;
    if (k >= 1) {
      this.viewSwingT = -1;
      club.rotation.set(-0.5, 0, -0.35);
    }
  }

  /**
   * Crosshair: yellow over a prop we can become, red over a prop another player
   * is already a copy of (the original, or a player's copy), white otherwise.
   * The hunter's crosshair is always white: it never reveals anything.
   * One ray from the camera through the prediction world (map + props) per
   * frame, plus a cheap analytic test against the few player copies. Range is
   * measured from the player, not from the third-person camera.
   */
  private updateCrosshair(): void {
    const local = this.local!;
    const phase = this.room?.phase;
    const canTransform = this.role === "survivor" ? (phase === "active" || phase === "preparation") && this.status === "active" : this.role === "none" && phase !== "ended";
    let state: CrosshairState = "none";
    let prop = NO_PROP;
    if (canTransform) {
      const cam = this.renderer.camera.position;
      const eye = { x: this.renderPos.x, y: this.renderPos.y + local.form.centerToEye, z: this.renderPos.z };
      const { yaw, pitch } = this.look;
      const range = PROP_RULES.transformRange;
      const reach = range + Math.hypot(cam.x - eye.x, cam.y - eye.y, cam.z - eye.z) + 1;
      const hit = viewRayHit(local.phys, local.props, cam, yaw, pitch, reach);
      const fromEye = (pt: { x: number; y: number; z: number }) => Math.hypot(pt.x - eye.x, pt.y - eye.y, pt.z - eye.z);
      if (hit && hit.prop !== NO_PROP && fromEye(hit.point) <= range && propType(FARM_MAP.props[hit.prop]!.type).transformable) {
        state = this.occupied.has(hit.prop) ? "occupied" : "target";
        prop = hit.prop;
      }
      const dir = viewDirection(yaw, pitch);
      let nearest = hit ? hit.distance : reach;
      for (const r of [...this.remotes.values(), ...this.entityTracks.values()]) {
        if (r.renderProp === NO_PROP || !r.inPlay) continue;
        const f = this.formOf(r.renderProp);
        const c = f.type!.collision;
        const d = rayUprightCylinder(cam, dir, r.renderPos.x, r.renderPos.y + f.centerToBase, r.renderPos.z, c.radius, c.height);
        if (d !== null && d <= nearest && fromEye({ x: cam.x + dir.x * d, y: cam.y + dir.y * d, z: cam.z + dir.z * d }) <= range) {
          nearest = d;
          state = "occupied";
          prop = r.renderProp;
        }
      }
      if (state === "target" && performance.now() < this.actionLockUntil) state = "none";
    }
    this.crosshair = state;
    this.crosshairProp = prop;
    this.hud.setCrosshair(state);
  }

  /**
   * Role badge, banner, round timer and status, survivor guidance, channel
   * progress, health, swing cooldown, the hunter's blindfold, results and the
   * bottom prompt. Each HUD setter skips DOM work when nothing changed.
   */
  private updateHud(now: number): void {
    const room = this.room;
    const me = this.me;
    if (!room || !me) return;
    const role = me.role;
    const status = this.status;
    const tickNow = this.serverTickNow(now);
    const secondsTo = (tick: number) => Math.max(0, Math.ceil((tick - tickNow) / 60));
    let banner = "";
    let n = 0, ready = 0, active = 0, down = 0, caged = 0, escaped = 0;
    room.players.forEach((p, id) => {
      n++;
      if (p.ready) ready++;
      if (p.role !== "survivor") return;
      // Exact status for ourselves and teammates; the hunter only gets the coarse public one.
      const st = room.teams?.get(id)?.status ?? coarseStatus(p);
      if (st === "active") active++;
      else if (st === "downed") down++;
      else if (st === "captured" || st === "eliminated") caged++;
      else if (st === "escaped") escaped++;
    });
    const inRound = room.phase === "preparation" || room.phase === "active";
    if (room.phase === "lobby" || room.phase === "countdown") {
      banner = room.phase === "countdown"
        ? `Match starts in <strong>${secondsTo(room.phaseEndsTick)}</strong>`
        : `${me.ready ? "Ready" : "Press <strong>Enter</strong> when ready"} · ${ready}/${n} ready` +
          (n < BALANCE.match.minPlayers ? ` · need ${BALANCE.match.minPlayers} players` : "");
    } else if (room.phase === "preparation" && role === "survivor") {
      banner = `Hide! The hunter is released in <strong>${secondsTo(room.phaseEndsTick)}</strong>`;
    } else if (inRound && status === "downed") {
      banner = "You are down — wait for help or get up in a moment";
    } else if (inRound && status === "captured") {
      banner = "You were captured — a teammate can rescue you at the cage lock";
    } else if (inRound && !me.alive) {
      const watched = this.spectateTarget();
      const name = watched ? escapeHtml(this.nameOf(watched.sessionId)) : "";
      const why = role === "spectator" ? "Match in progress" : status === "escaped" ? "You escaped!" : "You are out of this round";
      banner = `${why}${name ? ` · watching <strong>${name}</strong> · click to switch` : ""}`;
    }
    const badge = role === "spectator" || (inRound && !me.alive) ? "spectator" : role;
    this.hud.setMatch(badge, banner);

    // Timer strip: remaining round time, plus objectives and survivors.
    if (inRound) {
      const left = room.phase === "preparation" ? secondsTo(room.phaseEndsTick) : secondsTo(room.phaseEndsTick);
      const obj = `Machines ${room.objectivesDone}/${BALANCE.objectives.required}${room.escapeOpen ? " · doors OPEN" : ""}`;
      // The hunter sees "in play" (active + down together): a decoy going down must not show up as a change.
      const surv = role === "hunter" ? ` · survivors ${active + down} in play, ${caged} captured, ${escaped} escaped` : "";
      this.hud.setRoundInfo(room.phase === "preparation" ? `Head start ${fmtTime(left)}` : fmtTime(left), room.phase === "active" && left <= 60, obj + surv);
    } else {
      this.hud.setRoundInfo(null, false, "");
    }

    this.hud.setAlert(null);
    this.updateSkillCheckHud(me.action);
    this.updateAbilityHud(tickNow);
    this.updateStun(now);

    // Hunter's blindfold during the head start.
    this.hud.setBlind(role === "hunter" && room.phase === "preparation" ? `The survivors are hiding…\nYou are released in ${secondsTo(room.phaseEndsTick)} s` : null);

    // Survivor guidance: the nearest open door, else the nearest unfinished machine; plus how many are imprisoned.
    // The hunter's arrow points at a machine that just banged (a failed skill check).
    const bang = role === "hunter" && room.phase === "active" && this.bangMark && performance.now() < this.bangMark.until ? this.bangMark : null;
    if (bang) {
      const o = FARM_MAP.round.objectives[bang.objective]!;
      const dx = o.stand[0] - this.renderPos.x, dz = o.stand[2] - this.renderPos.z;
      this.hud.setGuide(`${o.name} banged · ${Math.hypot(dx, dz).toFixed(0)} m`, Math.atan2(-dx, -dz) - this.look.yaw);
    } else if (role === "survivor" && status === "active" && room.phase === "active") {
      const guide = this.guideTarget();
      if (guide) {
        const dx = guide.x - this.renderPos.x, dz = guide.z - this.renderPos.z;
        const bearing = Math.atan2(-dx, -dz) - this.look.yaw;
        const dist = Math.hypot(dx, dz);
        this.hud.setGuide(`${guide.text} · ${dist.toFixed(0)} m${caged > 0 ? ` · ${caged} imprisoned` : ""}`, bearing);
      } else {
        this.hud.setGuide(null);
      }
    } else {
      this.hud.setGuide(null);
    }

    // Channel progress (objective work shows the station's total progress).
    this.hud.setAction(me.action ? ACTION_TEXT[me.action] ?? me.action : null, me.actionProgress);

    this.hud.setHealth(role === "survivor" && me.alive && status !== "captured" && room.phase !== "lobby" ? me.health : null, BALANCE.survivor.maxHealth);
    const swingReady = Math.min(1, (now - this.lastSwingAt) / SWING_COOLDOWN_MS);
    this.hud.setCooldown(role === "hunter" && room.phase === "active" ? swingReady : null);

    // Results.
    if (room.phase === "ended" && room.winner) {
      const title = room.winner === "survivors" ? "Survivors win!" : room.winner === "hunter" ? "The hunter wins" : "No winner";
      this.hud.setResults({
        title,
        winner: room.winner,
        rows: [
          ["Result", RESULT_TEXT[room.result] ?? room.result],
          ["Escaped", String(room.escapedCount)],
          ["Captured", String(room.capturedCount)],
          ["Objectives", `${room.objectivesDone} of ${FARM_MAP.round.objectives.length} (${BALANCE.objectives.required} needed)`],
          ["Round time", fmtTime(room.roundSeconds)],
        ],
        foot: `Back to the lobby in ${secondsTo(room.phaseEndsTick)} s`,
      });
      const outcomes: Array<{ name: string; outcome: string }> = [];
      room.players.forEach((p) => {
        if (p.role === "hunter") outcomes.push({ name: p.name, outcome: "hunter" });
        else if (p.role === "survivor") outcomes.push({ name: p.name, outcome: p.publicStatus === "in_play" ? "survived" : p.publicStatus });
      });
      this.hud.setResultPlayers(outcomes);
    } else {
      this.hud.setResults(null);
    }

    // In-room lobby panel (warm-up / countdown).
    if (room.phase === "lobby" || room.phase === "countdown") {
      const players: Array<{ id: string; name: string; color: number; ready: boolean; hunts: number; connected: boolean }> = [];
      room.players.forEach((p, id) => players.push({ id, name: p.name, color: p.colorIndex, ready: p.ready, hunts: p.hunts ?? 0, connected: p.connected }));
      players.sort((a, b) => a.color - b.color);
      this.hud.setLobbyPanel({ code: this.net.roomCode, me: this.selfId, players, countdown: room.phase === "countdown" ? secondsTo(room.phaseEndsTick) : null, minPlayers: BALANCE.match.minPlayers });
    } else {
      this.hud.setLobbyPanel(null);
    }

    const local = this.local!;
    const interact = this.inPlay && status !== "downed" && me.action === "" ? this.interactPrompt() : "";
    const prompt = !this.inPlay || status === "downed" ? ""
      : interact ? interact
      : local.form.type ? `You are a ${local.form.type.name.toLowerCase()}  ·  R to return to normal${role === "survivor" && room.phase === "active" ? "  ·  hold E at a machine" : ""}`
      : role === "hunter" && room.phase === "active" ? "Left click to swing  ·  hold E next to a downed prop to capture"
      : role === "survivor" && room.phase === "active" ? "Hold E at a machine or a prison lock"
      : "";
    if (prompt !== this.lastPrompt) {
      this.lastPrompt = prompt;
      this.hud.setPrompt(prompt);
    }
  }

  /** Head-jump stun: the hunter's countdown (from the predicted move state), a notice and stars over the hunter for everyone else. */
  private updateStun(now: number): void {
    const local = this.local;
    if (this.role === "hunter" && local && local.state.stun > 0) {
      this.hud.setStun(local.state.stun / 60, true);
    } else if (this.role !== "hunter" && now < this.stunUntil && this.room?.phase === "active") {
      this.hud.setStun((this.stunUntil - now) / 1000, false);
    } else {
      this.hud.setStun(null, false);
    }
    if (now < this.stunUntil && now >= this.nextStars) {
      this.nextStars = now + 220;
      const r = this.stunned === this.selfId ? null : this.remotes.get(this.stunned);
      if (r && r.root.visible) this.effects.stars(r.renderPos.x, r.renderPos.y + PLAYER_CENTER_HEIGHT + 0.25, r.renderPos.z);
    }
  }

  /** Q / F slots: what they do for this role right now, and whether they're ready. */
  private updateAbilityHud(tickNow: number): void {
    const room = this.room!, me = this.me!, local = this.local!;
    const role = this.role;
    const secs = (ticks: number) => `${Math.ceil(ticks / 60)} s`;
    if (role === "hunter" && room.phase === "active" && this.inPlay) {
      const scanLeft = me.abilityReadyTick - tickNow;
      const slamLeft = local.state.skillCd;
      this.hud.setAbilities([
        { name: "Scan", ready: scanLeft <= 0, text: scanLeft <= 0 ? "ready" : secs(scanLeft), usable: true },
        { name: "Slam", ready: slamLeft <= 0, text: local.state.skillTicks > 0 ? "slamming" : slamLeft <= 0 ? "ready" : secs(slamLeft), usable: true },
      ]);
    } else if (role === "survivor" && (room.phase === "active" || room.phase === "preparation") && this.inPlay && this.status === "active") {
      const disguised = !!local.form.type;
      const decoyLeft = me.abilityReadyTick - tickNow;
      const burstLeft = local.state.skillCd;
      this.hud.setAbilities([
        { name: `Decoy ×${me.decoysLeft}`, ready: decoyLeft <= 0, text: !disguised ? "disguise first" : me.decoysLeft <= 0 ? "none left" : decoyLeft <= 0 ? "ready" : secs(decoyLeft), usable: disguised && me.decoysLeft > 0 },
        { name: "Burst", ready: burstLeft <= 0, text: !disguised ? "disguise first" : burstLeft <= 0 ? "ready" : secs(burstLeft), usable: disguised },
      ]);
    } else {
      this.hud.setAbilities(null);
    }
  }

  /** The skill-check arc: shown while our check runs (and we are still repairing). */
  private updateSkillCheckHud(action: string): void {
    const c = this.skillCheck;
    if (c && action !== "objective") this.skillCheck = null;
    if (!this.skillCheck) {
      const r = this.skillResult;
      this.hud.setSkillCheck(null, r && performance.now() - r.at < 600 ? (r.ok ? "ok" : "miss") : null);
      return;
    }
    const pos = this.needleNow(this.skillCheck);
    if (pos > 1.25) {
      this.skillCheck = null; // the server resolves it as a miss; its event clears the result
      return;
    }
    this.hud.setSkillCheck({ pos: Math.max(0, Math.min(1, pos)), start: this.skillCheck.windowStart, size: this.skillCheck.windowSize, waiting: pos < 0 }, null);
  }

  /** Where survivor guidance points: the nearest open escape door, else the nearest unfinished machine. */
  private guideTarget(): { x: number; z: number; text: string } | null {
    const room = this.room!;
    const sites = FARM_MAP.round;
    if (room.escapeOpen) {
      let door: { x: number; z: number; text: string } | null = null;
      let dd = Infinity;
      for (const e of sites.escapes) {
        const x = (e.zone.minX + e.zone.maxX) / 2, z = (e.zone.minZ + e.zone.maxZ) / 2;
        const d = Math.hypot(x - this.renderPos.x, z - this.renderPos.z);
        if (d < dd) { dd = d; door = { x, z, text: `Escape through the ${e.name}` }; }
      }
      return door;
    }
    let best: { x: number; z: number; text: string } | null = null;
    let bestD = Infinity;
    sites.objectives.forEach((o, i) => {
      if (room.objectives.at(i)?.done) return;
      const d = Math.hypot(o.stand[0] - this.renderPos.x, o.stand[2] - this.renderPos.z);
      if (d < bestD) {
        bestD = d;
        const pct = Math.round((room.objectives.at(i)?.progress ?? 0) * 100);
        best = { x: o.stand[0], z: o.stand[2], text: `${o.task}${pct > 0 ? ` (${pct}%)` : ""}` };
      }
    });
    return best;
  }

  private nameOf(id: string): string {
    return this.room?.players.get(id)?.name ?? "";
  }

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0 || !this.look.locked) return;
    this.primaryAction();
  };

  /** Left click: hunter swings, survivor (or warm-up player) transforms, spectator switches target. */
  private primaryAction(): void {
    if (!this.inPlay) {
      const roles = this.role === "spectator" ? ["hunter"] : ["survivor", "hunter"];
      const alive = [...this.remotes.values()].filter((r) => r.inPlay && roles.includes(r.role));
      const i = alive.findIndex((r) => r.sessionId === this.spectating);
      this.spectating = alive[(i + 1) % Math.max(1, alive.length)]?.sessionId ?? "";
      return;
    }
    if (this.role === "hunter") {
      if (this.room?.phase !== "active") return;
      // No swinging during the slam's wind-up and recovery (the server refuses it too).
      if ((this.local?.state.skillTicks ?? 0) > 0 || (this.local?.state.stun ?? 0) > 0) return;
      const now = performance.now();
      if (now - this.lastSwingAt < SWING_COOLDOWN_MS) return;
      this.lastSwingAt = now;
      this.pendingSwing = true;
      this.viewSwingT = 0;
      const c = this.renderer.camera.position;
      this.effects.swing(c.x, c.y, c.z);
      return;
    }
    // Debounce: one request in flight at a time (the server also enforces a cooldown).
    if (performance.now() < this.actionLockUntil) return;
    this.pendingClick = true;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === "F3") {
      e.preventDefault();
      this.hud.toggleDebug();
      this.lastDebugUpdate = 0; // refresh on the next frame
    } else if (e.code === "Enter" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleReady();
    } else if (e.code === "KeyM" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleMute();
    }
  };

  private toggleReady(): void {
    const phase = this.room?.phase;
    if (phase !== "lobby" && phase !== "countdown") return;
    this.net.send(ClientMessage.Ready, !(this.me?.ready ?? false));
  }

  /** Snapshot for automated tests (exposed on window.__niddy in debug builds). */
  debugSnapshot() {
    const remotes: Record<string, { x: number; y: number; z: number; visible: boolean; prop: number; labelVisible: boolean; role: string; inPlay: boolean; anim: string | null }> = {};
    for (const [id, r] of this.remotes) {
      remotes[id] = { x: r.renderPos.x, y: r.renderPos.y, z: r.renderPos.z, visible: r.root.visible, prop: r.renderProp, labelVisible: r.labelVisible, role: r.role, inPlay: r.inPlay, anim: r.animation };
    }
    const local = this.local;
    return {
      sessionId: this.selfId,
      roomCode: this.net.roomCode,
      /** Timestamp of the frame the remote positions below were computed for. */
      frameTime: this.lastFrameTime,
      local: local ? { ...local.state, pending: local.pendingCount, corrections: local.corrections, lastCorrection: local.lastCorrection, maxCorrection: local.maxCorrection, prop: local.form.prop } : null,
      me: this.me ? { role: this.me.role, health: this.me.health, alive: this.me.alive, ready: this.me.ready, status: this.me.status, action: this.me.action, actionProgress: this.me.actionProgress, captures: this.me.captures, abilityReadyTick: this.me.abilityReadyTick, decoysLeft: this.me.decoysLeft, scanTick: this.me.scanTick } : null,
      skill: this.local ? { cd: this.local.state.skillCd, ticks: this.local.state.skillTicks } : null,
      entities: Object.fromEntries([...this.entityTracks].map(([id, r]) => [id, { x: r.renderPos.x, y: r.renderPos.y, z: r.renderPos.z, prop: r.renderProp }])),
      doors: FARM_MAP.interactives.doors.map((_, i) => ({ open: this.room?.doors.at(i)?.open ?? true, openness: this.env.doors.openness(i) })),
      lights: FARM_MAP.interactives.lightGroups.map((_, i) => ({ on: this.room?.lights.at(i)?.on ?? true, level: this.env.lights.level(i) })),
      devices: FARM_MAP.interactives.devices.map((_, i) => this.room?.devices.at(i)?.firedTick ?? 0),
      prisons: this.room ? Array.from({ length: this.room.prisons.length }, (_, i) => this.room!.prisons.at(i)?.count ?? 0) : [],
      skillCheck: this.skillCheck ? { ...this.skillCheck, needle: this.needleNow(this.skillCheck) } : null,
      skillResult: this.skillResult?.ok ?? null,
      bangMark: this.bangMark && performance.now() < this.bangMark.until ? this.bangMark.objective : -1,
      scan: this.lastScan,
      fx: { scan: this.abilityFx.scanVisible, danger: this.abilityFx.dangerVisible },
      volume: { volume: this.effects.volume, muted: this.effects.muted, ambient: this.effects.ambientVolume, effects: this.effects.effectsVolume },
      voices: this.effects.voiceCount,
      thunders: this.thunders.slice(-5),
      copies: this.propView.copyList().map((c) => c.key),
      objectives: this.room ? Array.from({ length: this.room.objectives.length }, (_, i) => ({ ...this.room!.objectives.at(i)! })) : [],
      escapeOpen: this.room?.escapeOpen ?? false,
      layoutSeed: this.room?.layoutSeed ?? 0,
      propsDrawn: this.propView.shown,
      gate: this.roundView.gate,
      results: this.room ? { winner: this.room.winner, escaped: this.room.escapedCount, captured: this.room.capturedCount, objectives: this.room.objectivesDone, seconds: this.room.roundSeconds } : null,
      phase: this.room?.phase ?? "",
      round: this.room?.round ?? 0,
      result: this.room?.result ?? "",
      yaw: this.look.yaw,
      camera: { x: this.renderer.camera.position.x, y: this.renderer.camera.position.y, z: this.renderer.camera.position.z },
      crosshair: { state: this.crosshair, prop: this.crosshairProp },
      viewModelVisible: this.viewModel.visible,
      effectsActive: this.effects.active,
      effectsEmitted: this.effects.emitted,
      remotes,
    };
  }

  debugFreezeCamera(frozen: boolean): void {
    this.cameraFrozen = frozen;
  }

  /** Test hook: a left click, without needing pointer lock. */
  debugClick(): void {
    this.primaryAction();
  }

  /** Test hook: toggle ready (same as pressing Enter). */
  debugReady(): void {
    this.toggleReady();
  }

  /** Test hook: set view direction without a mouse. */
  debugSetLook(yaw: number, pitch = 0): void {
    this.look.yaw = yaw;
    this.look.pitch = pitch;
  }

  dispose(): void {
    this.disposed = true;
    window.clearInterval(this.pingTimer);
    this.renderer.canvas.removeEventListener("click", this.requestLock);
    window.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("mousedown", this.onMouseDown);
    this.propView.reset();
    this.viewModel.removeFromParent();
    this.abilityFx.group.removeFromParent();
    for (const t of this.entityTracks.values()) t.dispose();
    this.entityTracks.clear();
    this.env.doors.onSwing = null;
    this.env.devices.hooks = null;
    // Lobby backdrop: doors open, lights on.
    this.env.doors.update([], 10);
    this.env.lights.update([], 0, 10);
    this.effects.dispose();
    this.look.releaseLock();
    this.look.dispose();
    this.keyboard.dispose();
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.local?.dispose();
    this.local = null;
  }
}
