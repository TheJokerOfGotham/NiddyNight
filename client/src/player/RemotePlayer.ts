import * as THREE from "three";
import { PLAYER_COLORS, PLAYER_SHAPE, type NetPlayer } from "@niddynight/shared";

interface Snapshot {
  t: number; // server time (ms)
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  sprinting: boolean;
}

/** Keep ~1 s of history; far more than the 100 ms interpolation delay needs. */
const MAX_SNAPSHOTS = 30;
/** If we run out of fresh snapshots, extrapolate at most this far before freezing. */
const MAX_EXTRAPOLATION_MS = 100;

const capsuleGeometry = new THREE.CapsuleGeometry(PLAYER_SHAPE.radius, PLAYER_SHAPE.halfHeight * 2, 4, 12);
const visorGeometry = new THREE.BoxGeometry(0.42, 0.14, 0.12);
const visorMaterial = new THREE.MeshBasicMaterial({ color: 0x111111 });

/**
 * Another player's visual representation. Never simulated locally: it renders
 * the server's history INTERPOLATION_DELAY_MS in the past, interpolating
 * between the two snapshots that bracket that moment.
 */
export class RemotePlayer {
  readonly root = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly head = new THREE.Group();
  private label: THREE.Sprite;
  private snapshots: Snapshot[] = [];
  private lean = 0;
  private labelText = "";

  constructor(
    readonly sessionId: string,
    colorIndex: number,
    name: string,
  ) {
    const color = PLAYER_COLORS[colorIndex % PLAYER_COLORS.length] ?? 0xffffff;
    this.body = new THREE.Mesh(capsuleGeometry, new THREE.MeshLambertMaterial({ color, flatShading: true }));
    this.body.castShadow = true;
    this.root.add(this.body);

    // Visor shows facing direction and pitch. Model faces -Z like the camera.
    const visor = new THREE.Mesh(visorGeometry, visorMaterial);
    visor.position.set(0, 0, -PLAYER_SHAPE.radius + 0.03);
    this.head.add(visor);
    this.head.position.y = PLAYER_SHAPE.eyeOffset - 0.05;
    this.body.add(this.head);

    this.label = createLabel(name);
    this.labelText = name;
    this.label.position.y = PLAYER_SHAPE.halfHeight + PLAYER_SHAPE.radius + 0.35;
    this.root.add(this.label);
  }

  /** Record the authoritative state at server time `t`. Ignores stale/duplicate times. */
  pushSnapshot(t: number, p: NetPlayer): void {
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && t <= last.t) return; // out-of-order or duplicate
    this.snapshots.push({ t, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, sprinting: p.sprinting });
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
    if (p.name !== this.labelText) this.setName(p.name);
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  /** Clear history, e.g. after the player reappears from a reconnect. */
  resetHistory(): void {
    this.snapshots = [];
  }

  update(renderTime: number, dt: number): void {
    const s = this.snapshots;
    if (s.length === 0) return;

    let x: number, y: number, z: number, yaw: number, pitch: number, sprinting: boolean;
    const first = s[0]!;
    const last = s[s.length - 1]!;

    if (renderTime <= first.t || s.length === 1) {
      ({ x, y, z, yaw, pitch, sprinting } = first.t >= renderTime ? first : last);
    } else if (renderTime >= last.t) {
      // Starved of updates (late packet): extrapolate briefly from the last two, then hold.
      const prev = s[s.length - 2]!;
      const span = last.t - prev.t;
      const ahead = Math.min(renderTime - last.t, MAX_EXTRAPOLATION_MS);
      const k = span > 0 ? ahead / span : 0;
      x = last.x + (last.x - prev.x) * k;
      y = last.y + (last.y - prev.y) * k;
      z = last.z + (last.z - prev.z) * k;
      ({ yaw, pitch, sprinting } = last);
    } else {
      let i = s.length - 2;
      while (i > 0 && s[i]!.t > renderTime) i--;
      const a = s[i]!;
      const b = s[i + 1]!;
      const k = (renderTime - a.t) / (b.t - a.t);
      x = a.x + (b.x - a.x) * k;
      y = a.y + (b.y - a.y) * k;
      z = a.z + (b.z - a.z) * k;
      yaw = lerpAngle(a.yaw, b.yaw, k);
      pitch = a.pitch + (b.pitch - a.pitch) * k;
      sprinting = b.sprinting;
    }

    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.head.rotation.x = pitch * 0.6;
    // Lean forward while sprinting so sprint is readable at a glance.
    const targetLean = sprinting ? -0.18 : 0;
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 10);
    this.body.rotation.x = this.lean;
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
    (this.body.material as THREE.Material).dispose();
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
  ctx.font = "bold 32px system-ui, sans-serif";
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
