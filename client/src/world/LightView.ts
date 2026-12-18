import * as THREE from "three";
import type { MapDefinition, NetLightGroup } from "@niddynight/shared";

/**
 * Emissive level of a switched-off group's lamps and windows (dark, but the
 * fittings stay visible). Linear colour: 0.025 shows as about 15% on screen.
 */
const OFF_LEVEL = 0.025;
/** Fade between on and off (1/s). */
const FADE_RATE = 9;

/** A map light: where it is and how bright it should be now. Drawn by a pool slot when it matters. */
interface MapLamp {
  sphere: THREE.Sphere;
  color: THREE.Color;
  base: number;
  intensity: number;
  score: number;
}

/** A pool slot fades its light in/out over this much score difference (m) at the pool's edge. */
const POOL_FADE = 6;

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
 * the farthest ones are dropped, and the last slot fades over POOL_FADE metres
 * so a light swaps in or out at zero intensity rather than popping.
 * A group's lamps and lit windows are one mesh whose colour is scaled with the
 * group's level. Flicker is a deterministic function of the server tick, so
 * every client flickers identically. Thunder briefly brightens the sky light.
 */
export class LightView {
  private readonly groups: Group[];
  private readonly hemiBase: number;
  private flashT = Infinity;
  private flashSeed = 0;
  /** Lightning: a directional light that is always there (no shader recompiles) but dark until a flash. */
  private readonly bolt = new THREE.DirectionalLight(0xdde6ff, 0);
  private readonly lamps: MapLamp[] = [];
  private readonly slots: THREE.PointLight[] = [];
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
    const faulty = new Set(map.interactives.flickery ?? []);
    this.groups = names.map((n) => ({ lights: [], material: null, level: 1, faulty: faulty.has(n) }));
    for (const l of map.lights) {
      const lamp: MapLamp = { sphere: new THREE.Sphere(new THREE.Vector3(...l.pos), l.distance), color: new THREE.Color(l.color), base: l.intensity, intensity: l.intensity, score: 0 };
      this.lamps.push(lamp);
      const g = l.group ? names.indexOf(l.group) : -1;
      if (g >= 0) this.groups[g]!.lights.push(lamp);
    }
    this.setPoolSize(this.lamps.length);
    scene.onBeforeRender = (_r, _s, cam) => this.assign(cam);
    names.forEach((name, i) => {
      const geo = groupGeometry.get(name);
      if (!geo) return;
      const material = new THREE.MeshBasicMaterial({ vertexColors: true });
      const mesh = new THREE.Mesh(geo, material);
      mesh.matrixAutoUpdate = false;
      mesh.name = `lights-${name}`;
      scene.add(mesh);
      this.groups[i]!.material = material;
    });
  }

  /** Per frame: group states from the room, the current (estimated) server tick. */
  update(states: ArrayLike<NetLightGroup | undefined>, tick: number, dt: number): void {
    this.groups.forEach((g, i) => {
      const s = states[i];
      let target = !s || s.on ? 1 : 0;
      if (s && s.on && tick < s.flickerUntil) target = flickerOn(tick, i) ? 1 : 0.15;
      else if (s && s.on && (g.faulty ? faultyFlicker(tick, i) : ambientFlicker(tick, i))) target = 0.35;
      // Fade a little (switching off), but flicker hard.
      g.level = s && tick < s.flickerUntil ? target : g.level + (target - g.level) * Math.min(1, dt * FADE_RATE);
      for (const l of g.lights) l.intensity = l.base * g.level;
      if (g.material) g.material.color.setScalar(OFF_LEVEL + (1 - OFF_LEVEL) * g.level);
    });
    // Lightning: two quick flashes.
    this.flashT += dt;
    const t = this.flashT;
    const pulse = t < 0.09 ? 1 : t > 0.18 && t < 0.27 ? 0.7 : 0;
    this.hemi.intensity = this.hemiBase * (1 + pulse * (1.4 + (this.flashSeed % 5) * 0.12));
    this.bolt.intensity = pulse * 2.2;
  }

  /** Number of real point lights (quality level). Changing it recompiles lit shaders once. */
  setPoolSize(n: number): void {
    n = Math.max(0, Math.min(n, this.lamps.length));
    while (this.slots.length < n) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 1.6);
      light.name = `pool-light-${this.slots.length}`;
      light.matrixAutoUpdate = false;
      this.slots.push(light);
      this.scene.add(light);
    }
    while (this.slots.length > n) this.scene.remove(this.slots.pop()!);
  }

  get poolSize(): number {
    return this.slots.length;
  }

  /** Map lights currently drawn by a slot (tests / debug). */
  activeLamps = 0;

  /** Before each render: give the pool's slots to the lights that can matter in this view. */
  private assign(camera: THREE.Camera): void {
    this.frustum.setFromProjectionMatrix(this.pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cam = camera.position;
    const ranked = this.ranked;
    ranked.length = 0;
    for (const l of this.lamps) {
      if (l.intensity < 1e-3 || !this.frustum.intersectsSphere(l.sphere)) continue;
      l.score = cam.distanceTo(l.sphere.center) - l.sphere.radius;
      ranked.push(l);
    }
    ranked.sort((a, b) => a.score - b.score);
    const k = this.slots.length;
    this.activeLamps = Math.min(k, ranked.length);
    for (let i = 0; i < k; i++) {
      const slot = this.slots[i]!;
      const l = ranked[i];
      if (!l) {
        slot.intensity = 0;
        continue;
      }
      let fade = 1;
      // The last slot fades as the first dropped light catches up with it, so swaps happen at zero.
      if (i === k - 1 && ranked.length > k) fade = THREE.MathUtils.smoothstep(ranked[k]!.score - l.score, 0, POOL_FADE);
      slot.intensity = l.intensity * fade;
      slot.color.copy(l.color);
      slot.distance = l.sphere.radius;
      slot.position.copy(l.sphere.center);
      slot.updateMatrix();
      slot.updateMatrixWorld();
    }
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
