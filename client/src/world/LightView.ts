import * as THREE from "three";
import type { MapDefinition, NetLightGroup } from "@niddynight/shared";
import { LampGlow } from "./LampGlow.js";
import { ShadowRig } from "./ShadowRig.js";

/**
 * Emissive level of a switched-off group's lamps and windows (dark, but the
 * fittings stay visible). Linear colour: 0.025 shows as about 15% on screen.
 */
const OFF_LEVEL = 0.025;
/**
 * Lamps and lit windows shine brighter than what they light; the grade rolls it off on every setting. Just enough
 * for lamps to pass the bloom threshold on High (PostFX.ts) and for windows not to: a pane fills a kitchen with haze.
 */
export const LAMP_GAIN = 1.4;
/** Lamp shadow map: size of a cube face (px). */
const LAMP_MAP = 512;
/** Fade between on and off (1/s). */
const FADE_RATE = 9;

/** A map light: where it is and how bright it should be now. Drawn by a pool slot when it matters. */
interface MapLamp {
  sphere: THREE.Sphere;
  color: THREE.Color;
  base: number;
  intensity: number;
  score: number;
  /** Flames and old bulbs breathe a little; cold tubes don't. Phase of its own. */
  warm: boolean;
  phase: number;
  /** Its place in the pool, or null. */
  slot: THREE.PointLight | null;
  /** How much of it the pool shows (0..1), and where that is going. */
  shown: number;
  target: number;
  /** The same for the shadows it throws (High). */
  shadow: number;
  shadowTarget: number;
  /** In view the last time the scene was drawn: from then on, changes are eased. */
  seen: boolean;
  inView: boolean;
}

/** A pool slot fades its light in/out over this much score difference (m) at the pool's edge. */
const POOL_FADE = 6;
/** The same for lamp shadows; and how strong those are: the rest of the light still gets there, as it does through walls. */
const SHADOW_FADE = 4, SHADOW_STRENGTH = 0.75;
/** Changes of who gets a slot are eased at this rate (1/s), so nothing pops when the camera turns. */
const EASE = 2.5;
/** Seconds between two lamp shadow maps: they take turns. */
const SHADOW_TURN = 1 / 45;
/** How much a warm lamp breathes. */
const BREATH = 0.05;

interface Group {
  lights: MapLamp[];
  material: THREE.MeshBasicMaterial | null;
  level: number;
  /** A faulty fitting (`Interactives.flickery`): flickers every few seconds instead of now and then. */
  faulty: boolean;
}

/**
 * Switchable light groups and weather flashes. Point lights are never added or
 * removed during play (that would recompile every shader); switching sets their intensity.
 *
 * Milestone 8 light pool: every point light costs on every lit pixel, and the
 * expanded farm has 14. The scene holds a fixed number of real point lights
 * (`setPoolSize`, from the quality level); just before each render they take
 * the map lights whose range sphere intersects the view frustum, nearest first.
 * A point light contributes exactly nothing beyond its `distance`, so a light
 * whose sphere is outside the frustum can't change a visible pixel: with no more
 * candidates than slots the image is identical to drawing all 14. With more,
 * the farthest ones are dropped. The last slot fades over POOL_FADE metres, and
 * a lamp in view that gains or loses its slot is eased in or out.
 *
 * On High the first slots cast shadows (furniture and props, see ShadowRig). They go to
 * the lamps nearest to the camera; a lamp changes between a slot with shadows and one
 * without only while its shadows are faded out.
 * A group's lamps and lit windows are one mesh whose colour is scaled with the
 * group's level. Flicker is a deterministic function of the server tick, so
 * every client flickers identically. Thunder briefly brightens the sky light.
 */
export class LightView {
  private readonly groups: Group[];
  private readonly hemiBase: number;
  /** Halos, cones and spill of every lamp, dimmed with its group. */
  readonly glow: LampGlow;
  /** Called when a group goes on or off after the first sync (sound). */
  onSwitch: ((group: number, on: boolean) => void) | null = null;
  private readonly was: Array<boolean | undefined> = [];
  private flashT = Infinity;
  private flashSeed = 0;
  /** Lightning: a directional light that is always there (no shader recompiles) but dark until a flash. */
  private readonly bolt = new THREE.DirectionalLight(0xdde6ff, 0);
  private readonly lamps: MapLamp[] = [];
  private readonly slots: THREE.PointLight[] = [];
  private readonly holder = new Map<THREE.PointLight, MapLamp | null>();
  private shadowed = 0;
  private turn = 0;
  private lastTurn = 0;
  private last = 0;
  private readonly ranked: MapLamp[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly pm = new THREE.Matrix4();

  constructor(
    private readonly scene: THREE.Scene,
    map: MapDefinition,
    groupGeometry: Map<string, THREE.BufferGeometry>,
    private readonly hemi: THREE.HemisphereLight,
  ) {
    this.hemiBase = hemi.intensity;
    this.bolt.position.set(30, 60, -40);
    scene.add(this.bolt, this.bolt.target);
    const names = map.interactives.lightGroups;
    this.glow = new LampGlow(map, names);
    scene.add(this.glow.mesh);
    const faulty = new Set(map.interactives.flickery ?? []);
    this.groups = names.map((n) => ({ lights: [], material: null, level: 1, faulty: faulty.has(n) }));
    for (const l of map.lights) {
      const lamp: MapLamp = { sphere: new THREE.Sphere(new THREE.Vector3(...l.pos), l.distance), color: new THREE.Color(l.color), base: l.intensity, intensity: l.intensity, score: 0, warm: ((l.color >> 16) & 255) > (l.color & 255), phase: this.lamps.length * 1.7, slot: null, shown: 0, target: 0, shadow: 0, shadowTarget: 0, seen: false, inView: false };
      this.lamps.push(lamp);
      const g = l.group ? names.indexOf(l.group) : -1;
      if (g >= 0) this.groups[g]!.lights.push(lamp);
    }
    names.forEach((name, i) => {
      const geo = groupGeometry.get(name);
      if (!geo) return;
      const material = new THREE.MeshBasicMaterial({ vertexColors: true });
      material.color.setScalar(LAMP_GAIN);
      const mesh = new THREE.Mesh(geo, material);
      mesh.matrixAutoUpdate = false;
      mesh.name = `lights-${name}`;
      scene.add(mesh);
      this.groups[i]!.material = material;
    });
  }

  /** Another room: its lights are as they are, nobody has just switched them. */
  resync(): void {
    this.was.length = 0;
  }

  /** Per frame: group states from the room, the current (estimated) server tick. */
  update(states: ArrayLike<NetLightGroup | undefined>, tick: number, dt: number): void {
    this.groups.forEach((g, i) => {
      const s = states[i];
      if (s && this.was[i] !== undefined && s.on !== this.was[i]) this.onSwitch?.(i, s.on);
      this.was[i] = s?.on;
      let target = !s || s.on ? 1 : 0;
      if (s && s.on && tick < s.flickerUntil) target = flickerOn(tick, i) ? 1 : 0.15;
      else if (s && s.on && (g.faulty ? faultyFlicker(tick, i) : ambientFlicker(tick, i))) target = 0.35;
      // Fade a little (switching off), but flicker hard.
      g.level = s && tick < s.flickerUntil ? target : g.level + (target - g.level) * Math.min(1, dt * FADE_RATE);
      for (const l of g.lights) l.intensity = l.base * g.level;
      if (g.material) g.material.color.setScalar(OFF_LEVEL + (LAMP_GAIN - OFF_LEVEL) * g.level);
      this.glow.setLevel(i, g.level);
    });
    // Lightning: two quick flashes.
    this.flashT += dt;
    const t = this.flashT;
    const pulse = t < 0.09 ? 1 : t > 0.18 && t < 0.27 ? 0.7 : 0;
    this.hemi.intensity = this.hemiBase * (1 + pulse * (1.4 + (this.flashSeed % 5) * 0.12));
    this.bolt.intensity = pulse * 2.2;
  }

  /** Number of real point lights, and how many of them cast shadows (quality level). Changing it recompiles lit shaders once. */
  setPoolSize(n: number, shadowed = 0): void {
    n = Math.max(0, Math.min(n, this.lamps.length));
    if (n === this.slots.length && shadowed === this.shadowed) return;
    for (const s of this.slots) {
      this.scene.remove(s);
      s.dispose(); // its shadow map too
    }
    this.slots.length = 0;
    this.holder.clear();
    for (const l of this.lamps) { l.slot = null; l.seen = false; l.shown = l.shadow = 0; }
    this.shadowed = shadowed;
    for (let i = 0; i < n; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 1.6);
      light.name = `pool-light-${i}`;
      light.matrixAutoUpdate = false;
      if (i < shadowed) {
        light.castShadow = true;
        ShadowRig.forLamp(light);
        light.shadow.mapSize.set(LAMP_MAP, LAMP_MAP);
        light.shadow.camera.near = 0.2;
        light.shadow.radius = 1.6;
        light.shadow.bias = -0.0008;
        light.shadow.normalBias = 0.03;
        light.shadow.autoUpdate = false;
        light.shadow.needsUpdate = true;
      }
      this.slots.push(light);
      this.holder.set(light, null);
      this.scene.add(light);
    }
  }

  get poolSize(): number {
    return this.slots.length;
  }

  /** Map lights currently drawn by a slot (tests / debug). */
  activeLamps = 0;

  /** Before each render: give the pool's slots to the lights that can matter in this view. Returns whether a lamp's shadow map is due. */
  assign(camera: THREE.Camera, now: number): boolean {
    const step = Math.min(Math.max(now - this.last, 0), 0.1) * EASE;
    this.last = now;
    this.frustum.setFromProjectionMatrix(this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cam = camera.position;
    const ranked = this.ranked;
    ranked.length = 0;
    for (const l of this.lamps) {
      l.inView = l.intensity >= 1e-3 && this.frustum.intersectsSphere(l.sphere);
      l.target = l.shadowTarget = 0;
      if (!l.inView) {
        // It can't reach a visible pixel: gone at once, and back at once.
        this.give(l, null);
        l.seen = false;
        l.shown = l.shadow = 0;
        continue;
      }
      l.score = cam.distanceTo(l.sphere.center) - l.sphere.radius;
      ranked.push(l);
    }
    ranked.sort((a, b) => a.score - b.score);
    const k = this.slots.length;
    this.activeLamps = Math.min(k, ranked.length);
    for (let i = 0; i < this.activeLamps; i++) {
      // The last slot fades as the first dropped light catches up with it.
      ranked[i]!.target = i === k - 1 && ranked.length > k ? THREE.MathUtils.smoothstep(ranked[k]!.score - ranked[i]!.score, 0, POOL_FADE) : 1;
    }
    this.rankShadows(cam);

    // Slots of lamps that have faded out are free again; then the best lamps without one take what is free.
    for (const l of ranked) if (l.slot && l.target === 0 && l.shown <= 0) this.give(l, null);
    for (const l of ranked) {
      if (l.target === 0) continue;
      if (l.shadowTarget > 0 && !l.slot?.castShadow) {
        const free = this.free(true);
        if (free) this.give(l, free);
      }
      if (!l.slot) {
        const free = this.free(false) ?? this.free(true);
        if (free) this.give(l, free);
      }
    }
    for (const l of ranked) {
      const slot = l.slot;
      if (slot) {
        l.shown = l.seen ? ease(l.shown, l.target, step) : l.target;
        const wanted = slot.castShadow ? l.shadowTarget : 0;
        l.shadow = l.seen ? ease(l.shadow, wanted, step) : wanted;
      }
      l.seen = true;
    }
    for (const slot of this.slots) {
      const l = this.holder.get(slot);
      slot.intensity = l ? l.intensity * l.shown * (l.warm ? this.breath(l.phase) : 1) : 0;
      if (l && slot.castShadow) slot.shadow.intensity = l.shadow * SHADOW_STRENGTH;
    }
    return this.shadowTurn(now);
  }

  /** The lamps nearest to the camera get shadows, one storey at a time: the lamp upstairs would throw them through the ceiling. */
  private rankShadows(cam: THREE.Vector3): void {
    if (this.shadowed === 0) return;
    const near = this.near;
    near.length = 0;
    for (const l of this.ranked) {
      const over = l.sphere.center.y - cam.y;
      if (l.target > 0 && over > -1.2 && over < 3.6) near.push(l);
    }
    const next = near[this.shadowed]?.score ?? Infinity;
    for (let i = 0; i < near.length && i < this.shadowed; i++) {
      // Far lamps have none; the last one fades towards that and towards the next lamp in line.
      const l = near[i]!;
      l.shadowTarget = THREE.MathUtils.smoothstep(Math.min(next, 9) - l.score, 0, SHADOW_FADE);
    }
  }
  private readonly near: MapLamp[] = [];

  /** An unused slot, with or without shadows. A lamp whose shadows have faded out leaves its shadow slot for a plain one. */
  private free(shadows: boolean): THREE.PointLight | null {
    for (const s of this.slots) if (s.castShadow === shadows && !this.holder.get(s)) return s;
    if (!shadows) return null;
    for (const s of this.slots) {
      const l = s.castShadow ? this.holder.get(s) : null;
      if (!l || l.shadow > 0 || l.shadowTarget > 0) continue;
      const plain = this.free(false);
      if (!plain) return null;
      this.give(l, plain);
      return s;
    }
    return null;
  }

  /** Puts a lamp into a slot (null: out of the one it has). */
  private give(l: MapLamp, slot: THREE.PointLight | null): void {
    if (l.slot === slot) return;
    if (l.slot) this.holder.set(l.slot, null);
    l.slot = slot;
    if (!slot) return;
    this.holder.set(slot, l);
    slot.color.copy(l.color);
    slot.distance = l.sphere.radius;
    slot.position.copy(l.sphere.center);
    slot.updateMatrix();
    slot.updateMatrixWorld();
    if (slot.castShadow) {
      l.shadow = 0;
      slot.shadow.needsUpdate = true;
    }
  }

  /** Lamp shadow maps are drawn again in turn (props move); a slot with a new lamp doesn't wait. */
  private shadowTurn(now: number): boolean {
    let due = false;
    if (now - this.lastTurn >= SHADOW_TURN || now < this.lastTurn) {
      this.lastTurn = now;
      for (let i = 0; i < this.shadowed; i++) {
        const slot = this.slots[this.turn++ % this.shadowed]!;
        if (!((this.holder.get(slot)?.shadow ?? 0) > 0)) continue;
        slot.shadow.needsUpdate = true;
        break;
      }
    }
    for (let i = 0; i < this.shadowed; i++) due ||= this.slots[i]!.shadow.needsUpdate;
    return due;
  }

  /** Moves the flames. Call once per frame; without it they stand still. */
  flicker(dt: number): void {
    this.time = (this.time + dt) % 3600;
  }
  private time = 0;

  /** Slow, uneven, never dark: around 1, so a room is as bright as ever on average. */
  private breath(phase: number): number {
    const t = this.time;
    return 1 + BREATH * (0.5 * Math.sin(t * 2.3 + phase) + 0.3 * Math.sin(t * 5.1 + phase * 2.1) + 0.2 * Math.sin(t * 11.7 + phase * 3.7));
  }

  /** Distant thunder: a lightning flash (the sound comes from Effects, a moment later). */
  thunder(seed: number): void {
    this.flashT = 0;
    this.flashSeed = seed;
    // The flash comes from a direction picked by the seed: the same sky for everyone.
    const a = ((seed % 360) * Math.PI) / 180;
    this.bolt.position.set(Math.cos(a) * 60, 55, Math.sin(a) * 60);
  }

  /** Current level 0..1 of a group (tests). */
  level(i: number): number {
    return this.groups[i]?.level ?? 1;
  }
}

const ease = (from: number, to: number, step: number) => (from < to ? Math.min(to, from + step) : Math.max(to, from - step));

/** Same on every client: on/off every ~50 ms, from a hash of the tick. */
function flickerOn(tick: number, group: number): boolean {
  return hash(Math.floor(tick / 3), group) > 0.42;
}

/** Rare, subtle flicker of a lit group (old wiring): ~0.4 s every ~25 s, deterministic. */
function ambientFlicker(tick: number, group: number): boolean {
  const window = Math.floor(tick / 1500);
  const start = Math.floor(hash(window, group + 17) * 1400);
  const k = tick % 1500;
  return k >= start && k < start + 24 && hash(Math.floor(tick / 4), group + 3) > 0.5;
}

/** A faulty fitting: a short stutter in every ~6 s window (deterministic, like ambientFlicker). */
function faultyFlicker(tick: number, group: number): boolean {
  const window = Math.floor(tick / 360);
  const start = Math.floor(hash(window, group + 29) * 300);
  const k = tick % 360;
  return k >= start && k < start + 20 && hash(Math.floor(tick / 3), group + 5) > 0.45;
}

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 10000) / 10000;
}
