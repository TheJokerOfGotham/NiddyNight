import * as THREE from "three";

/**
 * The weather, shared by everything that shows it: the sky (sky.ts), the rain (Rain.ts), wet ground
 * (detailTextures.ts) and ground mist (heightFog.ts). All of it is a function of the server tick, so
 * every client, at every quality level, has the same night at the same moment without any network state.
 */

/** Slow swell behind the showers, about -1..1. */
function front(seconds: number): number {
  return Math.sin(seconds / 97) * 0.6 + Math.sin(seconds / 41 + 1.3) * 0.4;
}

function rainAt(seconds: number): number {
  return THREE.MathUtils.clamp((front(seconds) - 0.05) * 1.4, 0, 1);
}

/** Showers that come and go (0..1), identical for every client at the same server tick. */
export function rainIntensity(tick: number): number {
  return rainAt(tick / 60);
}

/** How far the sky has clouded over (0..1): it thickens before the first drops and opens after the last. */
export function overcast(tick: number): number {
  return THREE.MathUtils.smoothstep(front(tick / 60), -0.4, 0.3);
}

/** Drying looks back this many steps of this many seconds. */
const DRY_STEPS = 16, DRY_STEP = 7;

/** How wet the ground is (0..1): soaked soon after rain sets in, dry about two minutes after it ends. */
export function wetness(tick: number): number {
  let wet = 0;
  for (let k = 0; k < DRY_STEPS; k++) wet = Math.max(wet, Math.min(1, rainAt(tick / 60 - k * DRY_STEP) * 2) * (1 - k / DRY_STEPS));
  return wet;
}

/** One tile of the mist's noise (m), and how fast it drifts (m/s, x and z: with the wind). */
export const MIST_TILE = 46;
const MIST_DRIFT = [0.28, 0.21] as const;
/** Radians per second the clouds turn about the zenith. */
const CLOUD_TURN = 0.0012;

/** Shared uniforms. `air` is a plain object on purpose: three.js copies uniform values per material, except plain objects. */
export const weather = {
  overcast: { value: 0 },
  /** Cosine and sine of the clouds' slow turn. */
  turn: { value: new THREE.Vector2(1, 0) },
  /** Lightning, 0 when there is none. */
  flash: { value: 0 },
  moon: { value: new THREE.Vector3(0, 1, 0) },
  /** x, y: the mist's drift (in tiles); z: wetness; w: how thick the mist gets (0..1). */
  air: { value: { x: 0, y: 0, z: 0, w: 0 } },
  /** Height of the highest thing above each spot, openness, and noise (Mist.ts). */
  airMap: { value: null as THREE.DataTexture | null },
};

/** Mist with dry ground, and how much more there is over wet ground. */
const MIST = 0.36, MIST_WET = 0.06;

/**
 * Moves the weather to a server tick. `still`: a clear, dry night with everything standing still
 * (tests that compare pictures).
 */
export function updateWeather(tick: number, flash: number, still: boolean): void {
  const t = tick / 60, air = weather.air.value;
  weather.overcast.value = still ? 0 : overcast(tick);
  weather.flash.value = still ? 0 : flash;
  const turn = still ? 0 : (t * CLOUD_TURN) % (2 * Math.PI);
  weather.turn.value.set(Math.cos(turn), Math.sin(turn));
  air.x = still ? 0 : -((t * MIST_DRIFT[0]) / MIST_TILE) % 1;
  air.y = still ? 0 : -((t * MIST_DRIFT[1]) / MIST_TILE) % 1;
  air.z = still ? 0 : wetness(tick);
  mist = MIST + MIST_WET * air.z;
}

let mist = 0;

/** The mist belongs to the farm: it is there only while the farm is drawn (the character lineup is another scene with the same materials). */
export function showMist(on: boolean): void {
  weather.air.value.w = on ? mist : 0;
}
