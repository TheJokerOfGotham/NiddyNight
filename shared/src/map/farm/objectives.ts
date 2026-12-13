import { block, box, cylinder } from "../builders.js";
import { C } from "../furniture.js";
import { rect } from "../geometry.js";
import type { MapShape, RoundSites } from "../types.js";
import { CELLAR, HOUSE } from "./layout.js";

/**
 * Round sites on the farm: four survivor objective stations, the hunter's
 * holding cage in the barn, and the escape gate on the east boundary.
 *
 *   station           where                         task
 *   fuse box          farmhouse kitchen, east wall  restore the power
 *   generator         barn, by the workbench        repair the generator
 *   auger controls    silo yard machinery           restart the grain auger
 *   pump valve        root cellar, room 1           drain the flooded cellar
 *
 * Each station has a stand point (survivors must be within range of it,
 * horizontally, at its floor level) and a panel point the player's eye must
 * see. Geometry is ordinary static map shapes (solid, rendered and collided
 * like everything else); state lamps are drawn by the client.
 */
const F = HOUSE.floorY, CF = CELLAR.floorY;

export const ROUND_SITES: RoundSites = {
  objectives: [
    { id: "fuse_box", name: "Fuse box", task: "Restore the farmhouse power", stand: [-8.9, F, 9.2], point: [-8.27, F + 1.3, 9.2], lamp: [-8.27, F + 1.72, 9.2] },
    { id: "generator", name: "Generator", task: "Repair the barn generator", stand: [23.3, 0, -11.2], point: [24.08, 0.55, -11.2], lamp: [24.6, 0.95, -11.2] },
    { id: "auger", name: "Auger controls", task: "Restart the grain auger", stand: [24.4, 0, -33.4], point: [24.4, 1.0, -34.03], lamp: [24.4, 1.42, -34.2] },
    { id: "pump", name: "Pump valve", task: "Drain the flooded cellar", stand: [-27.8, CF, -5.0], point: [-27.25, CF + 1.2, -5.0], lamp: [-27.08, CF + 1.75, -5.0] },
  ],
  holding: {
    /** Inside of the cage (x 13.0..16.0, z -4.2..-1.2). */
    area: rect(13.08, 15.92, -4.12, -1.28),
    lock: { stand: [12.2, 0, -2.7], point: [12.93, 1.1, -2.7] },
    /** Where captured survivors are held (feet positions). */
    slots: [[13.8, 0, -3.4], [15.2, 0, -3.4], [13.8, 0, -2.0], [15.2, 0, -2.0], [14.5, 0, -2.7]],
    /** Released survivors appear near here (the free-spot search picks a clear place). */
    release: [11.6, 0, -2.7],
    lamp: [12.93, 1.45, -2.7],
  },
  escape: {
    /** Stand here, with the gate open, to escape. */
    zone: rect(41.6, 44, -6.0, -2.0),
    /** Gate leaves (client-animated): hinge points and closed length along Z. */
    hinges: [[43.8, 0, -6.15], [43.8, 0, -1.85]],
    leafLength: 2.15,
    lamp: [43.8, 2.35, -6.3],
  },
};

/** Static geometry of the sites (solid, part of the merged map mesh). */
export function buildRoundSites(): MapShape[] {
  const out: MapShape[] = [];
  // Kitchen fuse box on the east wall.
  out.push(box(-8.2, F + 1.3, 9.2, 0.14, 0.6, 0.45, C.metal), box(-8.29, F + 1.18, 9.2, 0.04, 0.18, 0.06, C.dark, { collide: false }));
  // Barn generator: engine block, exhaust, fuel tank.
  out.push(box(24.6, 0.4, -11.2, 1.0, 0.8, 0.7, 0x3d5a3a), cylinder(24.85, 1.05, -11.0, 0.05, 0.5, C.dark, { segments: 6 }), box(24.6, 0.86, -11.35, 0.6, 0.12, 0.3, C.rust));
  // Silo yard auger control panel on a post.
  out.push(box(24.4, 0.65, -34.2, 0.5, 1.3, 0.3, C.metal), box(24.4, 1.0, -34.06, 0.36, 0.3, 0.02, C.dark, { collide: false }));
  // Cellar pump: pipe up the wall and a valve wheel.
  out.push(block(-27.12, CF, -5.48, -27.0, CF + 2.3, -5.36, C.rust), cylinder(-27.17, CF + 1.2, -5.0, 0.22, 0.06, C.rust, { segments: 10, rot: [0, 0, Math.PI / 2] }));

  // Holding cage in the barn: bars every 0.4 m on four sides, a frame and a roof.
  const x0 = 13.0, x1 = 16.0, z0 = -4.2, z1 = -1.2, H = 2.4, bar = 0.07;
  const bars = (ax: "x" | "z", at: number, from: number, to: number) => {
    const n = Math.round((to - from) / 0.4);
    for (let i = 0; i <= n; i++) {
      const u = from + ((to - from) * i) / n;
      out.push(ax === "x" ? box(u, H / 2, at, bar, H, bar, C.hoop) : box(at, H / 2, u, bar, H, bar, C.hoop));
    }
  };
  bars("x", z0, x0, x1);
  bars("x", z1, x0, x1);
  bars("z", x0, z0 + 0.4, z1 - 0.4);
  bars("z", x1, z0 + 0.4, z1 - 0.4);
  out.push(block(x0 - 0.05, H, z0 - 0.05, x1 + 0.05, H + 0.1, z1 + 0.05, C.plankDark)); // roof
  out.push(block(x0 - 0.05, 0, z0 - 0.05, x1 + 0.05, 0.08, z1 + 0.05, C.plankDark, { collide: false })); // floor boards
  out.push(box(12.95, 1.1, -2.7, 0.1, 0.3, 0.3, C.metal)); // lock box (rescue here)

  // Escape gate posts on the east boundary (the leaves are animated by the client).
  out.push(box(43.8, 1.1, -6.3, 0.3, 2.2, 0.3, C.plankDark), box(43.8, 1.1, -1.7, 0.3, 2.2, 0.3, C.plankDark));
  out.push(box(43.8, 2.3, -4.0, 0.12, 0.25, 4.9, C.plankDark, { collide: false })); // crossbar
  return out;
}
