import * as THREE from "three";
import { NO_PROP, PLAYER_CENTER_HEIGHT, PLAYER_COLORS, PLAYER_SHAPE, type Role } from "@niddynight/shared";
import type { SeenPlayer } from "../networking/views.js";
import type { MilkPose } from "./milkPose.js";
import type { HorseView } from "../world/HorseView.js";
import { climb, seatRider, holdOn, sideOf } from "./riding.js";
import { CharacterRig } from "./CharacterRig.js";

interface Snapshot {
  t: number; // server time (ms)
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  sprinting: boolean;
  /** Form at this snapshot: prop id or NO_PROP. */
  prop: number;
  heading: number;
  tiltX: number;
  tiltZ: number;
  /** Movement skill in progress (slam recovery or burst), ticks left. */
  riding: number; skillTicks: number;
}

const TICK_MS = 1000 / 60;

/** Keep ~1 s of history; far more than the 100 ms interpolation delay needs. */
const MAX_SNAPSHOTS = 30;
/** If we run out of fresh snapshots, extrapolate at most this far before freezing. */
const MAX_EXTRAPOLATION_MS = 100;

const capsuleGeometry = new THREE.CapsuleGeometry(PLAYER_SHAPE.radius, PLAYER_SHAPE.halfHeight * 2, 4, 12);
const visorGeometry = new THREE.BoxGeometry(0.42, 0.14, 0.12);
const visorMaterial = new THREE.MeshBasicMaterial({ color: 0x111111 });
// The hunter: a darker, broader figure with glowing eyes and a club.
const hunterMaterial = new THREE.MeshLambertMaterial({ color: 0x3a1a18, flatShading: true });
const hunterEyeMaterial = new THREE.MeshBasicMaterial({ color: 0xff3b1f });
const clubGeometry = new THREE.BoxGeometry(0.09, 0.85, 0.09).translate(0, 0.42, 0);
const clubHeadGeometry = new THREE.BoxGeometry(0.16, 0.22, 0.16).translate(0, 0.82, 0);
const clubMaterial = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
/** Swing animation length (s). */
export const SWING_SECONDS = 0.32;

/**
 * Another player's visual representation. Never simulated locally: it renders
 * the server's history INTERPOLATION_DELAY_MS in the past, interpolating
 * between the two snapshots that bracket that moment.
 *
 * The form is part of that history, so a transformation appears for everyone
 * at the same point on the timeline as the movement around it. While the
 * player is a prop, this object renders NOTHING (no capsule, visor or name
 * label): it only reports the interpolated pose, and GameSession moves the
 * prop's own instance there.
 */
export class RemotePlayer {
  readonly root = new THREE.Group();
  /** Interpolated state at the current render time. */
  readonly renderPos = { x: 0, y: 0, z: 0 };
  renderHeading = 0;
  /** Interpolated look yaw (the body's facing; the minimap's teammate arrows). */
  renderYaw = 0;
  renderProp = NO_PROP;
  /** Interpolated tip (pitch/roll) of a transformed player's copy. */
  renderTiltX = 0;
  renderTiltZ = 0;
  /** Skill ticks left at the render time (drives slam / burst effects in step with the movement). */
  renderSkillTicks = 0;
  /** Standing still on a bench seat (set by the session each frame): sit down. */
  seated = false;
  /** Latest prop state flags (PROP_FLAG) of the player's copy. */
  flags = 0;
  /** The server's body flag: down or carried (the hunter sees the collapse without the exact status). */
  private bodyDowned = false;
  /** Driving: the TractorView / TruckView draws them in the seat, so the standing body is hidden. */
  private _driving = false;
  /** What they drive is the pickup. */
  truck = false;
  get driving(): boolean {
    return this._driving;
  }
  /** Hunter: tick of their latest scan (a change plays the pulse). */
  scanTick = 0;
  /** In the room and connected (a dropped player's human body is hidden; their prop stays put). */
  private connected = true;
  /** In play (not eliminated, not spectating). */
  private alive = true;
  /** Whether this client currently receives the player's body (out of sight for the hunter, etc.). */
  private present = true;
  /** The server is telling us where this player is (in view). */
  get isPresent(): boolean {
    return this.present;
  }
  role: Role = "none";
  status = "none";
  private spawnSeq = -1;
  /** Holds the visible character (one rig per role, so a role change never rebuilds anything). */
  private readonly body = new THREE.Group();
  private readonly survivorRig: CharacterRig;
  private readonly hunterRig: CharacterRig;
  private rig: CharacterRig;
  private lastPos = new THREE.Vector3();
  private speed = 0;
  private vy = 0;
  private prevSkill = 0;
  private prevScan = -1;
  private label: THREE.Sprite;
  private snapshots: Snapshot[] = [];
  private lean = 0;
  private labelText = "";

  constructor(
    readonly sessionId: string,
    readonly colorIndex: number,
    name: string,
  ) {
    const color = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length] ?? 0xffffff;
    // Procedural characters (feet at the rig origin; the root sits at the capsule centre).
    this.survivorRig = new CharacterRig("survivor", color);
    this.hunterRig = new CharacterRig("hunter", color);
    for (const r of [this.survivorRig, this.hunterRig]) r.root.position.y = -(PLAYER_SHAPE.halfHeight + PLAYER_SHAPE.radius);
    this.hunterRig.root.visible = false;
    this.rig = this.survivorRig;
    this.body.add(this.survivorRig.root, this.hunterRig.root);
    this.root.add(this.body);

    this.label = createLabel(name);
    this.labelText = name;
    this.label.position.y = PLAYER_SHAPE.halfHeight + PLAYER_SHAPE.radius + 0.35;
    this.root.add(this.label);
  }

  /** Record the authoritative state at server time `t`. Ignores stale/duplicate times. */
  pushSnapshot(t: number, p: SeenPlayer): void {
    if (!this.present) {
      // Back in view (or first seen): start a fresh history, no sliding in from where we last saw them.
      this.present = true;
      this.snapshots = [];
    }
    // Teleported (match start / back to the lobby): don't slide across the map.
    if (p.spawnSeq !== this.spawnSeq) {
      this.spawnSeq = p.spawnSeq;
      this.snapshots = [];
    }
    if (p.role !== this.role) this.setRole(p.role);
    this.status = p.status;
    this.scanTick = p.scanTick ?? 0;
    this.flags = p.flags ?? 0;
    this.bodyDowned = p.downed ?? false;
    this._driving = p.driving ?? false;
    this.truck = p.truck ?? false;
    this.milking = p.milking ?? 0;
    this.drinking = p.drinking ?? false;
    if (p.alive !== this.alive) {
      this.alive = p.alive;
      this.applyVisibility();
    }
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && t <= last.t) return; // out-of-order or duplicate
    this.snapshots.push({ t, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, sprinting: p.sprinting, prop: p.prop, heading: p.heading, tiltX: p.tiltX, tiltZ: p.tiltZ, skillTicks: p.skillTicks ?? 0, riding: p.riding ?? 0 });
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
    if (p.name !== this.labelText) this.setName(p.name);
  }

  /** Real-time shadows for this character (quality setting). */
  setCastShadow(on: boolean): void {
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = on; });
  }

  /** The server stopped sending this player's body (filtered out): nothing to draw. */
  setAbsent(): void {
    if (!this.present) return;
    this.present = false;
    this.snapshots = [];
    this.renderProp = NO_PROP;
    this.applyVisibility();
  }

  /** Public facts only (no body): role and liveness still matter for the HUD. */
  setPublic(role: Role, alive: boolean, status: string): void {
    if (role !== this.role) this.setRole(role);
    this.status = status;
    if (alive !== this.alive) {
      this.alive = alive;
      this.applyVisibility();
    }
  }

  setConnected(v: boolean): void {
    this.connected = v;
    this.applyVisibility();
  }

  /**
   * Where the newest snapshot puts them, carried on by `aheadMs` at the speed
   * between the last two snapshots (body push prediction: our own body runs
   * ahead of the server, while the drawn pose is ~100 ms behind it). Returns
   * the form's prop, or null with no snapshot.
   */
  latestPose(aheadMs: number, out: { x: number; y: number; z: number; heading: number; tiltX: number; tiltZ: number }): number | null {
    const n = this.snapshots.length;
    if (n === 0) return null;
    const b = this.snapshots[n - 1]!;
    out.x = b.x;
    out.y = b.y;
    out.z = b.z;
    out.heading = b.heading;
    out.tiltX = b.tiltX;
    out.tiltZ = b.tiltZ;
    const a = n > 1 ? this.snapshots[n - 2]! : null;
    if (a && b.t > a.t && aheadMs > 0) {
      const k = Math.min(aheadMs, 250) / (b.t - a.t);
      out.x += (b.x - a.x) * k;
      out.z += (b.z - a.z) * k;
    }
    return b.prop;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /** Whether the name label would be drawn (it is a child of root). */
  get labelVisible(): boolean {
    return this.root.visible && this.label.visible;
  }

  /** In play: not eliminated or spectating (their copy, if any, is gone too). */
  /** Down or carried (the body flag; a downed survivor crawls silently). */
  get downed(): boolean {
    return this.bodyDowned;
  }

  get inPlay(): boolean {
    return this.alive && this.present;
  }

  private setRole(role: Role): void {
    this.role = role;
    const hunter = role === "hunter";
    this.hunterRig.root.visible = hunter;
    this.survivorRig.root.visible = !hunter;
    this.rig = hunter ? this.hunterRig : this.survivorRig;
  }

  /** The hunter swung: play the club animation. */
  playSwing(): void {
    this.rig.play("swing");
  }

  /** The horse they are drawn on (its index + 1, else 0), as of the drawn moment; `horse` is its view, set by the session. */
  renderRiding = 0;
  /** The cow they are milking (its index + 1, else 0), and how far along (set by the session). */
  milking = 0;
  drinking = false;
  milk: { pose: MilkPose; yaw: number } | null = null;
  horse: HorseView | null = null;
  private onHorse = 0;
  /** The hunter carrying them, as drawn (their feet and heading), set by the session; null: nobody. */
  carrier: { x: number; feet: number; z: number; heading: number } | null = null;
  /** Reeling from a head-jump (hunter), set by the session. */
  dazed = false;
  /** Carrying someone (hunter), set by the session. */
  laden = false;
  /** They fall the way they sat, wherever they look. */
  private thrownYaw = 0;

  /** Current one-shot animation (tests). */
  get animation(): string | null {
    return this.rig.busy;
  }

  /** The human body is shown only for a connected, living player in normal form. */
  private applyVisibility(): void {
    this.root.visible = this.present && this.connected && this.alive && this.renderProp === NO_PROP && !this._driving && this.snapshots.length > 0;
  }

  /** Clear history, e.g. after the player reappears from a reconnect. */
  resetHistory(): void {
    this.snapshots = [];
  }

  update(renderTime: number, dt: number): void {
    const s = this.snapshots;
    if (s.length === 0) return;

    let x: number, y: number, z: number, yaw: number, pitch: number, sprinting: boolean, prop: number, heading: number, tiltX: number, tiltZ: number, skillTicks: number;
    const first = s[0]!;
    const last = s[s.length - 1]!;

    if (renderTime <= first.t || s.length === 1) {
      ({ x, y, z, yaw, pitch, sprinting, prop, heading, tiltX, tiltZ, skillTicks } = first.t >= renderTime ? first : last);
    } else if (renderTime >= last.t) {
      // Starved of updates (late packet): extrapolate briefly from the last two, then hold.
      // Never across a form change (that is a jump, not motion).
      const prev = s[s.length - 2]!;
      const span = last.t - prev.t;
      const ahead = Math.min(renderTime - last.t, MAX_EXTRAPOLATION_MS);
      const k = span > 0 && prev.prop === last.prop ? ahead / span : 0;
      x = last.x + (last.x - prev.x) * k;
      y = last.y + (last.y - prev.y) * k;
      z = last.z + (last.z - prev.z) * k;
      ({ yaw, pitch, sprinting, prop, heading, tiltX, tiltZ, skillTicks } = last);
    } else {
      let i = s.length - 2;
      while (i > 0 && s[i]!.t > renderTime) i--;
      const a = s[i]!;
      const b = s[i + 1]!;
      if (a.prop !== b.prop) {
        // The transform (or return to normal) happens at b: hold a's pose until then.
        ({ x, y, z, yaw, pitch, sprinting, prop, heading, tiltX, tiltZ, skillTicks } = a);
      } else {
        const k = (renderTime - a.t) / (b.t - a.t);
        x = a.x + (b.x - a.x) * k;
        y = a.y + (b.y - a.y) * k;
        z = a.z + (b.z - a.z) * k;
        yaw = lerpAngle(a.yaw, b.yaw, k);
        pitch = a.pitch + (b.pitch - a.pitch) * k;
        heading = lerpAngle(a.heading, b.heading, k);
        sprinting = b.sprinting;
        prop = a.prop;
        tiltX = a.tiltX + (b.tiltX - a.tiltX) * k;
        tiltZ = a.tiltZ + (b.tiltZ - a.tiltZ) * k;
        // Integer countdown, followed tick by tick. A skill that started between the
        // two snapshots (b > a) is counted from b once the render time reaches it.
        const r = renderTime / TICK_MS, ta = a.t / TICK_MS, tb = b.t / TICK_MS;
        skillTicks = b.skillTicks > a.skillTicks && r >= tb - 1
          ? Math.round(b.skillTicks + (tb - r))
          : Math.max(0, Math.round(a.skillTicks - (r - ta)));
      }
    }

    this.renderPos.x = x;
    this.renderPos.y = y;
    this.renderPos.z = z;
    this.renderHeading = heading;
    this.renderYaw = yaw;
    this.renderTiltX = tiltX;
    this.renderTiltZ = tiltZ;
    this.renderSkillTicks = skillTicks;
    // On a horse since the last snapshot at or before the drawn moment.
    let riding = first.riding;
    for (const q of s) if (q.t <= renderTime) riding = q.riding;
    if (this.renderRiding && !riding && !this.bodyDowned) this.rig.play("thrown");
    this.renderRiding = riding;
    this.onHorse = climb(this.onHorse, riding > 0, dt);
    if (prop !== this.renderProp) {
      this.renderProp = prop;
    }
    this.applyVisibility();

    this.root.position.set(x, y, z);
    this.root.rotation.set(0, this.rig.busy === "thrown" ? this.thrownYaw : this.milk ? this.milk.yaw : yaw, 0);
    if (this.horse && this.onHorse > 0) {
      seatRider(this.root, this.horse, this.onHorse, this.root.position, this.root.rotation.y, this.survivorRig.root.position.y);
      this.thrownYaw = this.horse.root.rotation.y;
    }
    this.rig.draped = this.carrier !== null;
    this.rig.dazed = this.dazed;
    this.rig.laden = this.laden;
    this.rig.milk = this.milk?.pose ?? null;
    this.rig.riding = riding > 0;
    this.rig.mountPitch = this.horse?.pitch ?? 0;
    if (this.horse && riding > 0 && this.onHorse < 0.1) this.rig.mountSide = sideOf(this.horse, { x, z });
    // Animation inputs from the interpolated motion (smoothed), the synced skill and scan state, and status.
    if (dt > 0) {
      const sp = Math.hypot(x - this.lastPos.x, z - this.lastPos.z) / dt;
      this.speed += (Math.min(sp, 12) - this.speed) * Math.min(1, dt * 10);
      this.vy += ((y - this.lastPos.y) / dt - this.vy) * Math.min(1, dt * 10);
    }
    this.lastPos.set(x, y, z);
    if (this.role === "hunter") {
      if (skillTicks > this.prevSkill + 10) this.rig.play("slam");
      if (this.prevScan >= 0 && this.scanTick !== this.prevScan && this.scanTick > 0) this.rig.play("scan");
      this.prevScan = this.scanTick;
    }
    this.prevSkill = skillTicks;
    if (this.root.visible) {
      this.rig.update(dt, riding || this.milk ? 0 : sprinting ? Math.max(this.speed, 6) : this.speed, !riding && Math.abs(this.vy) > 1.2, this.status === "captured", this.seated && this.speed < 0.3, this.bodyDowned || this.status === "downed" || this.status === "carried");
      if (!this.milk) this.rig.look(pitch);
      if (this.horse && this.onHorse > 0) holdOn(this.rig, this.horse, this.onHorse, this.rig.mountSide);
    }
  }

  /** Carried: hangs over the hunter's left shoulder (the club is in the right hand), head behind their back. */
  ride(): void {
    const c = this.carrier;
    if (!c) return;
    const s = Math.sin(c.heading), k = Math.cos(c.heading), side = -0.27, back = 0.06;
    this.root.position.set(c.x + k * side + s * back, c.feet + PLAYER_CENTER_HEIGHT, c.z - s * side + k * back);
    this.root.rotation.set(0, c.heading + Math.PI, 0);
  }

  private setName(name: string): void {
    this.labelText = name;
    this.root.remove(this.label);
    disposeLabel(this.label);
    const label = createLabel(name);
    label.position.copy(this.label.position);
    this.label = label;
    this.root.add(label);
  }

  dispose(): void {
    this.survivorRig.dispose();
    this.hunterRig.dispose();
    disposeLabel(this.label);
    this.root.removeFromParent();
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function createLabel(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.font = '600 34px "Barlow Semi Condensed", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  const w = Math.min(248, ctx.measureText(text).width + 24);
  ctx.beginPath();
  ctx.roundRect((256 - w) / 2, 8, w, 48, 12);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(text, 128, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sprite.scale.set(1.6, 0.4, 1);
  return sprite;
}

function disposeLabel(sprite: THREE.Sprite): void {
  sprite.material.map?.dispose();
  sprite.material.dispose();
}
