import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import {
  BALANCE,
  HEAD_JUMP_DRAW_TICKS,
  headJumpCrown,
  headJumpReach,
  STAMINA,
  Button,
  ClientMessage,
  normalizeAngle,
  FARM_MAP,
  formFor,
  pushBodyAt,
  type PushBody,
  poseFromLean,
  dogBody,
  horseBody,
  FIXED_DT,
  FIXED_DT_MS,
  NO_PROP,
  PLAYER_COLORS,
  PLAYER_SHAPE,
  PROP_RULES,
  allowedButtons,
  SIM_TICKS_PER_INPUT_SEND,
  encodeInputFrame,
  formSpec,
  propType,
  rayUprightCylinder,
  bodyBounds,
  eyePoint,
  POSE,
  ROLLING,
  viewDirection,
  viewOrigin,
  viewRayHit,
  type AttackMessage,
  type FormSpec,
  type HitMessage,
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
  carryPose,
  SLAM_SKILL,
  doorCenter,
  dreadIntensity,
  smoothDread,
  vignetteOpacity,
  voiceModeLabel,
  type VoiceConfigMessage,
  type VoiceSignalIn,
  TRACTOR,
  TRACTOR_FORM,
  BARN,
  DOG,
  HORSES,
  COWS,
  cowInReach,
  cowStool,
  HorseMode,
  horsePoint,
  TRUCK,
  TRUCK_FORM,
  type TractorPose,
} from "@niddynight/shared";
import type { RoundView } from "../world/RoundView.js";
import type { EnvironmentViews } from "../world/Environment.js";
import { AbilityFx } from "../fx/AbilityFx.js";
import { coarseStatus, copyBody, entityAsPlayer, makeMe, seenPlayer, type Me } from "../networking/views.js";
import type { LocalSource } from "../player/LocalPlayer.js";
import type { QualitySettings } from "./quality.js";
import { FirstPersonLook } from "../camera/FirstPersonLook.js";
import { Effects, type AudioPrefs } from "../fx/Effects.js";
import { VoiceChat } from "../networking/VoiceChat.js";
import { clientConfig, voiceIceServers } from "./config.js";
import { NetworkClient } from "../networking/NetworkClient.js";
import { ServerClock } from "../networking/ServerClock.js";
import { KeyboardInput } from "../player/KeyboardInput.js";
import { PAD, type GamepadInput } from "../player/GamepadInput.js";
import { bindings, type KeyAction } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import { keyTok, padTok } from "../ui/glyphs.js";
import type { MenuNav } from "../ui/MenuNav.js";
import { Minimap, type GateLook, type MinimapView, type MinimapMate } from "../ui/Minimap.js";
import { uiPrefs } from "../ui/uiSettings.js";
import { LocalPlayer } from "../player/LocalPlayer.js";
import { RemotePlayer, SWING_SECONDS } from "../player/RemotePlayer.js";
import type { HitPlace } from "../ui/HitHealth.js";
import type { AbilitySlot, CrosshairState, GuideMark, Hud, LobbyRow } from "../ui/Hud.js";
import { LineupView, type LineupRow } from "../ui/LineupView.js";
import type { PropView } from "../world/PropView.js";
import { PropFx } from "../world/PropFx.js";
import { CollisionDebug, type DebugBody } from "../world/CollisionDebug.js";
import { IdLabels } from "../world/IdLabels.js";
import { clubInHand } from "../player/clubInHand.js";
import { DazedView } from "../player/dazed.js";
import { CrawlHands } from "../player/CrawlHands.js";
import { MilkerView } from "../player/milking.js";
import { RiderView } from "../player/riding.js";
import type { Renderer } from "./Renderer.js";

/** Testing branch: saved on/off state of the red collision outlines. */
const COLLIDERS_KEY = "niddynight.debug.colliders";

/** Don't simulate more than this much catch-up after a stall (e.g. background tab). */
const MAX_FRAME_DT = 0.25;
/** Camera glide between first person (human) and third person (prop) when changing form. */
const CAMERA_BLEND_S = 0.45;
/** The view's tumble when a horse throws us off. */
const THROWN_SECONDS = 1.5;
/** Thrown off a horse: back on the ground after this long. */
const LANDED_MS = 560;
/** Downed: eye height above the ground while lying face down (m). */
const DOWNED_EYE_HEIGHT = 0.35;
/** Third-person camera: pulls in instantly in front of a wall, eases back out at this rate (1/s). */
const CAMERA_EASE_OUT = 5;
/** Spectator camera distance behind the watched player. */
const SPECTATE_DISTANCE = 4;
/** After sending a transform, further clicks are ignored until the server answers (or this long passes). */
const ACTION_WAIT_MS = 700;
/** Swing cooldown as the client sees it (a little longer than the server's, so a local swing is never refused). */
const SWING_COOLDOWN_MS = (BALANCE.melee.cooldownTicks / 60) * 1000 + 60;

const NOTICE_TEXT: Record<NoticeMessage["code"], string> = {
  invalid: "Can't copy that",
  taken: "Already taken",
  out_of_range: "Too far",
  not_visible: "Out of sight",
  no_room: "No room",
  cooldown: "Too fast",
  no_exit: "No room to stand up",
  not_disguised: "Disguise first",
  decoy_limit: "No decoys left",
  decoy_spot: "No room",
  disguise_broken: "Disguise broken",
  hunter_taken: "Hunter is taken",
  pick_role: "Pick a role",
  role_locked: "Not during a round",
  voice_cooldown: "Too fast",
  setting_locked: "Not during a round",
  setting_cooldown: "Too fast",
};

/** Said under the winner, where the list of players doesn't explain it. */
const RESULT_REASON: Record<string, string> = {
  time_up: "Time ran out",
  hunter_left: "The hunter left",
  not_enough_players: "Not enough players",
};
/** What is being done while the ring fills, for screen readers. */
const ACTION_TEXT: Record<string, string> = { objective: "Repairing", capture: "Picking up", imprison: "Locking up", rescue: "Rescuing", gate: "Opening the gate", escape: "Escaping" };
/** A hunter's slam seen with fewer skill ticks left than this started a while ago (they just came into view): no late blast. */
const SLAM_FRESH_TICKS = SLAM_SKILL.ticks / 2;
/** How long the skill check's outcome stays on the ring. */
const SKILL_RESULT_MS = 600;
const AB = BALANCE.abilities;
const ENV = BALANCE.environment;
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** The minimap the player chose in Settings (Interface). */
const newMinimap = () => new Minimap(document.getElementById("minimap")!, uiPrefs.map === "old" ? "old" : "around");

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
  /** Where the tractor and the pickup are drawn this frame (base point), and where they last were (for their speed). */
  private readonly tractorPose: TractorPose = { ...TRACTOR.home };
  /** Chase camera: the yaw it last set, and when the player last turned the view themselves. */
  private followYaw = 0;
  private lookMovedAt = 0;
  private readonly tractorLast = { x: TRACTOR.home.x, z: TRACTOR.home.z, speed: 0 };
  private readonly truckPose: TractorPose = { ...TRUCK.home };
  private readonly truckLast = { x: TRUCK.home.x, z: TRUCK.home.z, speed: 0 };
  private readonly renderTilt = { x: 0, z: 0 };
  /** Rendered position plus pose, for the pose-aware eye (camera pivot) of a fallen / rolling prop. */
  private readonly anchor = { x: 0, y: 0, z: 0, tiltX: 0, tiltZ: 0, pose: 0, heading: 0 };
  private latestPing = 0;
  private fps = 0;
  private lastDebugUpdate = 0;
  private lastFrameTime = 0;
  private disposed = false;

  /** Latest room state (match phase etc.) and our own networked player. */
  private room: NetRoomState | null = null;
  private me: Me | null = null;
  /** Voice chat (null with ?voice=0). */
  private readonly voice: VoiceChat | null;
  /** Hunter proximity: the server's level as intensity 0..1, and the smoothed value the effects use. */
  private dreadTarget = 0;
  private dreadValue = 0;
  private lastSocialHud = 0;
  private lastSocialPhase = "";
  /** Originals someone is copying right now (from the bodies we receive: teammates, or everyone in the lobby). */
  private readonly occupied = new Set<number>();

  /** Last networked state of every original prop (pose + who is copying it). */
  private readonly propState: NetProp[] = [];
  /** Our own copy's prop flags (a cupboard's doors), from our body. */
  private selfFlags = 0;
  private propTime = 0;
  /** Prop sounds, water trails (derived from what is drawn). */
  private readonly propFx: PropFx;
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
  /** Player being watched while spectating. */
  private spectating = "";
  /** First-person club for the hunter. */
  private readonly viewModel = new THREE.Group();
  /** The hunter's own view of a stun. */
  private readonly dazed = new DazedView();
  private viewSwingT = -1;
  /** Test hook: keep the camera exactly where it is (pixel comparisons). */
  private cameraFrozen = false;

  private readonly propView: PropView;
  /** Testing branch: red collision outlines (off by default; the Collision outlines key toggles and remembers it). */
  private readonly collisionDebug: CollisionDebug;
  /** Downed: our hands on the ground at the sides of the view, crawling. */
  private readonly crawlHands: CrawlHands;
  /** 0..1: how far the first-person eye has sunk toward the ground (downed). */
  private downEye = 0;
  /** Testing branch: object ids floating over the map, toggled with the collision outlines. */
  private readonly idLabels: IdLabels;
  private readonly debugBodies: DebugBody[] = [];
  private readonly debugAnimals: PushBody[] = [];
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
  /** Seconds since a horse threw us (past THROWN_SECONDS: not falling). */
  private thrownT = THROWN_SECONDS;
  /** Our own body, seen while we climb onto a horse, hold on and fall off. */
  private readonly rider: RiderView;
  /** Our own body while we milk a cow. */
  private readonly milker: MilkerView;
  /** When hay last went into each cow's trough, as far as we heard (ms). */
  private readonly hayAt = COWS.map(() => -Infinity);
  private riderYaw: number | null = null;
  private riderGlance = 0;
  private stunned = "";
  private nextStars = 0;
  private shakeT = Infinity;
  private shakeAmp = 0;
  /** First-person running wobble: stride phase (advances with distance) and its smoothed strength. */
  private bobPhase = 0;
  private bobAmt = 0;
  private readonly bobLast = { x: 0, z: 0 };
  private lastScan: ScanResultMessage | null = null;
  /** Thunder seeds heard (tests: everyone hears the same ones). */
  private readonly thunders: number[] = [];

  constructor(
    private readonly renderer: Renderer,
    private readonly net: NetworkClient,
    private readonly hud: Hud,
    private readonly env: EnvironmentViews,
    /** The page's controller (polled by the app every frame, shared with the title screen). */
    private readonly pad: GamepadInput,
    /** Menu navigation for every overlay (pause, settings, dialogs). */
    private readonly nav: MenuNav,
  ) {
    this.propView = env.props;
    this.roundView = env.round;
    for (const p of FARM_MAP.props) if (!this.firstPropOfType.has(p.type)) this.firstPropOfType.set(p.type, p.id);
    this.look = new FirstPersonLook(renderer.canvas);
    this.look.onLockChanged((locked) => {
      this.look.loose = false;
      if (locked) { this.padPlay = false; this.padMenuOpen = false; this.focusAway = false; } // back on mouse and keyboard
      else {
        this.lockLostAt = performance.now();
        if (this.mapFreesMouse) {
          this.mapFreesMouse = false;
          if (!this.bigMapOpen) { this.focusAway = true; void this.captureMouse(); } // closed again already
        } else {
          this.captureId++; // freed on purpose: stop asking for it
          this.focusAway = document.hidden || !document.hasFocus();
        }
      }
      this.refreshPause();
    });
    this.keyboard.enabled = true;
    this.effects = new Effects(renderer.scene);
    this.propFx = new PropFx(this.propView, this.effects);
    this.collisionDebug = new CollisionDebug(renderer.scene, localStorage.getItem(COLLIDERS_KEY) === "1");
    this.crawlHands = new CrawlHands(renderer.scene);
    this.rider = new RiderView(renderer.scene);
    this.milker = new MilkerView(renderer.scene);
    this.idLabels = new IdLabels(FARM_MAP);
    this.idLabels.enabled = this.collisionDebug.enabled;
    renderer.scene.add(this.abilityFx.group);
    this.hud.setVolumeUI(this.effects.volume, this.effects.muted, this.effects.ambientVolume, this.effects.effectsVolume);
    this.hud.onReady(() => this.toggleReady());
    this.hud.onLineup({ enter: () => this.enterFarm(), back: () => this.backToLineup(), menu: () => { this.lineupMenuOpen = true; this.refreshPause(); } });
    this.hud.onSpectatePick = (id) => this.spectate(id);
    this.voice = clientConfig.voice ? new VoiceChat(net, () => this.selfId, clientConfig.iceServers) : null;
    // Joining was a click: the microphone prompt (once) and audio playback are allowed now.
    void this.voice?.start();
    this.hud.onVoiceAndRoles({
      pick: (role) => this.pickRole(role),
      mic: () => this.toggleMic(),
      peerMute: (id) => this.voice?.setPeerMuted(id, !this.voice.isPeerMuted(id)),
    });
    this.hud.onRoomSwitches({
      short: () => { if (this.room) this.net.send(ClientMessage.ShortTimers, !this.room.shortTimers); },
      limit: () => { if (this.room) this.net.send(ClientMessage.TimeLimit, !this.room.timeLimit); },
      teamMap: () => { if (this.room) this.net.send(ClientMessage.TeamMap, !this.room.teamMap); },
    });
    env.doors.resync();
    env.devices.resync();
    env.doors.onSwing = (i, open) => {
      const c = doorCenter(FARM_MAP.interactives.doors[i]!);
      this.effects.door(c[0], c[1], c[2], open);
    };
    env.lights.resync();
    env.lights.onSwitch = (g, on) => {
      const { switches, lightGroups } = FARM_MAP.interactives;
      const at = switches.find((s) => s.group === lightGroups[g])?.point;
      if (at) this.effects.lightSwitch(at[0], at[1], at[2], on);
    };
    env.devices.hooks = {
      fired: (d) => {
        const [x, y, z] = d.point;
        if (d.kind === "bell") this.effects.bell(x, y + 1.2, z);
        else if (d.kind === "crates") this.effects.crash(x, y, z);
        else if (d.kind === "tractor") this.effects.tractorChug(x, y + 1.2, z);
      },
      running: (d) => d.kind === "tap" ? this.effects.tap(d.point[0], d.point[1], d.point[2], d.hearRadius) : this.effects.tractorChug(d.point[0] + 0.3, d.point[1] + 1.4, d.point[2] - 0.4),
    };
    this.wireAnimals();
    env.truck.onBackfire = (x, y, z) => this.effects.truckBackfire(x, y, z);
    renderer.canvas.addEventListener("click", this.resume);
    window.addEventListener("blur", this.onFocusLost);
    document.addEventListener("visibilitychange", this.onFocusLost);
    window.addEventListener("keydown", this.onKeyDown);
    for (const t of ["keydown", "keyup", "blur"]) window.addEventListener(t, this.onEscKey, true);
    document.addEventListener("mousedown", this.onMouseDown);
    // The menu's controller / keyboard "back" (B, Start) and A on Resume: carry on with the controller.
    this.hud.onPauseNav({ back: () => this.padResume() });

    // Hunter's club in first person (a child of the camera, so the camera joins the scene).
    const club = clubInHand();
    club.rotation.set(-0.5, 0, -0.35);
    this.viewModel.add(club);
    this.viewModel.position.set(0.32, -0.42, -0.55);
    this.viewModel.visible = false;
    renderer.camera.add(this.viewModel, this.dazed.group);
    if (!renderer.camera.parent) renderer.scene.add(renderer.camera);

    this.pingTimer = window.setInterval(() => {
      this.net.ping((ms) => {
        this.latestPing = ms;
        this.hud.setPing(ms);
      });
    }, 2000);
  }

  get selfId(): string {
    return this.net.sessionId;
  }

  /**
   * The character lineup (lobby / countdown): a separate screen with a free
   * cursor where the player picks a role, then enters the farm warm-up. The
   * server's `lineup` flag is the truth; `lineupShown` follows it except while
   * a fade we started is running. On the farm the mouse works as in a match:
   * locked, and the menu shows whenever it's free.
   */
  private lineupShown = false;
  /** The lineup's own 3D scene (rendered instead of the farm while shown). */
  readonly lineupView = new LineupView();
  /** A lineup ↔ farm fade we started (until the server agrees or it times out). */
  private lineupSwitch: { to: boolean; at: number } | null = null;
  /** Lineup only: the menu opened with Esc. */
  private lineupMenuOpen = false;
  /** Controller: playing with a gamepad (no pointer lock needed); the menu then shows only when opened with Start. */
  private padPlay = false;
  private padMenuOpen = false;
  /** The player is on the controller (used it more recently than mouse and keyboard). */
  private get usingPad(): boolean {
    return inputDevice.usingPad;
  }
  /**
   * Key / button for an action, for hints: a glyph token (drawn as a keycap or
   * controller button by the HUD; plain text reads as the key's name). Follows
   * the player's bindings.
   */
  private k(action: "interact" | "revert" | "ability1" | "ability2"): string {
    return this.usingPad ? padTok(bindings.padOf(action)) : keyTok(bindings.keyLabel(action));
  }

  private lastPauseShown: boolean | null = null;
  /**
   * In play without the mouse: it was freed by switching tab or window, or the browser hasn't given it
   * back yet. The pause menu stays closed; a key or a click captures the mouse, Esc opens the menu.
   */
  private focusAway = false;
  private lockLostAt = -Infinity;

  /** Blur and tab switch: the lock may be released just before or just after this fires. */
  private readonly onFocusLost = (): void => {
    if (!document.hidden && document.hasFocus()) return;
    this.look.loose = false;
    if (this.look.locked || performance.now() - this.lockLostAt < 500) {
      this.focusAway = true;
      this.refreshPause();
    }
  };
  private lineupAsked = false;

  get lineupActive(): boolean {
    return this.lineupShown;
  }

  private get lobbyPhase(): boolean {
    const phase = this.room?.phase;
    return phase === "lobby" || phase === "countdown";
  }

  /** Lineup: go to the farm (needs a role pick). Called from a click or Enter, so the mouse can be locked right away. */
  enterFarm(lockMouse = true): void {
    if (!this.lineupShown || this.lineupSwitch || !this.me?.pick) {
      if (this.lineupShown && !this.me?.pick) this.hud.flashNotice(NOTICE_TEXT.pick_role);
      return;
    }
    this.effects.unlockAudio();
    if (lockMouse) void this.look.requestLock();
    this.net.send(ClientMessage.Lineup, false);
    this.switchLineup(false);
  }

  /** Pause menu (farm, lobby / countdown): back to the lineup to change role. Clears ready. */
  backToLineup(): void {
    if (this.lineupShown || this.lineupSwitch || !this.lobbyPhase) return;
    this.net.send(ClientMessage.Lineup, true);
    this.look.releaseLock();
    this.switchLineup(true);
  }

  private switchLineup(to: boolean): void {
    this.lineupSwitch = { to, at: performance.now() };
    this.hud.setFade(true);
    window.setTimeout(() => {
      this.lineupShown = to;
      this.lineupMenuOpen = false;
      this.applyLineup();
      this.hud.setFade(false);
    }, 350);
  }

  /** Follow the server's lineup flag (and the phase); runs every frame. */
  private syncLineup(): void {
    const me = this.me;
    if (clientConfig.skipLineup || !me) return;
    if (!this.lobbyPhase) {
      this.lineupSwitch = null;
      this.lineupAsked = false;
      if (this.lineupShown) { this.lineupShown = false; this.applyLineup(); }
      return;
    }
    if (this.lineupSwitch) {
      // Ours, in flight: done once the server agrees (or give up after 2 s and follow it).
      if (me.lineup === this.lineupSwitch.to || performance.now() - this.lineupSwitch.at > 2000) this.lineupSwitch = null;
      return;
    }
    // Back in the lobby without a role (joined mid-match, say): choose one in the lineup.
    if (!me.lineup && !me.pick && !this.lineupAsked) {
      this.lineupAsked = true;
      this.net.send(ClientMessage.Lineup, true);
    }
    if (me.lineup !== this.lineupShown) {
      this.lineupShown = me.lineup;
      if (this.lineupShown) this.look.releaseLock();
      this.applyLineup();
    }
  }

  private applyLineup(): void {
    this.hud.setLineupMode(this.lineupShown);
    this.keyboard.enabled = !this.lineupShown;
    this.refreshPause();
  }

  /** Lineup: the menu only when opened with Esc. Farm and match: the menu whenever the mouse is free. */
  private refreshPause(): void {
    this.hud.setLineupButton(this.lobbyPhase && !this.lineupShown && !clientConfig.skipLineup);
    const show = this.lineupShown ? this.lineupMenuOpen : this.look.locked || this.focusAway || this.bigMapOpen ? false : this.padPlay ? this.padMenuOpen : true;
    // Only on a change, so anything else hiding or showing the menu isn't overridden every frame.
    if (show !== this.lastPauseShown) {
      this.lastPauseShown = show;
      if (show) this.look.loose = false;
      this.hud.showPause(show);
    }
  }

  /** Canvas click, the menu's Resume, or Esc in the menu: back to play; in the lineup just close the menu. */
  readonly resume = (): void => {
    this.effects.unlockAudio();
    if (this.lineupShown) {
      this.lineupMenuOpen = false;
      this.refreshPause();
      return;
    }
    this.closeBigMap(false);
    if (this.look.locked) return;
    this.focusAway = true;
    this.look.loose = true;
    this.refreshPause();
    void this.captureMouse();
  };

  private captureId = 0;
  private escDown = false;
  private readonly onEscKey = (e: Event): void => {
    if (e instanceof KeyboardEvent ? e.code === "Escape" : true) this.escDown = e.type === "keydown";
  };
  /**
   * Captures the mouse for play. For about a second after its own Esc the browser refuses, and later
   * it wants a recent key or click, so this asks for a while; after that the next key or click does.
   * Never while Esc is still down: the browser would take the rest of that press as "free the mouse"
   * (and the menu would open).
   */
  private async captureMouse(): Promise<void> {
    const id = ++this.captureId;
    while (this.escDown && id === this.captureId && !this.disposed) await new Promise((r) => window.setTimeout(r, 30));
    for (let i = 0; i < 8 && this.focusAway && !this.look.locked && !this.disposed && id === this.captureId; i++) {
      await this.look.requestLock();
      await new Promise((r) => window.setTimeout(r, 200));
    }
  }

  /** In play: alive, not caged, not spectating (escaped / eliminated / joined mid-round). */
  private get inPlay(): boolean {
    return (this.me?.alive ?? true) && this.me?.status !== "captured";
  }

  /** The match minimap (bottom left); its view is reused every frame (no per-frame allocation). */
  private minimap = newMinimap();
  private minimapStyle = uiPrefs.map;
  /** The whole farm (map key), made the first time it is opened. */
  private bigMap: Minimap | null = null;
  private bigMapOpen = false;
  /** Opening the big map freed the mouse: closing it captures the mouse again. */
  private bigMapFreedMouse = false;
  /** The mouse is about to be freed by the big map opening, not by the player. */
  private mapFreesMouse = false;
  private readonly mmDone: boolean[] = FARM_MAP.round.objectives.map(() => false);
  private readonly mmGates: GateLook[] = FARM_MAP.round.escapes.map((): GateLook => "locked");
  private readonly mmCentre = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly mmMates: MinimapMate[] = [];
  private readonly mmView: MinimapView = { visible: false, machinesDone: this.mmDone, gates: this.mmGates, centre: this.mmCentre, self: false, mates: this.mmMates, mateCount: 0 };

  /**
   * Minimap, every frame: machines and gates straight from the synced room
   * state (public to everyone), our own position and facing, and, for a
   * survivor with the room's "Teammates on map" switch on, the teammates whose
   * bodies the server already sends us (never the hunter's).
   */
  private updateMinimap(room: NetRoomState, role: string, inRound: boolean): void {
    const v = this.mmView;
    v.visible = inRound && (role === "survivor" || role === "hunter");
    if (!this.bigMapAllowed) this.closeBigMap();
    if (this.minimapStyle !== uiPrefs.map) { // changed in Settings
      this.minimapStyle = uiPrefs.map;
      this.minimap = newMinimap();
    }
    if (!v.visible) {
      this.minimap.update(v);
      this.bigMap?.update(v);
      return;
    }
    for (let i = 0; i < this.mmDone.length; i++) this.mmDone[i] = room.objectives.at(i)?.done ?? false;
    for (let i = 0; i < this.mmGates.length; i++) this.mmGates[i] = room.gates.at(i)?.done ? "open" : room.gatesPowered ? "powered" : "locked";
    const st = this.status;
    // Out of play (escaped, eliminated): the map follows the teammate being watched, without our own arrow.
    v.self = !!this.me?.alive && st !== "escaped" && st !== "eliminated";
    const at = v.self ? this.renderPos : this.spectateTarget()?.renderPos ?? this.renderPos;
    this.mmCentre.x = at.x;
    this.mmCentre.y = at.y;
    this.mmCentre.z = at.z;
    this.mmCentre.yaw = this.look.yaw;
    let n = 0;
    if (role === "survivor" && room.teamMap) {
      for (const r of this.remotes.values()) {
        if (r.role !== "survivor" || !r.inPlay || r.status === "escaped" || r.status === "eliminated") continue;
        const m = this.mmMates[n] ?? (this.mmMates[n] = { x: 0, y: 0, z: 0, yaw: 0, color: 0, hurt: false });
        m.x = r.renderPos.x;
        m.y = r.renderPos.y;
        m.z = r.renderPos.z;
        m.yaw = r.renderYaw;
        m.color = r.colorIndex;
        m.hurt = r.status === "downed" || r.status === "carried" || r.status === "captured";
        n++;
      }
    }
    v.mateCount = n;
    this.minimap.update(v);
    this.bigMap?.update(v, this.bigMapOpen);
  }

  /** The map key: the whole farm over the scene, and away again. Play goes on. */
  private toggleBigMap(): void {
    if (this.bigMapOpen) { this.closeBigMap(); return; }
    if (!this.bigMapAllowed) return;
    this.bigMap ??= new Minimap(document.getElementById("bigmap")!, "whole");
    this.bigMapOpen = true;
    // While the mouse is captured the browser keeps Esc for itself (it frees the mouse, and may not be
    // captured again without a click). Freed by us instead, Esc reaches the game and closes the map.
    this.bigMapFreedMouse = this.look.locked || this.focusAway;
    this.mapFreesMouse = this.look.locked;
    this.captureId++; // no longer wanted
    this.look.loose = false;
    this.look.releaseLock();
  }

  /** Not outside a round, over the menu or under the blindfold. */
  private get bigMapAllowed(): boolean {
    return this.mmView.visible && !this.lastPauseShown && !(this.role === "hunter" && this.room?.phase === "preparation");
  }

  private closeBigMap(captureMouse = true): void {
    if (!this.bigMapOpen) return;
    this.bigMapOpen = false;
    if (this.bigMapFreedMouse) {
      this.bigMapFreedMouse = false;
      // Should the browser refuse the mouse, the game stays in view and a click captures it.
      this.focusAway = true;
      this.look.loose = captureMouse;
      if (captureMouse) void this.captureMouse();
    }
    this.refreshPause();
  }

  /** The cows as drawn here, who we see milking, and the dairy barn's sounds so far (tests). */
  debugCows() {
    return { self: this.local?.milking ?? 0, body: this.milker.visible, milkHealth: this.me?.milkHealth ?? 0, milked: this.me?.milked ?? false, cows: this.env.cows.map((c) => c.debug()), milking: this.env.milking.map((m) => m.active), sounds: { ...this.effects.cowSounds } };
  }

  /** The horses as drawn here, their sounds so far and what they left on the ground (tests). */
  debugHorses() {
    return { self: this.local?.riding ?? 0, body: this.rider.visible, horses: this.env.horses.map((h) => h.debug()), sounds: { ...this.effects.horseSounds }, droppings: this.env.droppings.count };
  }

  /** The dog as drawn here, and its sounds so far (tests). */
  debugDog() {
    return { ...this.env.dog.debug(), sounds: { ...this.effects.dogSounds } };
  }

  /** Tests: what the minimap shows. */
  debugMinimap() {
    return this.minimap.debug();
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
    this.selfFlags = myBody?.flags ?? 0;

    // Props first: the prediction world must match before we replay inputs against it.
    state.props.forEach((p, id) => {
      const c = this.propState[id];
      if (c && c.x === p.x && c.y === p.y && c.z === p.z && c.yaw === p.yaw && c.flags === (p.flags ?? 0)) return;
      this.propState[id] = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, flags: p.flags ?? 0 };
      this.local?.syncProp(id, p);
    });
    this.local?.props.refresh();
    // Doors too: prediction must collide with the leaves the server has.
    if (this.local) {
      state.doors.forEach((d, i) => this.local!.doors.set(i, d.open));
      this.local.doors.refresh();
      this.local.tractor.set(parkedTractor(state));
      this.local.truck.set(parkedTruck(state));
    }
    // Which originals are being copied right now (only knowable from bodies we receive: teammates, lobby).
    this.occupied.clear();
    state.bodies?.forEach((b, id) => { if (id !== this.selfId && b.prop !== NO_PROP) this.occupied.add(b.prop); });

    if (pub && myBody) {
      const src: LocalSource = { ...copyBody(myBody), role: pub.role, spawnSeq: pub.spawnSeq, carrying: state.teams?.get(this.selfId)?.carrying ?? false, quick: state.shortTimers };
      if (!this.local) {
        this.local = new LocalPlayer(src);
        this.propState.forEach((p, id) => this.local!.syncProp(id, p));
        this.local.props.refresh();
        state.doors.forEach((d, i) => this.local!.doors.set(i, d.open));
        this.local.doors.refresh();
        this.local.tractor.set(parkedTractor(state));
        this.local.truck.set(parkedTruck(state));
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

    // The farm dog (absent: too far off and out of sight for us to know).
    const dog = state.dogs?.get(DOG.key);
    if (!dog) this.env.dog.setAbsent();
    else if (newTick) this.env.dog.push(t, dog);

    this.env.horses.forEach((view, i) => {
      const h = state.horses?.get(`horse${i}`);
      if (!h) view.setAbsent();
      else if (newTick) view.push(t, h);
    });

    this.localDrinking = state.bodies?.get(this.selfId)?.drinking ?? false;
    this.env.cows.forEach((view, i) => view.set(state.cows?.get(`cow${i}`) ?? null));

  }

  /** Graphics quality changed: characters cast real shadows unless shadows are static-only. */
  applyQuality(q: QualitySettings): void {
    for (const r of this.remotes.values()) r.setCastShadow(q.dynamicShadows !== "none");
    this.env.dog.setCastShadow(q.dynamicShadows !== "none");
    for (const a of [...this.env.horses, ...this.env.cows]) a.setCastShadow(q.dynamicShadows !== "none");
  }

  /** Hunter only: the Prop Scan result. */
  onScan(msg: ScanResultMessage): void {
    this.lastScan = msg;
    this.hud.showScan(msg.count, msg.quadrants, AB.scan.resultSeconds);
  }

  /** A skill check starts (only ours ever arrives). */
  onSkillCheck(msg: SkillCheckMessage): void {
    this.pad.rumble(0.2, 70); // a nudge: look at the needle
    this.skillCheck = msg;
    this.skillResult = null;
    this.effects.skillCheckStart();
  }

  /** Needle position (0..1 along the arc) the server would judge for a press made now. */
  private needleNow(c: SkillCheckMessage): number {
    const seq = this.local?.upcomingSeq ?? 0;
    return (seq - c.startSeq - c.leadFrames) / c.travelFrames;
  }

  /** The volumes as they are now. */
  get audioPrefs(): AudioPrefs {
    return this.effects.prefs;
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

  /** Sound was switched on or off, by the menu or its key. */
  onMuteToggled: (() => void) | null = null;

  /** Lineup, warm-up and countdown: no round yet. */
  get waiting(): boolean {
    const phase = this.room?.phase;
    return !phase || phase === "lobby" || phase === "countdown";
  }

  toggleMute(): void {
    const muted = this.effects.toggleMute();
    this.onMuteToggled?.();
    this.hud.setVolumeUI(this.effects.volume, muted, this.effects.ambientVolume, this.effects.effectsVolume);
    this.hud.flashNotice(muted ? "Sound off" : "Sound on");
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
    if (msg.impact) {
      const [x, y, z] = msg.impact;
      this.effects.impact(x, y, z);
      // Our own swing connected with something: a short kick of the view and the pad. The same for a
      // wall, a prop or a disguised player; what a hit on a survivor (or decoy) cost comes in onHit.
      if (msg.by === this.selfId) this.kick(0.022, 0.35, 90);
      // Struck a prop (original or copy alike): it sounds like what it is made of and its loose parts jump.
      const hit = this.propView.nearestAt(x, y, z, 0.6);
      if (hit) {
        this.effects.propImpact(x, y, z, hit.type.behaviour.material, 0.8);
        this.propView.jolt(hit, 1);
      }
    }
  }

  /** Round events: a short line in the feed (and a sound for the big ones). */
  onEvent(e: RoundEventMessage): void {
    if (e.kind === "thunder") {
      this.thunders.push(e.seed ?? 0);
      this.env.lights.thunder(e.seed ?? 0);
      this.effects.thunder(e.seed ?? 0);
      return;
    }
    const me = e.who === this.selfId;
    const name = e.who ? this.nameOf(e.who) || "Someone" : "Someone";
    const objectiveName = e.objective !== undefined ? FARM_MAP.round.objectives[e.objective]?.name ?? "A machine" : "";
    const hunter = this.role === "hunter";
    const R = FARM_MAP.round;
    const prison = e.prison !== undefined ? R.prisons[e.prison] : undefined;
    // A few words each. What happens to ourselves is already on the HUD (the status under the clock, the bars): "".
    const text: Record<Exclude<RoundEventMessage["kind"], "thunder">, string> = {
      scanned: e.detected ? "The scan found you" : "The hunter scanned",
      decoy_found: hunter ? "It was a decoy" : "Decoy found",
      decoy_gone: "Decoy gone",
      rigged: `Goes off in ${Math.round(ENV.distraction.armDelayTicks / 60)} s`,
      skill_ok: "",
      skill_miss: "The hunter heard that",
      machine_fail: `${objectiveName} banged`,
      stunned: "",
      jump_rescue: me ? "You're free" : `${name} is free`,
      head_bonk: hunter ? "" : "Bonk",
      picked_up: hunter || me ? "" : `${name} picked up`,
      wriggled_free: `${name} broke free`,
      put_down: hunter || me ? "" : `${name} put down`,
      gates_powered: "The gates have power",
      downed: me ? "" : `${name} is down`,
      got_up: me ? "" : `${name} got up`,
      captured: me ? "" : `${name} captured`,
      rescued: me ? "Rescued" : `${name} rescued`,
      eliminated: me ? "" : `${name} is out`,
      escaped: me ? "" : `${name} escaped`,
      objective_done: `${objectiveName} repaired`,
      escape_open: `${e.gate !== undefined ? R.escapes[e.gate]?.name ?? "Gate" : "Gate"} open`,
      hunter_released: "The hunter is loose",
      birds: "Birds startled",
      cupboard: "",
      tractor_on: me ? "" : `${name} started the tractor`,
      tractor_off: e.reason === "hit" ? (me ? "Knocked off" : `${name} knocked off the tractor`) : e.reason === "fuel" ? "The tractor is out of fuel" : "",
      truck_on: me ? "" : `${name} started the pickup`,
      truck_off: e.reason === "hit" ? (me ? "Knocked off" : `${name} knocked off the pickup`) : e.reason ? "The pickup died" : "",
      dog_chase: "",
      dog_lost: "The dog gave up",
      hay: "",
      horse_threw: me ? "" : `${name} was thrown off`,
      room_setting: `${e.setting === "short_timers" ? "Short timers" : e.setting === "team_map" ? "Teammates on map" : "Round time limit"} ${e.on ? "on" : "off"}`,
      voice_mode: `Global voice ${e.global ? "on" : "off"}`,
    };
    if (e.kind === "skill_ok" || e.kind === "skill_miss") {
      this.skillResult = { ok: e.kind === "skill_ok", at: performance.now() };
      this.skillCheck = null;
      this.effects.skillCheckResult(e.kind === "skill_ok");
      if (e.kind === "skill_miss") this.pad.rumble(0.6, 220);
      if (e.kind === "skill_ok") return; // no feed line for routine success
    }
    if (e.kind === "birds" && e.at) this.effects.birds(e.at[0], e.at[1], e.at[2]);
    if (e.kind === "hay" && e.at) {
      const [x, y, z] = e.at;
      this.effects.hay(x, y, z);
      COWS.forEach((c, i) => { if (Math.hypot(c.x - x, c.z - z) < 2) this.hayAt[i] = performance.now(); });
    }
    if (e.kind === "truck_on" && e.at) {
      this.effects.truckStart(e.at[0], e.at[1] + 1, e.at[2]);
      this.env.truck.start();
    }
    if (e.kind === "truck_off" && e.at) {
      this.effects.truckDie(e.at[0], e.at[1] + 1, e.at[2]);
      this.env.truck.die();
    }
    if (e.kind === "horse_threw" && e.who) {
      if (e.who === this.selfId) {
        this.rider.thrown(THROWN_SECONDS);
        this.thrownT = 0;
        this.hud.flashNotice("Thrown off");
        this.pad.rumble(0.8, 350);
      }
      const at = () => (e.who === this.selfId ? this.renderPos : this.remotes.get(e.who!)?.renderPos);
      const from = at();
      if (from) this.effects.thrownOff(from.x, from.y, from.z);
      window.setTimeout(() => {
        const p = this.disposed ? undefined : at();
        if (!p) return;
        this.effects.fallen(p.x, p.y - 0.8, p.z);
        if (e.who !== this.selfId) return;
        this.effects.hurt();
        this.kick(0.05, 0.7, 200);
        if (this.role === "survivor" && this.room?.phase === "active") this.hud.flashDamage(); // it cost health (BALANCE.horse.throwDamage)
      }, LANDED_MS);
    }
    if (e.kind === "dog_chase") {
      this.hud.flashNotice("The dog is after you");
      this.pad.rumble(0.35, 200);
    }
    if (e.kind === "cupboard" && e.at) this.effects.cupboard(e.at[0], e.at[1], e.at[2], e.open === true);
    const line = text[e.kind];
    if (line) this.hud.feed(line[0]!.toUpperCase() + line.slice(1));
    if (e.kind === "captured" && prison) this.effects.captureClank(prison.lock.point[0], 1.2, prison.lock.point[2]);
    else if (e.kind === "rescued" && prison) this.effects.rescueUnlock(prison.lock.point[0], 1.2, prison.lock.point[2]);
    else if (e.kind === "escape_open" && e.gate !== undefined && R.escapes[e.gate]) {
      const g = R.escapes[e.gate]!;
      this.effects.gateCreak(g.lamp[0], 1.5, g.lamp[2]);
    }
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
    // Rumble for what happens to us: downed, picked up, stunned on the head.
    if (e.who === this.selfId) {
      if (e.kind === "downed") this.pad.rumble(1, 450);
      else if (e.kind === "picked_up") this.pad.rumble(0.7, 300);
      else if (e.kind === "stunned") this.pad.rumble(0.9, 600);
    }
    if (e.kind === "stunned") {
      this.stunUntil = performance.now() + BALANCE.headJump.stunTicks * (1000 / 60);
      this.stunned = e.who ?? "";
    }
    if (e.kind === "jump_rescue" || e.kind === "wriggled_free") this.effects.chime(!hunter);
    if (e.kind === "scanned" && e.detected) this.effects.chime(false);
    if (e.kind === "decoy_found" && hunter) {
      const c = this.renderer.camera.position;
      this.effects.decoyCrumble(c.x, c.y - 1, c.z);
    }
    if (e.kind === "objective_done" || e.kind === "escape_open" || e.kind === "gates_powered" || e.kind === "rescued" || e.kind === "escaped") this.effects.chime(true);
    else if (e.kind === "downed" || e.kind === "picked_up" || e.kind === "captured" || e.kind === "hunter_released") this.effects.chime(false);
  }

  /** We were hit (sent only to the survivor who was struck). */
  onHurt(msg: HurtMessage): void {
    this.pad.rumble(msg.disguiseBroken ? 0.75 : 0.5, msg.disguiseBroken ? 260 : 150);
    if (msg.by === "dog") {
      this.kick(0.035, 0, 0);
      // Where the dog is on our screen: 0 = ahead, positive = to the right.
      const dx = msg.fromX - this.renderPos.x, dz = msg.fromZ - this.renderPos.z;
      const yaw = this.look.yaw;
      this.hud.flashBite(Math.atan2(dx * Math.cos(yaw) - dz * Math.sin(yaw), -dx * Math.sin(yaw) - dz * Math.cos(yaw)));
      this.effects.hurt();
      if (msg.disguiseBroken) this.hud.flashNotice(NOTICE_TEXT.disguise_broken);
      return;
    }
    // A jolt of the view as the blow lands (the red edge and the push away from the hunter follow).
    this.kick(0.05, 0, 0);
    this.hud.flashDamage();
    this.effects.hurt();
    if (msg.disguiseBroken) this.hud.flashNotice(NOTICE_TEXT.disguise_broken);
  }

  /** Hunter: our swing or slam hit a survivor or a decoy (the same bar for both). */
  onHit(msg: HitMessage): void {
    this.hud.hitHealth.hit(msg, performance.now());
  }

  /**
   * Where the health bar of someone we hit goes on screen: just above them, or at the top of the
   * view when they stand so close that it would be off it. Hidden behind walls: we are still sent
   * them for a moment after losing sight, and the bar must not show what the scene doesn't.
   */
  private hitBarPlace(target: string): HitPlace {
    const r = this.entityTracks.get(target) ?? this.remotes.get(target);
    if (!r || !r.inPlay) return null;
    let top: number;
    // In human form: clear of the name label (RemotePlayer), which floats 0.35 m over the head.
    if (r.renderProp === NO_PROP) top = r.renderPos.y + PLAYER_SHAPE.halfHeight + PLAYER_SHAPE.radius + 0.35;
    else {
      const f = this.formOf(r.renderProp);
      const b = bodyBounds(f, { pose: poseFromLean(f, r.renderTiltX, r.renderTiltZ), tiltX: r.renderTiltX, tiltZ: r.renderTiltZ, heading: r.renderHeading });
      top = r.renderPos.y + f.centerToBase + b.height;
    }
    const cam = this.renderer.camera;
    const eye = cam.position;
    const d = { x: r.renderPos.x - eye.x, y: top - eye.y, z: r.renderPos.z - eye.z };
    const dist = Math.hypot(d.x, d.y, d.z) || 1;
    const ray = new RAPIER.Ray(eye, { x: d.x / dist, y: d.y / dist, z: d.z / dist });
    if (this.local!.phys.world.castRay(ray, Math.max(0, dist - 0.1), true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS)) return "hidden";
    cam.updateMatrixWorld();
    const v = this.hitBarPoint.set(r.renderPos.x, top + 0.15, r.renderPos.z).project(cam);
    if (v.z > 1 || Math.abs(v.x) > 1) return "hidden";
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { x: ((v.x + 1) / 2) * window.innerWidth, y: Math.max(7 * rem, ((1 - v.y) / 2) * window.innerHeight) };
  }
  private readonly hitBarPoint = new THREE.Vector3();

  /** A brief view shake (stronger wins over one already running), with an optional rumble. */
  private kick(amp: number, rumble: number, rumbleMs: number): void {
    // "Reduce motion" (Settings): no view shake, the rumble alone.
    const still = document.documentElement.classList.contains("reduce-motion");
    if (!still && (this.shakeT >= 0.35 || amp > this.shakeAmp * (1 - this.shakeT / 0.35))) {
      this.shakeT = 0;
      this.shakeAmp = amp;
    }
    if (rumble > 0) this.pad.rumble(rumble, rumbleMs);
  }

  onDrop(): void {
    this.hud.showReconnect(true);
  }

  onReconnect(): void {
    this.hud.showReconnect(false);
    this.clock.reset();
    // Voice connections are rebuilt from the list the server re-sends; the proximity level too.
    this.voice?.reconnected();
    this.voice?.announce();
    this.dreadTarget = 0;
  }

  /** The server's list of who we may talk to (changes with the phase, roles and Global Voice). */
  onVoicePeers(peers: string[]): void {
    this.voice?.setPeers(peers);
  }

  onVoiceSignal(msg: VoiceSignalIn): void {
    this.voice?.onSignal(msg);
  }

  onVoiceConfig(msg: VoiceConfigMessage): void {
    this.voice?.setIceServers(voiceIceServers(msg?.iceServers));
  }

  /** Hunter proximity level (only survivors get these, only when it changes). */
  onDread(level: number): void {
    this.dreadTarget = dreadIntensity(level);
  }

  private pickRole(role: "survivor" | "hunter"): void {
    const phase = this.room?.phase;
    if (phase !== "lobby" && phase !== "countdown") return;
    this.net.send(ClientMessage.PickRole, role);
  }

  private toggleMic(): void {
    if (!this.voice) { this.hud.flashNotice("Voice chat is off"); return; }
    if (this.voice.mic === "blocked") { this.hud.flashNotice("No microphone"); return; }
    this.voice.toggleMute(); // the microphone icon shows it
  }

  private toggleGlobalVoice(): void {
    const room = this.room;
    if (!room) return;
    if (room.phase !== "preparation" && room.phase !== "active") return; // everyone hears everyone anyway
    this.net.send(ClientMessage.VoiceMode, !room.voiceGlobal);
  }

  setVoiceVolume(v: number): void {
    this.voice?.setVolume(v);
  }

  /** Called every animation frame. */
  frame(now: number, frameDt: number): void {
    this.syncLineup();
    this.handlePad(frameDt);
    this.refreshPause();
    if (this.lineupShown && this.room) this.lineupView.update(this.lineupRows(this.room), this.selfId, frameDt);
    if (!this.local) return;
    this.lastFrameTime = now;
    this.fps += (1 / Math.max(frameDt, 1e-3) - this.fps) * 0.05;

    // Fixed-timestep simulation, decoupled from the display refresh rate.
    this.accumulator = Math.min(this.accumulator + frameDt, MAX_FRAME_DT);
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      if (this.inPlay && this.status !== "carried") this.tick(this.local);
    }

    const alpha = this.accumulator / FIXED_DT;
    const local = this.local;
    local.renderPosition(alpha, frameDt, this.renderPos);
    local.renderTilt(alpha, this.renderTilt);
    const renderTime = this.clock.renderTime(now);
    // Before anyone who might be on one.
    for (const h of this.env.horses) h.update(renderTime, frameDt);
    for (const c of this.env.cows) c.update(frameDt);
    this.updateMilkingSets(local, frameDt);
    for (const [id, remote] of this.remotes) {
      if (remote.renderRiding) remote.horse = this.env.horses[remote.renderRiding - 1] ?? null;
      // Standing still on a bench seat: sit down (pose only, derived on every client).
      remote.seated = remote.inPlay && remote.renderProp === NO_PROP && this.propView.seatAt(remote.renderPos.x, remote.renderPos.y - 0.9, remote.renderPos.z);
      remote.dazed = now < this.stunUntil && this.stunned === id;
      remote.update(renderTime, frameDt);
    }
    this.hangCarried();
    for (const track of this.entityTracks.values()) track.update(renderTime, frameDt);
    this.updatePushObstacles(local);
    if (this.status === "carried") this.holdOnHunter();
    this.updateRider(local, frameDt);
    this.updateMilker(local, frameDt);

    this.updateCamera(frameDt);
    this.updateProps(alpha, frameDt);
    this.updateTractor(alpha, frameDt);
    this.updateTruck(alpha, frameDt);
    this.env.dog.update(renderTime, frameDt);
    this.env.droppings.update(frameDt);
    if (!document.hidden) this.updateCollisionDebug();
    this.updateRoundWorld(now, frameDt);
    this.updateChaosWorld(now, frameDt);
    this.updateWeather(now, frameDt);
    this.updateViewModel(frameDt);
    this.effects.setListener(this.renderer.camera.position, this.look.yaw);
    this.updateFootsteps();
    this.effects.update(frameDt);
    this.voice?.update(frameDt);
    this.updateDread(frameDt);
    if (this.inPlay && this.status !== "carried" && !local.riding && !local.milking) this.updateCrosshair();
    else this.hud.setCrosshair("none");
    this.updateHeadJumpCue();
    this.updateHud(now);
    if (this.role === "hunter" && this.room?.phase === "active") this.hud.hitHealth.update(performance.now(), (id) => this.hitBarPlace(id));
    else this.hud.hitHealth.clear();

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
   * Bodies on a hunter's shoulder. Told only that a body is down, we see it is carried by where it is:
   * held up behind a hunter. It is then drawn hanging from that hunter as drawn here, not from its own
   * (server-timed) position, so it doesn't trail behind the hunter we are.
   */
  private hangCarried(): void {
    for (const h of this.remotes.values()) h.laden = this.status === "carried" && h.role === "hunter";
    for (const r of this.remotes.values()) {
      r.carrier = null;
      if (!r.downed || !r.inPlay || r.renderProp !== NO_PROP) continue;
      const base = r.renderPos.y - PLAYER_CENTER_HEIGHT;
      const held = (at: { x: number; y: number; z: number }) => base - (at.y - PLAYER_CENTER_HEIGHT) > 0.9 && Math.hypot(at.x - r.renderPos.x, at.z - r.renderPos.z) < 1.6;
      const on = (at: { x: number; y: number; z: number }, heading: number) => { r.carrier = { x: at.x, feet: at.y - PLAYER_CENTER_HEIGHT, z: at.z, heading }; };
      if (this.role === "hunter" && this.me?.carrying) { if (held(this.renderPos)) on(this.renderPos, this.look.yaw); }
      else for (const h of this.remotes.values()) if (h.role === "hunter" && h.inPlay && held(h.renderPos)) { on(h.renderPos, h.renderYaw); h.laden = true; }
      r.ride();
    }
  }

  /** Heading the hunter carrying us is drawn with (null when not carried). */
  private carriedHeading: number | null = null;

  /**
   * Carried: we don't predict; our body is drawn on the hunter's shoulder as we
   * see the hunter (interpolated), with the same shared carryPose the server
   * uses, so the two never drift apart on screen.
   */
  private holdOnHunter(): void {
    const local = this.local;
    let hunter: RemotePlayer | null = null;
    for (const r of this.remotes.values()) if (r.role === "hunter") hunter = r;
    if (!local || !hunter) { this.carriedHeading = null; return; }
    const p = hunter.renderPos;
    carryPose({ x: p.x, y: p.y, z: p.z, heading: hunter.renderHeading }, local.form.centerToBase, local.form.shape.radius, this.renderPos);
    this.renderTilt.x = this.renderTilt.z = 0;
    this.carriedHeading = hunter.renderHeading;
    this.carriedBy.x = p.x;
    this.carriedBy.z = p.z;
  }

  /**
   * On a horse: our body is drawn on its back as we see the horse (not predicted: the server holds
   * us), and the view turns with it. Looking around still works.
   */
  private updateRider(local: LocalPlayer, dt: number): void {
    const horse = this.inPlay && local.riding ? this.env.horses[local.riding - 1] ?? null : null;
    const p = this.renderPos, feet = this.riderFeet;
    feet.x = p.x; feet.y = p.y + local.form.centerToBase; feet.z = p.z;
    if (horse && !this.rider.visible) {
      this.pad.rumble(0.5, 400);
      this.riderGround = { ...feet };
    }
    const steady = document.documentElement.classList.contains("reduce-motion");
    for (const h of this.env.horses) h.calm = steady && h === this.rider.on;
    this.rider.steady = steady;
    this.rider.update(dt, horse, horse ? this.riderGround : feet, this.look.yaw, this.role as Role, PLAYER_COLORS[this.me?.colorIndex ?? 0] ?? 0xffffff);
    if (!horse) { this.riderYaw = null; return; }
    const at = horse.root.position, seat = horsePoint({ x: at.x, z: at.z, heading: horse.root.rotation.y }, HORSES.seat);
    p.x = seat.x; p.y = at.y + HORSES.saddle - local.form.centerToBase; p.z = seat.z;
    const heading = horse.root.rotation.y, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    // Climbing on we turn to face its mane; from then on the horse turns us.
    if (this.rider.climbing) {
      this.look.yaw = normalizeAngle(this.look.yaw + wrap(heading - this.look.yaw) * Math.min(1, dt * 9));
      this.look.pitch += (-0.85 - this.look.pitch) * Math.min(1, dt * 9); // a glance down as the leg goes over
      this.riderGlance = 0.6;
    } else if (this.riderGlance > 0) {
      this.riderGlance -= dt;
      this.look.pitch += (-0.6 - this.look.pitch) * Math.min(1, dt * 5);
    }
    if (!this.rider.climbing && this.riderYaw !== null) this.look.yaw = normalizeAngle(this.look.yaw + wrap(heading - this.riderYaw));
    this.riderYaw = heading;
  }
  /** Stools and buckets: one beside each cow somebody is milking, and the milker's pose follows it. */
  private updateMilkingSets(local: LocalPlayer, dt: number): void {
    this.env.milking.forEach((set, i) => {
      let seated = this.inPlay && local.milking === i + 1, drinking = seated && this.localDrinking;
      for (const r of this.remotes.values()) {
        if (r.milking === i + 1 && r.inPlay && r.isConnected) { seated = true; drinking = r.drinking; r.milk = { pose: set, yaw: cowStool(COWS[i]!).yaw }; }
        else if (r.milk?.pose === set) r.milk = null;
      }
      set.update(dt, seated, drinking);
    });
  }
  private localDrinking = false;

  /** At a cow: our own arms and the bucket, from the stool. The view turns to the udder as we sit, and up as we drink; looking around still works. */
  private updateMilker(local: LocalPlayer, dt: number): void {
    const i = this.inPlay ? local.milking - 1 : -1, p = this.renderPos, set = i >= 0 ? this.env.milking[i]! : null;
    const stool = set ? cowStool(COWS[i]!) : null;
    const before = this.milkerWas;
    this.milkerWas = i >= 0;
    if (stool && !before) this.pad.rumble(0.2, 120);
    if (before && !stool && this.inPlay && this.me?.milked) {
      this.hud.flashNotice(`+${BALANCE.milk.health} health`);
      this.effects.chime(true);
    }
    this.milker.update(dt, set, stool, { x: p.x, y: p.y + local.form.centerToBase, z: p.z }, this.role as Role, PLAYER_COLORS[this.me?.colorIndex ?? 0] ?? 0xffffff);
    if (!set || !stool) return;
    const turn = (yaw: number, pitch: number, rate: number) => {
      const d = yaw - this.look.yaw;
      this.look.yaw = normalizeAngle(this.look.yaw + Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * rate));
      this.look.pitch += (pitch - this.look.pitch) * Math.min(1, dt * rate);
    };
    if (set.t < 0.9) turn(stool.yaw, -1.1, 7);
    else if (set.drinkT > 0 && set.drinkT < 0.7) turn(stool.yaw, -0.25, 6);
  }
  private milkerWas = false;

  private readonly riderFeet = { x: 0, y: 0, z: 0 };
  /** Where we stood when we got on. */
  private riderGround = { x: 0, y: 0, z: 0 };

  /** Where the local body is drawn, with its pose (see eyePoint). */
  private viewAnchor(): { x: number; y: number; z: number; tiltX: number; tiltZ: number; pose: number; heading: number } {
    const a = this.anchor;
    a.x = this.renderPos.x; a.y = this.renderPos.y; a.z = this.renderPos.z;
    a.tiltX = this.renderTilt.x; a.tiltZ = this.renderTilt.z;
    a.pose = this.local?.state.pose ?? 0;
    a.heading = this.local?.state.heading ?? 0;
    return a;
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
    this.followVehicle(dt);
    const { yaw, pitch } = this.look;
    if (this.status === "captured") {
      this.orbit(this.renderPos);
    } else if (!this.inPlay) {
      this.spectateCamera();
    } else {
      const form = this.local!.form;
      const view = viewOrigin(this.local!.phys, form, this.viewAnchor(), yaw, pitch);
      if (form.cameraDistance > 0) {
        if (view.distance < this.camDistance) this.camDistance = view.distance;
        else this.camDistance += (view.distance - this.camDistance) * Math.min(1, dt * CAMERA_EASE_OUT);
        const d = viewDirection(yaw, pitch);
        this.eye.set(view.pivot.x - d.x * this.camDistance, view.pivot.y - d.y * this.camDistance, view.pivot.z - d.z * this.camDistance);
      } else {
        this.eye.set(view.camera.x, view.camera.y, view.camera.z);
      }
    }
    // Downed: the eye sinks with the collapse to just above the ground (face down, crawling),
    // and rises again on getting up.
    const lpe = this.local;
    // Carried, the eye is as low over the body, which lies on the hunter's shoulder: standing on it we would look out of the cellar's ceiling.
    const carried = this.status === "carried";
    const downView = this.inPlay && (carried || this.status === "downed") && !!lpe && lpe.form.cameraDistance <= 0 && !lpe.form.type;
    if (carried && downView) this.downEye = 1;
    this.downEye += ((downView ? 1 : 0) - this.downEye) * Math.min(1, dt * (downView ? 2.4 : 3.5));
    if (this.downEye > 0.001 && lpe && lpe.form.cameraDistance <= 0) this.eye.y -= (lpe.form.centerToEye - lpe.form.centerToBase - DOWNED_EYE_HEIGHT) * this.downEye;
    if (carried && downView) this.clearOfWalls();
    // On a horse or falling off it: through the eyes of the body we see.
    // "Reduce motion": the view turns with it but never tips, and the horse bucks gently (HorseView.calm).
    const steady = document.documentElement.classList.contains("reduce-motion");
    if (this.rider.weight > 0) {
      const w = this.rider.weight;
      this.eye.lerp(this.rider.eye, w * w * (3 - 2 * w));
    }
    if (this.milker.weight > 0) this.eye.lerp(this.milker.eye, this.milker.weight);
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
    // First-person wobble while running: one sway per step pair, in step with the footsteps.
    let roll = 0, nod = 0;
    const lp = this.local;
    const firstPerson = this.inPlay && this.status !== "captured" && !!lp && lp.form.cameraDistance <= 0 && !lp.form.type;
    const moved = Math.hypot(this.renderPos.x - this.bobLast.x, this.renderPos.z - this.bobLast.z);
    this.bobLast.x = this.renderPos.x;
    this.bobLast.z = this.renderPos.z;
    const speed = dt > 0 ? Math.hypot(lp?.state.vx ?? 0, lp?.state.vz ?? 0) : 0;
    const target = firstPerson && lp!.state.grounded ? Math.min(1, Math.max(0, (speed - 1.5) / 4.5)) : 0;
    this.bobAmt += (target - this.bobAmt) * Math.min(1, dt * 6);
    if (moved < 1) this.bobPhase += (moved / (speed > 5.2 ? 1.45 : 1.0)) * Math.PI;
    if (this.bobAmt > 0.001 && firstPerson) {
      const a = this.bobAmt;
      const s = Math.sin(this.bobPhase);
      const side = s * 0.022 * a;
      cam.position.x += Math.cos(yaw) * side;
      cam.position.z -= Math.sin(yaw) * side;
      cam.position.y += (Math.abs(Math.cos(this.bobPhase)) - 0.6) * 0.032 * a;
      roll = s * 0.014 * a;
      nod = Math.sin(this.bobPhase * 2) * 0.005 * a;
    }
    // Thrown by a horse: tipped over backwards to the ground, then up again.
    if (this.thrownT < THROWN_SECONDS) {
      this.thrownT += dt;
      if (firstPerson) {
        const k = Math.min(1, this.thrownT / THROWN_SECONDS), ease = (v: number) => v * v * (3 - 2 * v);
        const f = ease(Math.min(1, k / 0.45)) * (1 - ease(Math.max(0, (k - 0.6) / 0.4)));
        if (!steady) { nod += (0.4 - Math.min(0, pitch)) * f; roll += 0.3 * f; }
      }
    }
    // Stunned (hunter): the blow, then the view swims.
    const stun = this.role === "hunter" && firstPerson ? lp!.state.stun : 0;
    this.dazed.update(dt, stun / 60, BALANCE.headJump.stunTicks / 60, steady);
    nod += this.dazed.view.nod;
    roll += this.dazed.view.roll;
    // Bucked about.
    if (this.local?.riding && this.rider.on && !steady) {
      const tip = this.rider.on.pitch * this.rider.weight;
      nod += tip * 0.3;
      roll += Math.sin(performance.now() / 190) * 0.12 * Math.min(1, Math.abs(tip) * 3);
    }
    cam.rotation.order = "YXZ";
    cam.rotation.set(pitch + nod, yaw + this.dazed.view.turn, roll);
    cam.updateMatrixWorld();
    this.crawlHands.update(dt, cam, downView && !carried && this.downEye > 0.5, lpe ? Math.hypot(lpe.state.vx, lpe.state.vz) : 0, BALANCE.downed.crawlSpeed);
  }

  /** Carried: the eye is behind the hunter's back, which may be against a wall. */
  private clearOfWalls(): void {
    const local = this.local!, ray = this.wallRay;
    const h = this.carriedHeading;
    if (h === null) return;
    const back = Math.hypot(this.eye.x - this.carriedBy.x, this.eye.z - this.carriedBy.z);
    ray.origin.x = this.carriedBy.x; ray.origin.y = this.eye.y; ray.origin.z = this.carriedBy.z;
    ray.dir.x = Math.sin(h); ray.dir.y = 0; ray.dir.z = Math.cos(h);
    const hit = local.phys.world.castRay(ray, back + 0.15, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS | RAPIER.QueryFilterFlags.ONLY_FIXED);
    if (!hit) return;
    const d = Math.max(0, hit.timeOfImpact - 0.15);
    this.eye.x = this.carriedBy.x + ray.dir.x * d;
    this.eye.z = this.carriedBy.z + ray.dir.z * d;
  }
  private readonly wallRay = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
  private readonly carriedBy = { x: 0, z: 0 };

  /**
   * Driving: the chase camera swings back behind the vehicle whenever the player hasn't
   * turned the view (mouse or right stick) for a moment, so A/D steering always reads
   * the same way on screen. Looking around still works; it just eases back afterwards.
   */
  private followVehicle(dt: number): void {
    const lp = this.local;
    const now = performance.now();
    if (Math.abs(this.look.yaw - this.followYaw) > 1e-5) this.lookMovedAt = now;
    if (lp?.form.params.vehicle && this.inPlay && now - this.lookMovedAt > 900) {
      const d = Math.atan2(Math.sin(lp.state.heading - this.look.yaw), Math.cos(lp.state.heading - this.look.yaw));
      this.look.yaw = normalizeAngle(this.look.yaw + d * Math.min(1, dt * 3));
      this.look.pitch += (-0.22 - this.look.pitch) * Math.min(1, dt * 2);
    }
    this.followYaw = this.look.yaw;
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

  /**
   * A survivor who is out of the round (escaped or eliminated) while it goes on:
   * they watch their teammates still in play and pick one from the spectate bar.
   */
  private get survivorSpectating(): boolean {
    const phase = this.room?.phase;
    return this.role === "survivor" && (phase === "preparation" || phase === "active") && !this.inPlay && this.status !== "captured" && this.status !== "downed";
  }

  /** Teammates a survivor who is out can watch: survivors still in play (not caged), in a stable order. */
  private spectateCandidates(): RemotePlayer[] {
    return [...this.remotes.values()]
      .filter((r) => r.role === "survivor" && r.inPlay && r.status !== "captured")
      .sort((a, b) => (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0));
  }

  /** Who the spectator camera can follow, in the order the bar and click-to-switch use. */
  private spectatePool(): RemotePlayer[] {
    // Survivors who are out watch their teammates; with none left in play (only while the round wraps
    // up), or for mid-round spectators (who receive what the hunter sees), the hunter.
    if (this.survivorSpectating) {
      const team = this.spectateCandidates();
      if (team.length > 0) return team;
    }
    const roles = this.role === "spectator" ? ["hunter"] : ["survivor", "hunter"];
    return [...this.remotes.values()].filter((r) => r.inPlay && r.status !== "captured" && roles.includes(r.role));
  }

  /** Watch a given player (spectate bar, number keys), if they can be watched. */
  private spectate(id: string): void {
    if (!this.spectatePool().some((r) => r.sessionId === id)) return;
    this.spectating = id;
    if (this.room) this.updateSpectateBar(this.room); // highlight the pick right away, not on the next frame
  }

  /** Spectate bar: the teammates still in play, for a survivor who is out. */
  private updateSpectateBar(room: NetRoomState): void {
    if (this.survivorSpectating) {
      const team = this.spectateCandidates();
      this.spectateTarget(); // keeps the selection valid
      this.hud.setSpectate(team.length > 0 ? team.map((r) => ({ id: r.sessionId, name: this.nameOf(r.sessionId) || "Survivor", down: r.status === "downed" })) : null, this.spectating);
    } else {
      this.hud.setSpectate(null, "");
    }
  }

  private spectateTarget(): RemotePlayer | null {
    const alive = this.spectatePool();
    if (alive.length === 0) return null;
    const cur = alive.find((r) => r.sessionId === this.spectating);
    if (cur) return cur;
    this.spectating = alive[0]!.sessionId;
    return alive[0]!;
  }

  private tick(local: LocalPlayer): void {
    // The same role/state rules the server applies (held hunter, downed survivor), so prediction agrees.
    // Controller buttons only while playing (not in the lineup or a menu).
    const padOff = this.lineupShown || this.lastPauseShown === true;
    const padBits = padOff ? (this.pad.clear(), 0) : this.pad.sample();
    const keyBits = this.hud.menuOpen ? (this.keyboard.clear(), 0) : this.keyboard.sample();
    let buttons = (keyBits | padBits) & allowedButtons(this.role as Role, this.status, this.room?.phase ?? "lobby", this.me?.carrying ?? false);
    // Stunned by a head-jump: the server ignores these too (movement is frozen by the shared step).
    if (local.state.stun > 0) buttons &= ~(Button.Attack | Button.Ability1 | Button.Ability2 | Button.Interact);
    // Both hands full: the server ignores everything but the frame itself.
    // At a cow a press of a movement key or E still gets us up.
    if (local.riding || local.milking) { if (local.riding) buttons = 0; this.pendingSwing = this.pendingClick = false; }
    if (this.pendingSwing) {
      this.pendingSwing = false;
      buttons |= Button.Attack;
    }
    const input: MoveInput = { buttons, yaw: this.look.yaw, pitch: this.look.pitch };
    // Driving with the controller is analog; direction keys held on the keyboard win.
    const vehicle = local.form.params.vehicle !== undefined;
    if (vehicle && !padOff && (keyBits & (Button.Forward | Button.Back | Button.Left | Button.Right)) === 0) {
      const drive = this.pad.drive();
      if (drive) input.drive = drive;
    }
    const speedBefore = Math.hypot(local.state.vx, local.state.vz);
    // A click becomes a transform request on this frame, with the target resolved
    // from the same state and view direction the server will validate it with.
    let target: number | undefined;
    if (this.pendingClick) {
      this.pendingClick = false;
      const t = this.crosshair === "occupied" || vehicle ? null : local.transformTarget(input.yaw, input.pitch);
      if (t !== null && t !== local.form.prop && !this.occupied.has(t)) {
        target = t;
        this.actionLockUntil = performance.now() + ACTION_WAIT_MS;
      }
    }
    const seq = local.predict(input);
    // Ran into something: far more speed gone in one tick than the brake can take.
    if (vehicle) {
      const lost = speedBefore - Math.hypot(local.state.vx, local.state.vz);
      if (lost > 1.5) this.pad.rumble(Math.min(1, lost / 8), 160);
    }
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
  private updateProps(alpha: number, frameDt: number): void {
    const local = this.local!;
    for (let id = 0; id < this.propState.length; id++) {
      const p = this.propState[id];
      if (p) this.propView.setPose(id, p.x, p.y, p.z, p.yaw, p.flags);
    }
    const live = this.liveCopies;
    live.clear();
    if (local.form.type && this.inPlay) {
      const tilted = this.renderTilt.x !== 0 || this.renderTilt.z !== 0;
      const base = tilted ? this.renderPos.y + local.form.centerToBase : this.settleOnGround(this.renderPos.x, this.renderPos.y + local.form.centerToBase, this.renderPos.z, local.form.prop);
      this.propView.setCopy(this.selfId, local.form.type.id, this.renderPos.x, base, this.renderPos.z, this.status === "carried" && this.carriedHeading !== null ? this.carriedHeading : local.renderHeading(alpha), this.renderTilt.x, this.renderTilt.z, this.selfFlags);
      live.add(this.selfId);
    }
    for (const [id, r] of this.remotes) {
      if (r.renderProp === NO_PROP || !r.inPlay) continue;
      const f = this.formOf(r.renderProp);
      const tilted = r.renderTiltX !== 0 || r.renderTiltZ !== 0;
      const base = tilted ? r.renderPos.y + f.centerToBase : this.settleOnGround(r.renderPos.x, r.renderPos.y + f.centerToBase, r.renderPos.z, r.renderProp);
      this.propView.setCopy(id, f.type!.id, r.renderPos.x, base, r.renderPos.z, r.renderHeading, r.renderTiltX, r.renderTiltZ, r.flags);
      live.add(id);
    }
    // Decoys: drawn exactly like a player's copy (same geometry, same settling on the ground).
    for (const [id, r] of this.entityTracks) {
      if (r.renderProp === NO_PROP) continue;
      const f = this.formOf(r.renderProp);
      const tilted = r.renderTiltX !== 0 || r.renderTiltZ !== 0;
      const base = tilted ? r.renderPos.y + f.centerToBase : this.settleOnGround(r.renderPos.x, r.renderPos.y + f.centerToBase, r.renderPos.z, r.renderProp);
      const key = `entity:${id}`;
      this.propView.setCopy(key, f.type!.id, r.renderPos.x, base, r.renderPos.z, r.renderHeading, r.renderTiltX, r.renderTiltZ, r.flags);
      live.add(key);
    }
    this.propView.pruneCopies(live);
    // Distance culling (same rule for originals, copies and decoys).
    const cam = this.renderer.camera.position;
    this.propView.updateCulling(cam.x, cam.z, this.env.quality.propDistance);
    // Ambient and part animation (same for originals and copies), then the sounds it makes.
    this.propTime += frameDt;
    this.propView.animate(this.propTime, frameDt, cam.x, cam.z);
    this.propFx.update(frameDt, cam.x, cam.y, cam.z);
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
    // The vehicles have a contact blob on every preset; on High they cast a real shadow as well.
    if (this.env.tractor.root.visible) blobs.add(this.tractorPose.x, this.tractorPose.y, this.tractorPose.z, 1.55);
    if (this.env.truck.root.visible) blobs.add(this.truckPose.x, this.truckPose.y, this.truckPose.z, 1.9);
    if (q.dynamicShadows === "none") for (const h of this.env.horses) if (h.root.visible) {
      for (const f of [0.5, -0.5]) { const p = horsePoint({ x: h.root.position.x, z: h.root.position.z, heading: h.root.rotation.y }, f); blobs.add(p.x, 0, p.z, 0.6); }
    }
    if (q.dynamicShadows === "none") for (const c of COWS) for (const f of [0.5, -0.5]) blobs.add(c.x, 0, c.z + f, 0.55);
    if (q.dynamicShadows === "none" && this.env.dog.root.visible) blobs.add(this.env.dog.root.position.x, 0, this.env.dog.root.position.z, 0.42);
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
   * distraction devices, ability visuals (scan pulse, slam shockwave,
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
    const listener = this.renderer.camera.position;
    const hunterSkill = (st: number, prev: number, at: { x: number; y: number; z: number }) => {
      if (prev !== 0 || st < SLAM_FRESH_TICKS) return;
      const feet = { x: at.x, y: at.y - PLAYER_CENTER_HEIGHT, z: at.z };
      this.abilityFx.impact(feet.x, feet.y, feet.z);
      this.effects.slamImpact(feet.x, feet.y, feet.z);
      const d = Math.hypot(listener.x - feet.x, listener.z - feet.z);
      if (d < 10) {
        this.shakeT = 0;
        this.shakeAmp = 0.06 * (1 - d / 10);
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
        }
        this.myDecoysLeft = me.decoysLeft;
      }
    }
    this.abilityFx.update(dt);

    // Machinery hum at the finished generator (1) and auger (2).
    [1, 2].forEach((oi, slot) => {
      const o = room.objectives.at(oi);
      const pt = FARM_MAP.round.objectives[oi]?.point;
      this.effects.setHum(slot, o?.done && pt ? { x: pt[0], y: pt[1], z: pt[2] } : null);
    });
  }

  /**
   * Places a vehicle for this frame: parked where the room says, or under its driver (predicted
   * for us, interpolated for others; the room's copy when the driver's body isn't sent to us).
   * Returns whether to draw it and the driver's colour, and tracks its speed.
   */
  private placeVehicle(t: TractorPose, last: { x: number; z: number; speed: number }, form: FormSpec, driver: string, parked: TractorPose, wasShown: boolean, alpha: number, dt: number): { shown: boolean; color: number | null } {
    const room = this.room!;
    const local = this.local;
    let color: number | null = null;
    // Driven, the room doesn't say where it is: without the driver's body we don't know, so it isn't drawn.
    let shown = !driver;
    const toBase = form.centerToBase;
    const remote = driver ? this.remotes.get(driver) : undefined;
    if (driver && driver === this.selfId && local?.form.key === form.key) {
      t.x = this.renderPos.x; t.y = this.renderPos.y + toBase; t.z = this.renderPos.z;
      t.heading = local.renderHeading(alpha);
      color = this.me?.colorIndex ?? 0;
      shown = true;
    } else if (remote && remote.driving && remote.inPlay) {
      t.x = remote.renderPos.x; t.y = remote.renderPos.y + toBase; t.z = remote.renderPos.z;
      t.heading = remote.renderHeading;
      color = room.players.get(driver)?.colorIndex ?? 0;
      shown = true;
    } else {
      // Parked, or driven with the driver's first snapshots still on their way (the room's pose is where they got on).
      if (driver) shown = wasShown && !!room.bodies?.get(driver);
      const k = driver ? Math.min(1, dt * 8) : 1;
      t.x += (parked.x - t.x) * k; t.y += (parked.y - t.y) * k; t.z += (parked.z - t.z) * k;
      let dh = parked.heading - t.heading;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      t.heading += dh * k;
      if (driver) color = room.players.get(driver)?.colorIndex ?? 0;
    }
    const moved = Math.hypot(t.x - last.x, t.z - last.z);
    last.x = t.x; last.z = t.z;
    if (dt > 0) last.speed += (Math.min(12, moved / dt) - last.speed) * Math.min(1, dt * 5);
    return { shown, color };
  }

  /** The tractor, with its driver seated in their colour and the engine running. */
  private updateTractor(alpha: number, dt: number): void {
    const room = this.room;
    if (!room) return;
    const t = this.tractorPose, view = this.env.tractor;
    const driver = room.tractorDriver ?? "";
    const { shown, color } = this.placeVehicle(t, this.tractorLast, TRACTOR_FORM, driver, tractorPose(room), view.root.visible, alpha, dt);
    view.root.visible = shown;
    view.update(t, color, this.tractorLast.speed, dt);
    this.effects.setEngine(driver && shown ? { x: t.x, y: t.y + 1, z: t.z } : null, this.tractorLast.speed);
  }

  /** What the dog and the horses do, heard and seen. */
  private wireAnimals(): void {
    const { dog, horses } = this.env, fx = this.effects;
    for (const c of this.env.cows) c.onMoo = (x, y, z) => fx.moo(x, y, z);
    for (const m of this.env.milking) {
      m.onSquirt = (x, y, z) => fx.squirt(x, y, z);
      m.onGulp = (x, y, z, last) => fx.gulp(x, y, z, last);
    }
    for (const h of horses) h.onSound = (sound, x, y, z, strength) => fx.horse(sound, x, y, z, strength);
    dog.onSound = (sound, x, y, z) => fx.dog(sound, x, y, z);
    dog.onStep = (x, y, z, running) => fx.paws(x, y, z, x > BARN.area.minX && x < BARN.area.maxX && z > BARN.area.minZ && z < BARN.area.maxZ ? "wood" : "grass", running);
    dog.onPee = (x, z) => fx.wetPatch(x, 0, z, 0.45);
  }

  /** The broken pickup: the same, plus its wheels, its backfires and its dead, smoking engine. */
  private updateTruck(alpha: number, dt: number): void {
    const room = this.room;
    if (!room) return;
    const t = this.truckPose, view = this.env.truck;
    const driver = room.truckDriver ?? "";
    const fromX = this.truckLast.x, fromZ = this.truckLast.z;
    const { shown, color } = this.placeVehicle(t, this.truckLast, TRUCK_FORM, driver, truckPose(room), view.root.visible, alpha, dt);
    const back = (t.x - fromX) * -Math.sin(t.heading) + (t.z - fromZ) * -Math.cos(t.heading) < 0;
    const steer = !driver ? 0 : driver === this.selfId ? this.local?.state.steer ?? 0 : room.bodies?.get(driver)?.steer ?? 0;
    view.root.visible = shown;
    view.update(t, color, this.truckLast.speed * (back ? -1 : 1), steer, room.truckDead ?? false, dt);
    this.effects.setTruckEngine(driver && shown ? { x: t.x, y: t.y + 1, z: t.z } : null, this.truckLast.speed);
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
      if (s.d >= (sprint ? 1.45 : 1.0)) {
        s.d = 0;
        this.effects.footstep(x, feetY, z, surface(feetY, x, z), sprint || heavy);
      }
    };
    const local = this.local;
    if (local && this.inPlay) {
      const feet = this.renderPos.y + local.form.centerToBase;
      // Crawling (downed) is silent.
      if (!local.form.type && !local.form.params.vehicle && local.state.grounded && this.status !== "downed") step(this.selfId, this.renderPos.x, feet, this.renderPos.z, Math.hypot(local.state.vx, local.state.vz) > 5.2, this.role === "hunter");
      if (local.form.type && local.state.grounded && !this.wasGrounded && local.state.vy <= 0) this.effects.footstep(this.renderPos.x, feet, this.renderPos.z, surface(feet, this.renderPos.x, this.renderPos.z), true);
      this.wasGrounded = local.state.grounded;
    }
    for (const [id, r] of this.remotes) {
      const prev = this.lastRemoteProp.get(id);
      this.lastRemoteProp.set(id, r.renderProp);
      if (prev !== undefined && prev !== r.renderProp && r.inPlay) this.effects.transformPop(r.renderPos.x, r.renderPos.y - 0.6, r.renderPos.z);
      if (!r.inPlay || r.renderProp !== NO_PROP || !r.root.visible || r.downed || r.renderRiding) { this.stride.delete(id); continue; }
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

  /**
   * What E would do here, as one verb ("" for nothing): the nearest thing in reach. The server
   * decides again when it is pressed; what can't be used right now is simply not offered.
   */
  private interactPrompt(): string {
    const local = this.local;
    const room = this.room;
    if (!local || !room) return "";
    const s = local.state;
    const feet = s.y + local.form.centerToBase;
    let best = "", bestD = Infinity;
    const offer = (verb: string, d: number) => { if (d < bestD) { bestD = d; best = verb; } };
    const at = (stand: readonly [number, number, number], range: number) => {
      const d = Math.hypot(stand[0] - s.x, stand[2] - s.z);
      return d <= range && Math.abs(feet - stand[1]) <= 0.6 ? d : Infinity;
    };
    const sites = FARM_MAP.round;
    if (this.role === "hunter" && this.me?.carrying) {
      sites.prisons.forEach((p, i) => { if ((room.prisons.at(i)?.count ?? 0) < p.slots.length) offer("Lock up", at(p.lock.stand, BALANCE.carry.range)); });
      return best;
    }
    if (this.role === "hunter" && room.phase === "active") {
      // Bodies the hunter can see lying there, nothing more.
      for (const r of this.remotes.values()) if (r.inPlay && r.downed && r.root.visible && Math.hypot(r.renderPos.x - s.x, r.renderPos.y - s.y, r.renderPos.z - s.z) <= BALANCE.capture.range) return "Pick up";
    }
    // The tractor comes first (the server checks it before doors and devices).
    const tx = room.tractorX ?? TRACTOR.home.x, tz = room.tractorZ ?? TRACTOR.home.z;
    const warmup = room.phase === "lobby" || room.phase === "countdown";
    if ((this.role === "survivor" || (warmup && this.role === "none")) && !local.form.type && !room.tractorDriver && Math.hypot(tx - s.x, tz - s.z) <= BALANCE.tractor.mountRange) {
      if (warmup) return "Drive";
      if (room.phase !== "active" && room.phase !== "preparation") return "";
      if (!this.me?.tractorUsed) return "Drive";
    }
    // Then the broken pickup: one ride for everyone, then it is dead.
    const kx = room.truckX ?? TRUCK.home.x, kz = room.truckZ ?? TRUCK.home.z;
    if ((this.role === "survivor" || (warmup && this.role === "none")) && !local.form.type && !room.truckDriver && Math.hypot(kx - s.x, kz - s.z) <= BALANCE.truck.mountRange) {
      if (!room.truckDead && (warmup || room.phase === "active" || room.phase === "preparation")) return "Drive";
    }
    // The horses: they look rideable.
    if (!local.form.type && (warmup || room.phase === "active" || room.phase === "preparation") && !this.me?.carrying && s.stun === 0) {
      for (const h of this.env.horses) {
        const at = h.track.latest;
        if (at && at.mode !== HorseMode.Buck && at.mode !== HorseMode.Rear && at.mode !== HorseMode.Bolt && Math.abs(feet - at.y) < 0.5 && Math.hypot(at.x - s.x, at.z - s.z) <= BALANCE.horse.mountRange) return "Ride";
      }
    }
    // The cows: the nearer of milking one and feeding it (the server asks the same cowInReach).
    const cow = !local.form.type && Math.abs(feet) < 0.5 && s.stun === 0 && (warmup ? this.role === "none" : this.role === "survivor" && (room.phase === "active" || room.phase === "preparation")) ? cowInReach(s.x, s.z) : null;
    if (cow) {
      if (cow.kind === "feed") return performance.now() - this.hayAt[cow.index]! > (BALANCE.cow.fedTicks / 60) * 1000 ? "Feed" : "";
      return this.env.milking[cow.index]!.active || (!warmup && this.me?.milked) ? "" : "Milk";
    }
    FARM_MAP.interactives.doors.forEach((d, i) => {
      const c = doorCenter(d);
      const dist = Math.hypot(c[0] - s.x, c[2] - s.z);
      if (dist <= ENV.door.range && Math.abs(feet - d.hinge[1]) < 0.8) offer(room.doors.at(i)?.open ? "Close" : "Open", dist);
    });
    FARM_MAP.interactives.switches.forEach((sw) => {
      const g = FARM_MAP.interactives.lightGroups.indexOf(sw.group);
      offer(room.lights.at(g)?.on === false ? "Light on" : "Light off", at(sw.stand, ENV.lights.range));
    });
    if (this.role === "survivor" && room.phase === "active") {
      // Machines are repaired by hand: only in human form.
      if (!local.form.type) sites.objectives.forEach((o, i) => { if (!room.objectives.at(i)?.done) offer("Repair", at(o.stand, BALANCE.objectives.range)); });
      sites.prisons.forEach((p, i) => { if ((room.prisons.at(i)?.count ?? 0) > 0) offer("Rescue", at(p.lock.stand, BALANCE.rescue.range)); });
      if (room.gatesPowered) sites.escapes.forEach((e, i) => { if (!room.gates.at(i)?.done) offer("Open gate", at(e.lever.stand, BALANCE.gate.range)); });
      FARM_MAP.interactives.devices.forEach((dv) => offer(dv.kind === "tap" ? "Turn on" : "Rig", at(dv.stand, ENV.distraction.range)));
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
    const gates: Array<{ progress: number; done: boolean; busy: boolean } | undefined> = [];
    room.gates.forEach((g, i) => { gates[i] = g; });
    this.roundView.update(objectives, counts, gates, room.gatesPowered, now / 1000, dt);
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
    this.viewModel.visible = this.role === "hunter" && this.inPlay && !this.rider.visible && !this.milker.visible;
    // Ground Slam in first person: the club drives down at once and stays low for the recovery.
    const st = this.local?.state.skillTicks ?? 0;
    const club = this.viewModel.children[0]!;
    if (this.role === "hunter" && st > 0) {
      const k = 1 - st / SLAM_SKILL.ticks;
      club.rotation.set(Math.max(-1.4, 1.1 - k * 10), 0, -0.05);
      this.viewModel.position.y = -0.2 - Math.min(1, k * 6) * 0.3;
      return;
    }
    if (this.viewModel.position.y !== -0.42 && this.viewSwingT < 0) {
      this.viewModel.position.y = -0.42;
      club.rotation.set(-0.5, 0, -0.35);
    }
    if (this.dazed.sag > 0) {
      const sag = this.dazed.sag, sway = Math.sin(performance.now() / 380) * 0.07 * sag;
      this.viewSwingT = -1;
      this.viewModel.position.y = -0.42 - 0.1 * sag;
      club.rotation.set(-0.5 - 0.45 * sag + sway, 0, -0.35 - 0.3 * sag + sway);
      return;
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
   * Crosshair: amber ring over a prop we can become, slashed red ring over a prop
   * another player is already a copy of (the original, or a player's copy), white
   * dot otherwise. The hunter's crosshair is always the white dot: it never reveals anything.
   * One ray from the camera through the prediction world (map + props) per
   * frame, plus a cheap analytic test against the few player copies. Range is
   * measured from the player, not from the third-person camera.
   */
  /**
   * Aiming aid for the head-jump: we're a prop in the air, still above the crown of a hunter
   * we can see, and inside the landing zone horizontally (the same rule the server applies, to
   * the hunter as drawn and to where they should be by now; it only shows where to land and
   * decides nothing). Ping beyond the server's cap isn't made up for: the drawn hunter is then
   * that much too late, and the zone lies ahead of them.
   */
  private updateHeadJumpCue(): void {
    const local = this.local;
    let on = false;
    if (local && local.form.type && this.inPlay && this.role === "survivor" && this.status === "active" && this.room?.phase === "active" && !local.state.grounded) {
      const { x, y, z } = this.renderPos;
      const base = y + local.form.centerToBase, reach = headJumpReach(local.form.shape.radius);
      const late = Math.max(0, this.latestPing - BALANCE.headJump.maxPingTicks * FIXED_DT_MS);
      const share = late / (this.latestPing + HEAD_JUMP_DRAW_TICKS * FIXED_DT_MS), now = this.cuePose;
      for (const r of this.remotes.values()) {
        if (r.role !== "hunter" || !r.isPresent) continue;
        const p = r.renderPos;
        if (r.latestPose(this.latestPing + SIM_TICKS_PER_INPUT_SEND * FIXED_DT_MS, now) === null) continue;
        const dx = now.x - p.x, dz = now.z - p.z;
        on = (base > headJumpCrown(p.y) && Math.hypot(x - p.x - dx * share, z - p.z - dz * share) <= reach)
          || (base > headJumpCrown(now.y) && Math.hypot(x - now.x, z - now.z) <= reach);
        if (on) break;
      }
    }
    this.hud.setHeadJumpCue(on);
  }
  private readonly cuePose = { x: 0, y: 0, z: 0, heading: 0, tiltX: 0, tiltZ: 0 };

  private updateCrosshair(): void {
    const local = this.local!;
    const phase = this.room?.phase;
    const canTransform = !local.form.params.vehicle && (this.role === "survivor" ? (phase === "active" || phase === "preparation") && this.status === "active" : this.role === "none" && phase !== "ended");
    let state: CrosshairState = "none";
    let prop = NO_PROP;
    if (canTransform) {
      const cam = this.renderer.camera.position;
      const eye = eyePoint(local.form, this.viewAnchor());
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
        // Pose-aware like the server's swing: a copy lying on its side is longer and lower.
        const c = bodyBounds(f, { pose: poseFromLean(f, r.renderTiltX, r.renderTiltZ), tiltX: r.renderTiltX, tiltZ: r.renderTiltZ, heading: r.renderHeading });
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
   * The HUD, every frame: the clock and what is under it, where to go, what is being
   * held, own state, the hunter's blindfold, results and the prompt. Each HUD setter
   * skips DOM work when nothing changed.
   */
  private updateHud(now: number): void {
    const room = this.room;
    const me = this.me;
    if (!room || !me) return;
    const role = me.role;
    const status = this.status;
    const tickNow = this.serverTickNow(now);
    const secondsTo = (tick: number) => Math.max(0, Math.ceil((tick - tickNow) / 60));
    const inRound = room.phase === "preparation" || room.phase === "active";
    this.updateSpectateBar(room);
    this.updateMinimap(room, role, inRound);

    if (inRound) {
      const left = secondsTo(room.phaseEndsTick);
      // Testing branch: untimed round (phaseEndsTick is the release tick, already past): show time elapsed.
      const untimed = room.phase === "active" && room.phaseEndsTick <= tickNow;
      const clock = untimed ? fmtTime(Math.floor((tickNow - room.phaseEndsTick) / 60)) : fmtTime(left);
      // The hunter sees who is still in play (up or down alike: a decoy going down must not show up as a change).
      let survivors: { left: number; total: number } | undefined;
      if (role === "hunter") {
        const count = { left: 0, total: 0 };
        room.players.forEach((p) => {
          if (p.role !== "survivor") return;
          count.total++;
          if (p.publicStatus === "in_play") count.left++;
        });
        survivors = count;
      }
      this.hud.setRoundInfo(clock, room.phase === "active" && !untimed && left <= 60, this.statusWord(room, me.role, me.alive), { done: room.objectivesDone, required: BALANCE.objectives.required }, survivors);
    } else {
      this.hud.setRoundInfo(null, false, "");
    }

    this.updateSkillCheckHud(me.action);
    this.updateAbilityHud(tickNow);
    this.updateStun(now);
    this.hud.setBlind(role === "hunter" && room.phase === "preparation" ? secondsTo(room.phaseEndsTick) : null);
    this.updateGuides(room, role);

    // Channel progress (objective work shows the station's total progress). The skill check takes its place.
    const local = this.local!;
    const milking = this.inPlay && local.milking > 0;
    const checking = this.skillCheck !== null || (this.skillResult !== null && performance.now() - this.skillResult.at < SKILL_RESULT_MS);
    if (milking) this.hud.setAction(this.localDrinking ? "Drinking the milk" : "Milking the cow", me.milkProgress ?? 0);
    else this.hud.setAction(me.action && !checking ? ACTION_TEXT[me.action] ?? me.action : null, me.actionProgress, me.action === "escape" ? "" : this.k("interact"));

    // Down: the bar fills with red as the wait to get back up runs out.
    const downFor = (me.recoverTick ?? 0) - (me.downedTick ?? 0);
    const downBar = status === "downed" && (me.recoverTick ?? 0) > 0 && downFor > 0
      ? { frac: (tickNow - me.downedTick!) / downFor, secs: secondsTo(me.recoverTick!) } : null;
    const inMatch = role === "survivor" && me.alive && room.phase !== "lobby";
    this.hud.setHealth(inMatch && status !== "captured" ? me.health : null, BALANCE.survivor.maxHealth, downBar);
    const disguise = local.form.type;
    // Sprint stamina (predicted with movement): only for forms that use it (survivors in human form).
    this.hud.setStamina(local.form.params.stamina && me.alive && (status === "active" || status === "none") ? local.state.stamina / STAMINA.full : null, local.state.winded);
    this.hud.setMilkHealth(inMatch ? me.milkHealth ?? 0 : 0, BALANCE.milk.health);
    this.hud.setPropHealth(disguise && inMatch && status === "active" && me.propHealth > 0 ? me.propHealth : null, disguise ? BALANCE.propHealth[disguise.size] : 1);
    const vehicle = local.form.params.vehicle !== undefined;
    this.hud.setFuel(vehicle && this.inPlay ? Math.ceil((me.tractorFuel ?? 0) / 60) : null, (local.form.key === "truck" ? BALANCE.truck : BALANCE.tractor).fuelTicks / 60);
    const swingReady = Math.min(1, (now - this.lastSwingAt) / SWING_COOLDOWN_MS);
    this.hud.setCooldown(role === "hunter" && room.phase === "active" ? swingReady : null);

    // Results.
    if (room.phase === "ended" && room.winner) {
      const players: Array<{ name: string; outcome: string }> = [];
      room.players.forEach((p) => {
        if (p.role === "hunter") players.push({ name: p.name, outcome: "Hunter" });
        else if (p.role === "survivor") players.unshift({ name: p.name, outcome: p.publicStatus === "escaped" ? "Escaped" : p.publicStatus === "in_play" ? "Survived" : "Captured" });
      });
      this.hud.setResults({
        title: room.winner === "survivors" ? "Survivors win" : room.winner === "hunter" ? "Hunter wins" : "Nobody wins",
        reason: RESULT_REASON[room.result] ?? "",
        players,
        foot: `Next round in ${secondsTo(room.phaseEndsTick)}`,
      });
      // Won or lost with our team, as the title says (a captured survivor wins if a teammate got out). Spectators and a round without a winner keep the normal music.
      const side = role === "survivor" ? "survivors" : role === "hunter" ? "hunter" : null;
      this.effects.setResult(side === null || room.winner === "none" ? null : side === room.winner ? "win" : "lose");
    } else {
      this.hud.setResults(null);
      this.effects.setResult(null);
    }

    // Player lists and the microphone: 10 times a second is plenty (speaking meters update at
    // that rate), and saves rebuilding lists every frame.
    if (now - this.lastSocialHud >= 100 || room.phase !== this.lastSocialPhase) {
      this.lastSocialHud = now;
      this.lastSocialPhase = room.phase;
      this.updateSocialHud(room, secondsTo);
    }

    const free = this.inPlay && status !== "downed" && status !== "carried" && !local.riding && !local.milking && !vehicle && me.action === "" && !checking;
    const verb = free ? this.interactPrompt() : "";
    this.hud.setPrompt(verb && `${this.k("interact")}${verb}`);
  }

  /** The one word under the clock: our own state, else what the round is at. */
  private statusWord(room: NetRoomState, role: string, alive: boolean): string {
    const st = this.status;
    if (role === "spectator") return "Next round";
    if (st === "escaped") return "Escaped";
    if (!alive || st === "eliminated") return "Out";
    if (st === "downed") return "Down";
    if (st === "carried") return "Carried";
    if (st === "captured") return "Captured";
    if (room.phase === "preparation") return role === "survivor" ? "Hide" : "";
    for (let i = 0; i < FARM_MAP.round.escapes.length; i++) if (room.gates.at(i)?.done) return "Gate open";
    return "";
  }

  /**
   * The marks in the world. Survivors: the next machine, switch or gate, and the nearest
   * prison with someone in it. Hunter: a machine that just banged (a failed skill check),
   * and where to lock up the survivor they carry.
   */
  private updateGuides(room: NetRoomState, role: string): void {
    let goal: GuideMark | null = null, prison: GuideMark | null = null;
    if (room.phase === "active" && this.inPlay) {
      if (role === "hunter") {
        const bang = this.bangMark && performance.now() < this.bangMark.until ? this.bangMark : null;
        const o = bang ? FARM_MAP.round.objectives[bang.objective]! : null;
        if (o) goal = this.guideMark(o.point, o.name);
        if (this.me!.carrying) prison = this.prisonMark((count, slots) => count < slots);
      } else if (role === "survivor" && this.status === "active" && !this.local!.milking) {
        const g = this.guideTarget();
        if (g) goal = this.guideMark(g.at, g.label);
        prison = this.prisonMark((count) => count > 0);
      }
    }
    this.hud.setGuide("objective", goal);
    this.hud.setGuide("prison", prison);
  }

  /** The nearest prison that qualifies. */
  private prisonMark(ok: (count: number, slots: number) => boolean): GuideMark | null {
    let best: GuideMark | null = null;
    FARM_MAP.round.prisons.forEach((p, i) => {
      if (!ok(this.room!.prisons.at(i)?.count ?? 0, p.slots.length)) return;
      const m = this.guideMark(p.lock.point, p.name);
      if (!best || m.distance < best.distance) best = m;
    });
    return best;
  }

  /** A place on screen (just above it), or on the edge in its direction when it is out of view. */
  private guideMark(at: readonly [number, number, number], label: string): GuideMark {
    const cam = this.renderer.camera;
    cam.updateMatrixWorld();
    const v = this.guidePoint.set(at[0], at[1] + 0.55, at[2]).project(cam);
    // Behind the camera the projection comes out mirrored.
    const behind = v.z > 1;
    let x = behind ? -v.x : v.x, y = behind ? -v.y : v.y;
    const over = Math.max(Math.abs(x) / 0.94, Math.abs(y) / 0.86);
    if (behind || over > 1) {
      x /= over || 1;
      y /= over || 1;
      // On the edge it stays out of the corners where the HUD is (clock, microphone, map, abilities) and above the bars.
      if (Math.abs(x) > 0.6 && y > 0.6) y = 0.6;
      else if (Math.abs(x) > 0.6 && y < -0.2) { x = Math.sign(x) * 0.94; y = -0.2; } else if (y < -0.74) y = -0.74;
    }
    return { x: ((x + 1) / 2) * window.innerWidth, y: ((1 - y) / 2) * window.innerHeight, distance: Math.hypot(at[0] - this.renderPos.x, at[2] - this.renderPos.z), label };
  }
  private readonly guidePoint = new THREE.Vector3();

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

  /** Bottom right: only the keys that do something right now, with their cooldowns. */
  private updateAbilityHud(tickNow: number): void {
    const room = this.room!, me = this.me!, local = this.local!;
    const role = this.role;
    const slot = (id: string, icon: string, key: "interact" | "revert" | "ability1" | "ability2", label: string, ticksLeft = 0, total = 1, left?: number): AbilitySlot =>
      ({ id, icon, key: this.k(key), label, cooldown: ticksLeft > 0 ? 1 - ticksLeft / total : null, left });
    const slots: AbilitySlot[] = [];
    if (this.inPlay && (local.form.params.vehicle || local.milking > 0)) slots.push(slot("leave", "person", "interact", "Get off"));
    else if (role === "hunter" && room.phase === "active" && this.inPlay) {
      // At a prison lock the same key locks them up instead (the prompt says so).
      if (me.carrying && !this.interactPrompt()) slots.push(slot("drop", "drop", "interact", "Put down"));
      slots.push(slot("scan", "scan", "ability1", "Scan", me.abilityReadyTick - tickNow, AB.scan.cooldownTicks), slot("slam", "slam", "ability2", "Slam", local.state.skillCd, AB.slam.cooldownTicks));
    } else if (this.inPlay && local.form.type) {
      slots.push(slot("revert", "person", "revert", "Drop disguise"));
      if (role === "survivor" && this.status === "active" && (room.phase === "active" || room.phase === "preparation")) {
        slots.push(slot("decoy", "decoy", "ability1", "Decoy", me.decoysLeft > 0 ? me.abilityReadyTick - tickNow : 0, AB.decoy.cooldownTicks, me.decoysLeft), slot("burst", "burst", "ability2", "Burst", local.state.skillCd, AB.burst.cooldownTicks));
      }
    }
    this.hud.setAbilities(slots.length > 0 ? slots : null);
  }

  /** The skill-check arc: shown while our check runs (and we are still repairing). */
  private updateSkillCheckHud(action: string): void {
    const c = this.skillCheck;
    if (c && action !== "objective") this.skillCheck = null;
    if (!this.skillCheck) {
      const r = this.skillResult;
      this.hud.setSkillCheck(null, r && performance.now() - r.at < SKILL_RESULT_MS ? (r.ok ? "ok" : "miss") : null);
      return;
    }
    const pos = this.needleNow(this.skillCheck);
    if (pos > 1.25) {
      this.skillCheck = null; // the server resolves it as a miss; its event clears the result
      return;
    }
    this.hud.setSkillCheck({ pos: Math.max(0, Math.min(1, pos)), start: this.skillCheck.windowStart, size: this.skillCheck.windowSize, waiting: pos < 0 }, null);
  }

  /**
   * Where survivor guidance points: the nearest open escape gate; else, once the
   * gates have power, the nearest gate switch; else the nearest unfinished machine.
   */
  private guideTarget(): { at: readonly [number, number, number]; label: string } | null {
    const room = this.room!;
    const sites = FARM_MAP.round;
    let best: { at: readonly [number, number, number]; label: string } | null = null;
    let bestD = Infinity;
    const offer = (at: readonly [number, number, number], label: string) => {
      const d = Math.hypot(at[0] - this.renderPos.x, at[2] - this.renderPos.z);
      if (d < bestD) { bestD = d; best = { at, label }; }
    };
    if (room.escapeOpen) {
      sites.escapes.forEach((e, i) => { if (room.gates.at(i)?.done) offer([(e.zone.minX + e.zone.maxX) / 2, 1, (e.zone.minZ + e.zone.maxZ) / 2], `Escape through the ${e.name}`); });
    } else if (room.gatesPowered) {
      sites.escapes.forEach((e) => offer(e.lever.point, `Open the ${e.name}`));
    } else {
      sites.objectives.forEach((o, i) => { if (!room.objectives.at(i)?.done) offer(o.point, o.task); });
    }
    return best;
  }

  private nameOf(id: string): string {
    return this.room?.players.get(id)?.name ?? "";
  }

  private readonly onMouseDown = (e: MouseEvent): void => {
    // The click that locks the mouse doesn't act; only clicks while locked do.
    if (e.button !== 0 || !this.look.locked) return;
    this.primaryAction();
  };

  /** Left click: hunter swings, survivor (or warm-up player) transforms, spectator switches target. */
  private primaryAction(): void {
    if (!this.inPlay) {
      const alive = this.spectatePool();
      const i = alive.findIndex((r) => r.sessionId === this.spectating);
      this.spectating = alive[(i + 1) % Math.max(1, alive.length)]?.sessionId ?? "";
      return;
    }
    if (this.role === "hunter") {
      if (this.room?.phase !== "active") return;
      // No swinging during the slam's recovery (the server refuses it too).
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

  /**
   * Hunter proximity: the server's coarse level, smoothed (builds up quickly,
   * eases off slowly), drives the vignette and the music / heartbeat. Only for
   * a survivor in a round; anything else fades it out.
   */
  private updateDread(dt: number): void {
    const phase = this.room?.phase;
    const survivor = this.role === "survivor" && (phase === "preparation" || phase === "active");
    const target = survivor ? this.dreadTarget : 0;
    this.dreadValue = smoothDread(this.dreadValue, target, dt);
    this.hud.setDread(vignetteOpacity(this.dreadValue));
    this.effects.setDread(this.dreadValue);
    this.effects.setWaiting(this.waiting);
    // Each heartbeat makes the black edge throb (stronger the closer the hunter is).
    this.hud.setDreadPulse(this.dreadValue > 0.01 ? Math.min(1, this.dreadValue * 1.2) * this.effects.beatPulse() : 0);
    const downed = survivor && (this.status === "downed" || this.status === "carried");
    this.hud.setDowned(downed);
    this.effects.setDowned(downed);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === "Escape" && this.bigMapOpen) {
      e.preventDefault();
      if (!e.repeat) this.closeBigMap();
      return;
    }
    // Esc while the mouse is captured normally goes to the browser, which frees it; in full screen it comes here.
    if (e.code === "Escape" && this.look.locked) {
      e.preventDefault();
      if (!e.repeat) this.look.releaseLock();
      return;
    }
    // In play without the mouse: any key takes it back (not the map's, which wants it free), Esc opens the menu.
    if (this.focusAway && !this.look.locked && !this.bigMapOpen && !e.repeat && e.code !== "Escape" && bindings.actionForCode(e.code) !== "map") void this.captureMouse();
    if (e.code === "Escape" && !e.repeat && this.focusAway && !this.look.locked) {
      this.focusAway = false;
      this.refreshPause();
      return;
    }
    // Playing on a controller without pointer lock: Esc opens / closes the menu.
    if (e.code === "Escape" && !e.repeat && !this.lineupShown && this.padPlay && !this.look.locked) {
      this.padMenuOpen = !this.padMenuOpen;
      this.refreshPause();
      return;
    }
    // Esc in the menu goes back to play (not the very press that opened it, should the browser pass it on).
    if (e.code === "Escape" && !e.repeat && !this.lineupShown && this.hud.menuOpen && performance.now() - this.lockLostAt > 250) {
      e.preventDefault();
      this.resume();
      return;
    }
    const action: KeyAction | null = bindings.actionForCode(e.code);
    if (this.lineupShown && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      // Lineup keys: 1 / 2 (or ↑ / ↓) pick a role, the Ready key (Enter) goes to the farm, Esc toggles the menu.
      if (e.code === "Escape") { this.lineupMenuOpen = !this.lineupMenuOpen; this.refreshPause(); return; }
      if (action === "ready") { e.preventDefault(); if (!this.lineupMenuOpen) this.enterFarm(); return; }
      if (!this.lineupMenuOpen && ["Digit1", "Numpad1", "ArrowUp"].includes(e.code)) { this.pickRole("survivor"); return; }
      if (!this.lineupMenuOpen && ["Digit2", "Numpad2", "ArrowDown"].includes(e.code)) { this.pickRole("hunter"); return; }
    }
    if (action === "colliders" && !e.repeat) {
      e.preventDefault();
      this.collisionDebug.enabled = !this.collisionDebug.enabled;
      this.idLabels.enabled = this.collisionDebug.enabled;
      localStorage.setItem(COLLIDERS_KEY, this.collisionDebug.enabled ? "1" : "0");
      this.hud.flashNotice(`Collision outlines ${this.collisionDebug.enabled ? "on" : "off"}`);
    } else if (action === "netstats") {
      e.preventDefault();
      this.hud.toggleDebug();
      this.lastDebugUpdate = 0; // refresh on the next frame
    } else if (action === "ready" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleReady();
    } else if (action === "map" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleBigMap();
    } else if (action === "sound" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleMute();
    } else if (action === "mic" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleMic();
    } else if (action === "global" && !e.repeat && !(e.target instanceof HTMLInputElement)) {
      this.toggleGlobalVoice();
    } else if (action === null && /^Digit[1-9]$/.test(e.code) && !e.repeat && !(e.target instanceof HTMLInputElement) && this.survivorSpectating) {
      // Spectate bar: 1–9 watch that teammate.
      const r = this.spectateCandidates()[Number(e.code.slice(5)) - 1];
      if (r) this.spectate(r.sessionId);
    }
  };

  /** Who is talking right now (voice peers we hear, and ourselves). */
  private speakingIds(): Set<string> {
    const speaking = new Set<string>();
    if (this.voice) {
      for (const v of this.voice.peerInfo()) if (v.speaking) speaking.add(v.id);
      if (this.voice.speaking) speaking.add(this.selfId);
    }
    return speaking;
  }

  /** The menu's player list, your microphone, and between rounds who is ready. */
  private updateSocialHud(room: NetRoomState, secondsTo: (tick: number) => number): void {
    const speaking = this.speakingIds();
    const lobby = room.phase === "lobby" || room.phase === "countdown";
    const all: Array<[string, NetPlayer]> = [];
    room.players.forEach((p, id) => all.push([id, p]));
    all.sort(([, a], [, b]) => a.colorIndex - b.colorIndex);
    this.hud.setPlayers(all.map(([id, p]) => ({
      id, name: p.name, hunter: lobby ? p.pick === "hunter" : p.role === "hunter", connected: p.connected,
      mic: p.mic ?? "off", speaking: speaking.has(id), mutedByMe: this.voice?.isPeerMuted(id) ?? false,
    })), this.selfId);
    const mic = this.voice?.mic;
    this.hud.setMic(!mic ? null : mic !== "live" ? "muted" : voiceModeLabel(room.phase, room.voiceGlobal) === "team" ? "live" : "global");
    if (!lobby) {
      this.hud.setLobbyPanel(null);
      this.hud.setRoomSwitches(null);
      return;
    }
    const players = all.map(([id, p]) => ({ id, name: p.name, ready: p.ready, connected: p.connected, pick: p.pick ?? "" }));
    this.hud.setLobbyPanel({ code: this.net.roomCode, me: this.selfId, players, countdown: room.phase === "countdown" ? secondsTo(room.phaseEndsTick) : null, status: this.lobbyStatus(players), inLineup: this.lineupShown });
    this.hud.setRoomSwitches({ short: room.shortTimers, limit: room.timeLimit, teamMap: room.teamMap });
  }

  /** What stops the match from starting that the ready marks don't show. */
  private lobbyStatus(players: LobbyRow[]): string {
    const min = BALANCE.match.minPlayers;
    if (players.length < min) return `${players.length} of ${min} players`;
    return players.every((p) => p.pick) && !players.some((p) => p.pick === "hunter") ? "No hunter" : "";
  }

  /**
   * Controller, every frame (the app polled it already): menus, dialogs and
   * How to Play go through menu navigation; then the lineup (D-pad role, A to
   * the farm), and in play the look stick and the one-shot actions (swing /
   * copy, ready, mic, Global Voice, spectate; buttons from the bindings).
   * Held gameplay buttons go through `tick` like the keyboard's.
   */
  private handlePad(dt: number): void {
    const pad = this.pad;
    if (!pad.connected) return;
    if (this.nav.handlePad(pad)) return; // a menu, a dialog or How to Play is open
    if (this.lineupShown) {
      if (pad.pressed(PAD.Start)) { this.lineupMenuOpen = true; this.refreshPause(); return; }
      if (pad.pressed(PAD.Y)) { this.hud.editName(); return; }
      const d = pad.nav();
      if (d === "left" || d === "up") this.pickRole("survivor");
      else if (d === "right" || d === "down") this.pickRole("hunter");
      if (pad.pressed(PAD.A) && this.me?.pick) {
        this.padPlay = true; // on the farm, carry on with the controller (no pointer lock needed)
        this.padMenuOpen = false;
        pad.spendHeld();
        this.enterFarm(false);
      } else if (pad.pressed(PAD.A)) this.enterFarm(); // shows "pick a role first"
      return;
    }
    // Farm warm-up and the match.
    if (this.bigMapOpen && pad.pressed(PAD.B)) { pad.spendHeld(); this.closeBigMap(); return; }
    if (pad.pressed(PAD.Start)) { this.closeBigMap(false); this.padOpenMenu(); return; }
    if (this.lastPauseShown) return;
    pad.applyLook(this.look, dt);
    // In a vehicle this button is the gas pedal.
    if (pad.pressed(bindings.padOf("primary")) && !this.local?.form.params.vehicle) this.primaryAction();
    if (pad.pressed(bindings.padOf("ready"))) this.toggleReady();
    if (pad.pressed(bindings.padOf("mic"))) this.toggleMic();
    if (pad.pressed(bindings.padOf("global"))) this.toggleGlobalVoice();
    if (pad.pressed(bindings.padOf("map"))) this.toggleBigMap();
    if (!this.inPlay) {
      const step = pad.pressed(PAD.Right) || pad.pressed(PAD.RB) ? 1 : pad.pressed(PAD.Left) || pad.pressed(PAD.LB) ? -1 : 0;
      if (step !== 0) {
        const pool = this.spectatePool();
        const i = pool.findIndex((r) => r.sessionId === this.spectating);
        const next = pool[(i + step + pool.length) % Math.max(1, pool.length)];
        if (next) this.spectating = next.sessionId;
      }
    }
  }

  /** Close the menu and carry on with the controller (Start / B / Play). */
  private padResume(): void {
    this.pad.spendHeld(); // B or A closed the menu: not also "drop disguise" or a jump
    if (this.lineupShown) this.lineupMenuOpen = false;
    else { this.padPlay = true; this.padMenuOpen = false; }
    this.refreshPause();
  }

  /** Start in play: the menu (freeing the mouse if it was captured). */
  private padOpenMenu(): void {
    this.padPlay = true;
    this.padMenuOpen = true;
    this.focusAway = false;
    this.look.releaseLock();
    this.refreshPause();
  }

  /** Tests: controller state. */
  debugPad() {
    return { connected: this.pad.connected, padPlay: this.padPlay, menu: this.lastPauseShown === true, usingPad: this.usingPad, yaw: this.look.yaw, pitch: this.look.pitch, layout: this.pad.layout, drive: this.pad.drive(), held: this.pad.heldNames() };
  }

  /** Everyone in the room, in a stable order (by colour slot), for the lineup. */
  private lineupRows(room: NetRoomState): LineupRow[] {
    const rows: LineupRow[] = [];
    const speaking = this.speakingIds();
    room.players.forEach((p, id) => rows.push({ id, name: p.name, color: p.colorIndex, pick: p.pick ?? "", connected: p.connected, ready: p.ready, lineup: p.lineup ?? false, mic: p.mic ?? "off", speaking: speaking.has(id) }));
    return rows.sort((a, b) => a.color - b.color);
  }

  /** Tests: the lineup as shown. */
  debugLineup() {
    return { shown: this.lineupShown, slots: this.lineupShown ? this.lineupView.debugSlots() : [] };
  }

  private toggleReady(): void {
    const phase = this.room?.phase;
    if (phase !== "lobby" && phase !== "countdown") return;
    if (!this.me?.ready && !this.me?.pick) { this.hud.flashNotice(NOTICE_TEXT.pick_role); return; }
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
      clockSnaps: this.clock.snaps,
      local: local ? { ...local.state, pending: local.pendingCount, corrections: local.corrections, lastCorrection: local.lastCorrection, maxCorrection: local.maxCorrection, prop: local.form.prop } : null,
      me: this.me ? { role: this.me.role, health: this.me.health, alive: this.me.alive, ready: this.me.ready, status: this.me.status, action: this.me.action, actionProgress: this.me.actionProgress, captures: this.me.captures, abilityReadyTick: this.me.abilityReadyTick, decoysLeft: this.me.decoysLeft, scanTick: this.me.scanTick, propHealth: this.me.propHealth } : null,
      skill: this.local ? { cd: this.local.state.skillCd, ticks: this.local.state.skillTicks } : null,
      entities: Object.fromEntries([...this.entityTracks].map(([id, r]) => [id, { x: r.renderPos.x, y: r.renderPos.y, z: r.renderPos.z, prop: r.renderProp }])),
      doors: FARM_MAP.interactives.doors.map((_, i) => ({ open: this.room?.doors.at(i)?.open ?? true, openness: this.env.doors.openness(i) })),
      lightClicks: { ...this.effects.lightClicks },
      lights: FARM_MAP.interactives.lightGroups.map((_, i) => ({ on: this.room?.lights.at(i)?.on ?? true, level: this.env.lights.level(i) })),
      devices: FARM_MAP.interactives.devices.map((_, i) => this.room?.devices.at(i)?.firedTick ?? 0),
      prisons: this.room ? Array.from({ length: this.room.prisons.length }, (_, i) => this.room!.prisons.at(i)?.count ?? 0) : [],
      skillCheck: this.skillCheck ? { ...this.skillCheck, needle: this.needleNow(this.skillCheck) } : null,
      skillResult: this.skillResult?.ok ?? null,
      bangMark: this.bangMark && performance.now() < this.bangMark.until ? this.bangMark.objective : -1,
      scan: this.lastScan,
      fx: { scan: this.abilityFx.scanVisible, wave: this.abilityFx.waveVisible },
      volume: { volume: this.effects.volume, muted: this.effects.muted, ambient: this.effects.ambientVolume, effects: this.effects.effectsVolume },
      voices: this.effects.voiceCount,
      soundsLoaded: this.effects.soundsLoaded,
      thunders: this.thunders.slice(-5),
      voice: this.voice ? {
        mic: this.voice.mic, muted: this.voice.muted, mode: this.room ? voiceModeLabel(this.room.phase, this.room.voiceGlobal) : "lobby",
        global: this.room?.voiceGlobal ?? false, allowed: this.voice.allowedPeers, peers: this.voice.peerInfo(), speaking: this.voice.speaking,
      } : null,
      dread: { target: this.dreadTarget, value: this.dreadValue, vignette: Number(getComputedStyle(document.getElementById("dread")!).opacity), downedVignette: document.getElementById("vignette")!.classList.contains("downed"), audio: this.effects.dreadState() },
      resultMusic: this.effects.resultState(),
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
      fps: this.fps,
      spectating: this.inPlay ? "" : this.spectateTarget()?.sessionId ?? "",
      propFx: { sounds: { ...this.effects.propSounds }, flocks: this.effects.flocks, wet: this.effects.wetPatches, parts: this.propView.partState() },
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

  /** Test hooks: role cards, mic key, Global Voice key, transport stats per voice peer. */
  debugPickRole(role: "survivor" | "hunter"): void {
    this.pickRole(role);
  }

  debugToggleMic(): void {
    this.toggleMic();
  }

  debugToggleGlobalVoice(): void {
    this.toggleGlobalVoice();
  }

  async debugVoiceStats() {
    return (await this.voice?.stats()) ?? [];
  }

  /** Test hook: set view direction without a mouse. */
  debugSetLook(yaw: number, pitch = 0): void {
    this.look.yaw = yaw;
    this.look.pitch = pitch;
  }

  /**
   * Bodies that push ours (BALANCE.bodyPush), for the next predicted ticks: the
   * same rules as the server's separateBodies, for the remote players and the
   * copies / decoys we can see.
   */
  private updatePushObstacles(local: LocalPlayer): void {
    const st = this.status;
    local.blockable = !!this.me?.alive && !this.me.lineup
      && st !== "downed" && st !== "carried" && st !== "captured" && st !== "escaped" && st !== "eliminated";
    local.pushable = local.blockable && local.form.params.vehicle === undefined;
    let n = 0;
    if (local.pushable) {
      const players = this.room?.players;
      // Their newest known position, moved on by about one round trip (our body runs ahead of the server):
      // the pose drawn ~100 ms in the past would put someone being shoved away from us too close.
      const ahead = this.latestPing;
      const p = this.pushPose;
      const add = (r: RemotePlayer) => {
        const prop = r.latestPose(ahead, p);
        if (prop === null) return;
        const o = local.obstacles[n] ?? (local.obstacles[n] = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 });
        const form = formFor(FARM_MAP.props, prop, r.role, false, false);
        p.pose = poseFromLean(form, p.tiltX, p.tiltZ);
        pushBodyAt(form, p.x, p.y, p.z, o, p);
        n++;
      };
      for (const [id, r] of this.remotes) {
        if (!r.inPlay || !r.isConnected || r.driving || r.downed || r.status === "captured" || r.status === "escaped" || r.status === "eliminated") continue;
        if (players?.get(id)?.lineup) continue;
        add(r);
      }
      for (const t of this.entityTracks.values()) if (t.inPlay) add(t);
    }
    local.obstacleCount = n;
    // The dog and the horses are solid, at their newest known position.
    n = 0;
    if (local.blockable) {
      const slot = () => local.animals[n] ?? (local.animals[n] = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 });
      const dog = this.env.dog.track.latest;
      if (dog) { dogBody(dog, slot()); n++; }
      for (const h of this.env.horses) {
        const at = h.track.latest;
        if (at) { horseBody(at, slot()); n++; }
      }
    }
    local.animalCount = n;
  }

  private readonly pushPose = { x: 0, y: 0, z: 0, heading: 0, tiltX: 0, tiltZ: 0, pose: 0 };

  /** Red outlines: the local physics world, plus remote players, prop copies and the animals (not in that world). */
  private updateCollisionDebug(): void {
    this.idLabels.update(this.renderer.camera);
    if (!this.collisionDebug.enabled || !this.local) return;
    const bodies = this.debugBodies;
    bodies.length = 0;
    for (const r of [...this.remotes.values(), ...this.entityTracks.values()]) {
      if (!r.inPlay) continue;
      const form = formFor(FARM_MAP.props, r.renderProp, r.role, r.driving, this.room?.shortTimers ?? false, r.truck);
      bodies.push({ form, x: r.renderPos.x, y: r.renderPos.y, z: r.renderPos.z, heading: r.renderHeading, tiltX: r.renderTiltX, tiltZ: r.renderTiltZ, pose: poseFromLean(form, r.renderTiltX, r.renderTiltZ) });
    }
    const animals = this.debugAnimals;
    animals.length = 0;
    const none = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };
    const at = (o: THREE.Object3D) => ({ x: o.position.x, y: o.position.y, z: o.position.z, heading: o.rotation.y });
    if (this.env.dog.root.visible) animals.push(dogBody(at(this.env.dog.root), { ...none }));
    for (const h of this.env.horses) if (h.root.visible) animals.push(horseBody(at(h.root), { ...none }));
    this.collisionDebug.update(this.local.phys, bodies, animals, this.local.form.cameraDistance === 0 ? this.local.collider : null);
  }

  dispose(): void {
    this.disposed = true;
    this.bigMap?.update(this.mmView, false);
    this.collisionDebug.dispose();
    this.idLabels.dispose();
    this.crawlHands.dispose();
    this.rider.clear();
    this.milker.clear();
    window.clearInterval(this.pingTimer);
    this.renderer.canvas.removeEventListener("click", this.resume);
    window.removeEventListener("blur", this.onFocusLost);
    document.removeEventListener("visibilitychange", this.onFocusLost);
    window.removeEventListener("keydown", this.onKeyDown);
    for (const t of ["keydown", "keyup", "blur"]) window.removeEventListener(t, this.onEscKey, true);
    document.removeEventListener("mousedown", this.onMouseDown);
    this.hud.onPauseNav(null);
    this.propView.reset();
    this.viewModel.removeFromParent();
    this.dazed.dispose();
    this.abilityFx.group.removeFromParent();
    for (const t of this.entityTracks.values()) t.dispose();
    this.entityTracks.clear();
    this.env.doors.onSwing = null;
    this.env.lights.onSwitch = null;
    this.hud.onSpectatePick = null;
    this.lineupView.dispose();
    this.hud.setLineupMode(false);
    this.hud.setFade(false);
    this.env.devices.hooks = null;
    // Lobby backdrop: doors open, lights on.
    this.env.doors.update([], 10);
    this.env.lights.update([], 0, 10);
    this.effects.dispose();
    this.voice?.dispose();
    this.look.releaseLock();
    this.look.dispose();
    this.keyboard.dispose();
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.local?.dispose();
    this.local = null;
  }
}

/** Where the room last had each vehicle parked. */
function tractorPose(state: NetRoomState): TractorPose {
  return { x: state.tractorX ?? TRACTOR.home.x, y: state.tractorY ?? TRACTOR.home.y, z: state.tractorZ ?? TRACTOR.home.z, heading: state.tractorHeading ?? TRACTOR.home.heading };
}
function truckPose(state: NetRoomState): TractorPose {
  return { x: state.truckX ?? TRUCK.home.x, y: state.truckY ?? TRUCK.home.y, z: state.truckZ ?? TRUCK.home.z, heading: state.truckHeading ?? TRUCK.home.heading };
}
/** The same for their colliders, or null while someone drives (no box: the driver's body is the vehicle). */
function parkedTractor(state: NetRoomState): TractorPose | null {
  return state.tractorDriver ? null : tractorPose(state);
}
function parkedTruck(state: NetRoomState): TractorPose | null {
  return state.truckDriver ? null : truckPose(state);
}
