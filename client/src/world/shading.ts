import * as THREE from "three";

/** Deterministic hash -> [0, 1). Same on every client, so the map looks identical everywhere. */
export function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) {
    h ^= Math.round(v * 1000);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

export function shade(base: THREE.Color, seed: number, amount = 0.07): THREE.Color {
  return base.clone().multiplyScalar(1 + (seed - 0.5) * 2 * amount);
}
