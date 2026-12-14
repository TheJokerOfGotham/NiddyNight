import * as THREE from "three";
import { PLAYER_COLORS, clamp } from "@niddynight/shared";
import { CharacterRig } from "../player/CharacterRig.js";
import { el } from "./dom.js";
import { micBadge } from "./Hud.js";

/** One player as shown in the lineup. */
export interface LineupRow {
  id: string;
  name: string;
  color: number;
  /** "" (choosing), "survivor" or "hunter". */
  pick: string;
  connected: boolean;
  ready: boolean;
  /** Still in the lineup (false = already on the farm warm-up). */
  lineup: boolean;
  /** "off" / "live" / "muted" / "blocked". */
  mic: string;
  /** Their voice is coming through right now. */
  speaking: boolean;
}

interface Slot {
  id: string;
  rig: CharacterRig;
  kind: "survivor" | "hunter";
  color: number;
  group: THREE.Group;
  spot: THREE.SpotLight;
  ring: THREE.Mesh;
  tag: HTMLElement;
  tagKey: string;
  /** Smoothed 0..1: talking brightens their spotlight. */
  talk: number;
  x: number;
  seed: number;
  /** 0 → 1 as the character steps in. */
  appear: number;
  nextFlourish: number;
}

const SPACING = 1.45;
const BG = 0x070a14;

/**
 * Pre-match character lineup: every player in the room as their full-body
 * character, side by side on a foggy night stage, with name tags (name,
 * connection, role, where they are). Its own small scene and camera, rendered
 * instead of the farm while the local player is choosing a role. Reuses the
 * game's CharacterRig (survivor in the player's colour, or the hunter).
 */
export class LineupView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.1, 90);
  private readonly slots = new Map<string, Slot>();
  private readonly tags = el("ln-tags");
  private readonly panel = document.querySelector(".ln-panel") as HTMLElement;
  private readonly blob: THREE.Texture;
  private readonly mist: THREE.Points;
  private readonly flies: THREE.Points;
  private time = 0;
  private me = "";
  private readonly v = new THREE.Vector3();

  constructor() {
    this.scene.background = new THREE.Color(BG);
    this.scene.fog = new THREE.FogExp2(BG, 0.04);
    this.scene.add(new THREE.HemisphereLight(0x40507e, 0x0c0b10, 0.55));
    // Cold moonlight from behind: rim light on the characters.
    const moon = new THREE.DirectionalLight(0x9db2ff, 0.9);
    moon.position.set(-4, 7, -9);
    this.scene.add(moon);
    // Warm low fill from the front so faces read.
    const fill = new THREE.DirectionalLight(0xffc89a, 0.25);
    fill.position.set(2, 1.5, 8);
    this.scene.add(fill);

    const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x23261f }));
    this.scene.add(ground);
    this.blob = radialTexture("rgba(0,0,0,0.75)", "rgba(0,0,0,0)");
    this.buildBackdrop();

    // Low drifting mist and a few fireflies.
    const soft = radialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    this.mist = scatterPoints(90, 14, 0.05, 0.9, -8, 2.5, new THREE.PointsMaterial({ size: 2.6, map: soft, color: 0x8ea0c8, transparent: true, opacity: 0.07, depthWrite: false }));
    this.flies = scatterPoints(18, 8, 0.4, 2.2, -5, 2, new THREE.PointsMaterial({ size: 0.07, map: soft, color: 0xffd27a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.scene.add(this.mist, this.flies);
  }

  /** Silhouettes behind the stage: a fence, corn, a barn with one lit window, a dead tree. */
  private buildBackdrop(): void {
    const dark = new THREE.MeshLambertMaterial({ color: 0x14161c });
    const g = new THREE.Group();
    for (let i = -9; i <= 9; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.12).translate(0, 0.55, 0), dark);
      post.position.set(i * 1.6, 0, -4.2);
      g.add(post);
    }
    for (const y of [0.45, 0.85]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(29, 0.08, 0.05), dark);
      rail.position.set(0, y, -4.2);
      g.add(rail);
    }
    const stalk = new THREE.BoxGeometry(0.06, 1, 0.06).translate(0, 0.5, 0);
    const corn = new THREE.InstancedMesh(stalk, dark, 260);
    const m = new THREE.Matrix4();
    let rnd = 7;
    const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
      m.makeScale(1, 1.6 + r() * 1.1, 1).setPosition(-16 + r() * 32, 0, -5.5 - r() * 4);
      corn.setMatrixAt(i, m);
    }
    g.add(corn);
    const barn = new THREE.Group();
    barn.add(new THREE.Mesh(new THREE.BoxGeometry(7, 4.5, 5).translate(0, 2.25, 0), dark));
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 4.6, 2.4, 4, 1).rotateY(Math.PI / 4).scale(1.08, 1, 0.78).translate(0, 5.7, 0), dark);
    barn.add(roof);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.9), new THREE.MeshBasicMaterial({ color: 0xffb35a }));
    win.position.set(1.6, 3.1, 2.51);
    barn.add(win);
    barn.position.set(6.5, 0, -17);
    barn.rotation.y = -0.25;
    g.add(barn);
    const windowGlow = new THREE.PointLight(0xffa64a, 6, 9, 2);
    windowGlow.position.set(7.2, 3, -14);
    g.add(windowGlow);
    const tree = new THREE.Group();
    tree.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, 4.2, 6).translate(0, 2.1, 0), dark));
    for (const [a, h, l] of [[0.7, 3.0, 1.6], [-0.8, 3.4, 1.3], [0.3, 3.9, 1.1], [-0.4, 2.4, 1.2]] as const) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.08, l, 5).translate(0, l / 2, 0), dark);
      b.position.y = h;
      b.rotation.z = a;
      tree.add(b);
    }
    tree.position.set(-7.5, 0, -9);
    g.add(tree);
    this.scene.add(g);
  }

  /** Show these players (the local player is `me`). Called every frame while the lineup is shown. */
  update(rows: LineupRow[], me: string, dt: number): void {
    this.time += dt;
    this.me = me;
    const seen = new Set<string>();
    rows.forEach((row, i) => {
      seen.add(row.id);
      const kind = row.pick === "hunter" ? "hunter" : "survivor";
      const color = PLAYER_COLORS[row.color % PLAYER_COLORS.length] ?? 0xffffff;
      let s = this.slots.get(row.id);
      if (s && (s.kind !== kind || s.color !== color)) {
        // Role changed: swap the character in place.
        s.rig.dispose();
        s.rig = new CharacterRig(kind, color);
        s.rig.root.rotation.y = Math.PI;
        s.group.add(s.rig.root);
        s.kind = kind;
        s.color = color;
        s.appear = 0.35;
      }
      if (!s) s = this.addSlot(row, kind, color);
      const target = (i - (rows.length - 1) / 2) * SPACING;
      s.x += (target - s.x) * Math.min(1, dt * 4);
      this.pose(s, row, dt);
      this.updateTag(s, row);
    });
    for (const [id, s] of this.slots) if (!seen.has(id)) this.removeSlot(id, s);

    // Mist drifts sideways and wraps; fireflies wander.
    const mp = this.mist.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < mp.count; i++) {
      let x = mp.getX(i) + dt * (0.12 + (i % 5) * 0.03);
      if (x > 14) x -= 28;
      mp.setX(i, x);
    }
    mp.needsUpdate = true;
    const fp = this.flies.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < fp.count; i++) {
      fp.setX(i, fp.getX(i) + Math.sin(this.time * 0.7 + i * 1.7) * dt * 0.25);
      fp.setY(i, fp.getY(i) + Math.cos(this.time * 0.9 + i * 2.3) * dt * 0.15);
    }
    fp.needsUpdate = true;
    (this.flies.material as THREE.PointsMaterial).opacity = 0.55 + Math.sin(this.time * 3.1) * 0.35;

    this.fitCamera(rows.length);
  }

  private addSlot(row: LineupRow, kind: "survivor" | "hunter", color: number): Slot {
    const group = new THREE.Group();
    const rig = new CharacterRig(kind, color);
    rig.root.rotation.y = Math.PI; // face the camera (+z)
    group.add(rig.root);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.blob, transparent: true, depthWrite: false }));
    blob.position.y = 0.01;
    group.add(blob);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.position.y = 0.015;
    group.add(ring);
    const spot = new THREE.SpotLight(0xffe2b8, 0, 12, 0.36, 0.65, 1.4);
    spot.position.set(0, 5.5, 2.2);
    spot.target.position.set(0, 0.6, 0);
    group.add(spot, spot.target);
    const x = row.id === this.me ? 0 : (this.slots.size % 2 ? -1 : 1) * 4;
    group.position.x = x;
    this.scene.add(group);
    const tag = document.createElement("div");
    tag.className = "ln-tag";
    this.tags.append(tag);
    const seed = hash(row.id);
    rig.update(seed % 7, 0, false, false); // idle breathing out of step with the others
    const s: Slot = { id: row.id, rig, kind, color, group, spot, ring, tag, tagKey: "", x, seed, talk: 0, appear: 0, nextFlourish: this.time + 3 + (seed % 50) / 10 };
    this.slots.set(row.id, s);
    return s;
  }

  private removeSlot(id: string, s: Slot): void {
    s.rig.dispose();
    s.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m !== (s.rig.root as unknown)) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
    s.group.removeFromParent();
    s.spot.dispose();
    s.tag.remove();
    this.slots.delete(id);
  }

  private pose(s: Slot, row: LineupRow, dt: number): void {
    s.appear = Math.min(1, s.appear + dt * 1.6);
    const e = 1 - (1 - s.appear) ** 3;
    s.group.position.set(s.x, 0, 0);
    s.rig.root.position.y = (1 - e) * -0.25;
    s.rig.root.rotation.y = Math.PI + Math.sin(this.time * 0.35 + s.seed) * 0.18;
    s.rig.update(dt, 0, false, false);
    if (this.time > s.nextFlourish) {
      // An occasional gesture: the hunter scans the crowd, survivors flinch at a noise.
      if (s.kind === "hunter") s.rig.play("scan");
      else if (s.seed % 3 === 0) s.rig.play("flinch");
      s.nextFlourish = this.time + 6 + (s.seed % 40) / 10;
    }
    const hunter = s.kind === "hunter";
    s.spot.color.setHex(hunter ? 0xff6a52 : 0xffe2b8);
    const flicker = row.connected ? 1 : 0.35 + Math.abs(Math.sin(this.time * 9 + s.seed)) * 0.25;
    s.talk += ((row.speaking ? 1 : 0) - s.talk) * Math.min(1, dt * 8);
    s.spot.intensity = (hunter ? 110 : 60) * e * flicker * (1 + s.talk * 0.45);
    s.ring.visible = row.id === this.me;
    (s.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(this.time * 2.4) * 0.25;
  }

  private updateTag(s: Slot, row: LineupRow): void {
    const role = row.pick === "hunter" ? "Hunter" : row.pick === "survivor" ? "Survivor" : "Choosing…";
    // Where they are: nothing while still here in the lineup; on the farm, ready or not; or reconnecting.
    const where = !row.connected ? "Away" : row.lineup ? "" : row.ready ? "Ready ✓" : "On farm";
    s.tag.classList.toggle("speaking", row.speaking && row.mic === "live");
    const key = `${row.name}|${role}|${where}|${row.connected}|${row.id === this.me}|${row.color}|${row.mic}|${row.speaking}`;
    if (key === s.tagKey) return;
    s.tagKey = key;
    const dot = document.createElement("span");
    dot.className = `ln-dot ${row.connected ? "on" : "away"}`;
    dot.title = row.connected ? "Connected" : "Connection lost, reconnecting";
    const name = document.createElement("span");
    name.className = "ln-name";
    name.textContent = row.name; // textContent: untrusted names
    name.style.color = `#${(PLAYER_COLORS[row.color % PLAYER_COLORS.length] ?? 0xffffff).toString(16).padStart(6, "0")}`;
    const top = document.createElement("div");
    top.className = "ln-tag-top";
    top.append(dot, name, micBadge(row.mic, row.speaking));
    if (row.id === this.me) {
      const you = document.createElement("span");
      you.className = "ln-you";
      you.textContent = "you";
      top.append(you);
    }
    const chips = document.createElement("div");
    chips.className = "ln-chips";
    const r = document.createElement("span");
    r.className = `ln-role ${row.pick || "none"}`;
    r.textContent = role;
    const w = document.createElement("span");
    w.className = `ln-where${row.ready ? " ready" : ""}${row.connected ? "" : " away"}`;
    w.textContent = where;
    chips.append(r);
    if (where) chips.append(w);
    s.tag.replaceChildren(top, chips);
    s.tag.classList.toggle("away", !row.connected);
  }

  /**
   * Frame everyone between the header and the role panel: feet just above the
   * panel's top edge (wherever the layout puts it), name tags below the header.
   */
  private fitCamera(n: number): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    const panelTop = this.panel.getBoundingClientRect().top;
    const feetFrac = clamp((panelTop > 0 ? panelTop / h : 0.6) - 0.03, 0.45, 0.8);
    const topFrac = Math.min(0.14, 70 / h + 0.02);
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // Characters + tags (about 2.7 m) fill the band between the header and the panel.
    const dH = 2.7 / Math.max(0.25, feetFrac - topFrac) / (2 * tanV);
    const halfW = ((Math.max(n, 1) - 1) * SPACING) / 2 + 1.1;
    const dW = halfW / (tanV * this.camera.aspect * 0.9);
    const d = Math.max(dH, dW);
    const visibleH = 2 * d * tanV;
    const sway = Math.sin(this.time * 0.13) * 0.4;
    // Aim so the feet land at feetFrac down the screen.
    const aimY = (feetFrac - 0.5) * visibleH + 0.1;
    this.camera.position.set(sway, aimY + 1.2 + Math.sin(this.time * 0.21) * 0.05, d);
    this.camera.lookAt(sway * 0.3, aimY, 0);
    this.camera.updateProjectionMatrix();
  }

  render(r: THREE.WebGLRenderer): void {
    r.info.reset();
    r.setRenderTarget(null);
    r.render(this.scene, this.camera);
    // Name tags above each head (CSS pixels).
    const rect = r.domElement.getBoundingClientRect();
    for (const s of this.slots.values()) {
      this.v.set(s.x, s.kind === "hunter" ? 2.2 : 2.0, 0).project(this.camera);
      const on = this.v.z < 1;
      s.tag.hidden = !on;
      if (on) s.tag.style.transform = `translate(${((this.v.x + 1) / 2) * rect.width}px, ${((1 - this.v.y) / 2) * rect.height}px) translate(-50%, -100%)`;
    }
  }

  /** Tests: where each character's tag is drawn. */
  debugSlots(): Array<{ id: string; kind: string; x: number; tag: string; tagVisible: boolean }> {
    return [...this.slots.values()].map((s) => ({ id: s.id, kind: s.kind, x: s.x, tag: s.tag.textContent ?? "", tagVisible: !s.tag.hidden }));
  }

  dispose(): void {
    for (const [id, s] of this.slots) this.removeSlot(id, s);
    this.tags.replaceChildren();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      mat?.dispose?.();
    });
    this.blob.dispose();
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 997;
}

function radialTexture(inner: string, outer: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function scatterPoints(n: number, halfW: number, y0: number, y1: number, z0: number, z1: number, mat: THREE.PointsMaterial): THREE.Points {
  const pos = new Float32Array(n * 3);
  let rnd = 11;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = -halfW + r() * halfW * 2;
    pos[i * 3 + 1] = y0 + r() * (y1 - y0);
    pos[i * 3 + 2] = z0 + r() * (z1 - z0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  return new THREE.Points(g, mat);
}
