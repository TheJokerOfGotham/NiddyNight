import { type MapShape } from "@niddynight/shared";

/**
 * Procedural kits for decorative GLB assets (Milestone 7). `npm run assets`
 * exports them to client/public/assets/; the client loads the files lazily and
 * rebuilds from these same kits if a file can't be loaded. Decorative only:
 * no collision, never a prop, outside or above the play space.
 */
const WOOD = 0x5a4028, IRON = 0x3b3936, RUST = 0x6b4128, VANE = 0x2a2624;

const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, rot?: [number, number, number]): MapShape =>
  ({ kind: "box", pos: [x, y, z], size: [w, h, d], color, ...(rot ? { rot } : {}) });

/** An old wind pump: a four-legged lattice tower with a platform and a tail vane (the rotor is separate). */
export function windpumpTower(): MapShape[] {
  const out: MapShape[] = [];
  const H = 9, spread = 1.3, top = 0.35;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    const lean = Math.atan((spread - top) / H);
    out.push(box((sx * (spread + top)) / 2, H / 2, (sz * (spread + top)) / 2, 0.12, H + 0.2, 0.12, IRON, [sz * lean, 0, -sx * lean]));
  }
  for (let i = 1; i <= 4; i++) {
    const y = (H * i) / 5, w = spread - ((spread - top) * i) / 5;
    out.push(box(0, y, w, w * 2, 0.06, 0.06, IRON), box(0, y, -w, w * 2, 0.06, 0.06, IRON), box(w, y, 0, 0.06, 0.06, w * 2, IRON), box(-w, y, 0, 0.06, 0.06, w * 2, IRON));
  }
  out.push(box(0, H + 0.1, 0, 1.0, 0.08, 1.0, WOOD)); // platform
  out.push(box(0, H + 0.5, 0, 0.3, 0.6, 0.5, RUST)); // gearbox
  out.push(box(0, H + 0.55, 1.2, 0.04, 0.05, 1.8, IRON), box(0, H + 0.65, 2.1, 0.03, 0.7, 0.9, RUST)); // tail
  return out;
}

/** The rotor: a hub and 12 blades in the local XY plane (it turns about +Z). */
export function windpumpRotor(): MapShape[] {
  const out: MapShape[] = [box(0, 0, 0, 0.3, 0.3, 0.25, IRON)];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    out.push(box(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0, 1.2, 0.22, 0.02, RUST, [0, 0.35, a]));
  }
  return out;
}

/** A rooster weather vane for the barn ridge (local origin at its base). */
export function weathervane(): MapShape[] {
  return [
    box(0, 0.45, 0, 0.04, 0.9, 0.04, VANE),
    box(0, 0.62, 0, 0.9, 0.03, 0.03, VANE), box(0, 0.62, 0, 0.03, 0.03, 0.9, VANE), // compass arms
    box(0, 1.0, 0, 0.9, 0.05, 0.04, VANE), box(0.5, 1.0, 0, 0.12, 0.14, 0.02, VANE), // arrow + head
    box(-0.42, 1.0, 0, 0.12, 0.26, 0.02, VANE), // tail fin
    box(0.02, 1.28, 0, 0.42, 0.26, 0.03, VANE), box(0.2, 1.47, 0, 0.13, 0.16, 0.03, VANE), // rooster body + head
    box(-0.2, 1.43, 0, 0.12, 0.3, 0.03, VANE, [0, 0, 0.4]), box(0.27, 1.56, 0, 0.05, 0.06, 0.03, VANE), // tail + comb
  ];
}

export const KITS = {
  "environment/windpump.glb": { tower: windpumpTower, rotor: windpumpRotor },
  "environment/weathervane.glb": { vane: weathervane },
} as const;
