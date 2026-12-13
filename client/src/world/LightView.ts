import * as THREE from "three";
import type { MapDefinition, NetLightGroup } from "@niddynight/shared";

/**
 * Emissive level of a switched-off group's lamps and windows (dark, but the
 * fittings stay visible). Linear colour: 0.025 shows as about 15% on screen.
 */
const OFF_LEVEL = 0.025;
/** Fade between on and off (1/s). */
const FADE_RATE = 9;

interface Group {
  lights: Array<{ light: THREE.PointLight; base: number }>;
  material: THREE.MeshBasicMaterial | null;
  level: number;
}

/**
 * Switchable light groups and weather flashes. Point lights are never added or
 * removed (that would recompile every shader); switching sets their intensity.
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
  /** Optional per-group extra flicker (client only, e.g. while the tractor runs). */

  constructor(
    scene: THREE.Scene,
    map: MapDefinition,
    groupGeometry: Map<string, THREE.BufferGeometry>,
    private readonly hemi: THREE.HemisphereLight,
  ) {
    this.hemiBase = hemi.intensity;
    this.bolt.position.set(30, 60, -40);
    scene.add(this.bolt, this.bolt.target);
    const names = map.interactives.lightGroups;
    this.groups = names.map(() => ({ lights: [], material: null, level: 1 }));
    for (const l of map.lights) {
      const light = new THREE.PointLight(l.color, l.intensity, l.distance, 1.6);
      light.position.set(...l.pos);
      scene.add(light);
      const g = l.group ? names.indexOf(l.group) : -1;
      if (g >= 0) this.groups[g]!.lights.push({ light, base: l.intensity });
    }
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
      else if (s && s.on && ambientFlicker(tick, i)) target = 0.35;
      // Fade a little (switching off), but flicker hard.
      g.level = s && tick < s.flickerUntil ? target : g.level + (target - g.level) * Math.min(1, dt * FADE_RATE);
      for (const l of g.lights) l.light.intensity = l.base * g.level;
      if (g.material) g.material.color.setScalar(OFF_LEVEL + (1 - OFF_LEVEL) * g.level);
    });
    // Lightning: two quick flashes.
    this.flashT += dt;
    const t = this.flashT;
    const pulse = t < 0.09 ? 1 : t > 0.18 && t < 0.27 ? 0.7 : 0;
    this.hemi.intensity = this.hemiBase * (1 + pulse * (1.4 + (this.flashSeed % 5) * 0.12));
    this.bolt.intensity = pulse * 2.2;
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

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 10000) / 10000;
}
