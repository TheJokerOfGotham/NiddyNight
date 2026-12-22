import { block, box, cylinder, place, wall } from "../builders.js";
import { C, crate, hayBale, pallet, tractor } from "../furniture.js";
import type { MapLight, MapShape } from "../types.js";
import { skinnedAt } from "./objectives.js";

/** Silo yard, x 16..42, z -46..-22: two silos, machinery, a lean-to shed and outdoor storage. */
export function buildSiloArea(): { shapes: MapShape[]; lights: MapLight[] } {
  const out: MapShape[] = [];

  // Silos (N-gon prisms; colliders use the same polygon).
  out.push(...skinnedAt("silo_big", [32, 0, -36], 0, [cylinder(32, 0.2, -36, 3.9, 0.4, C.concrete, { segments: 16 })]));
  out.push(...skinnedAt("silo_big", [32, 0, -36], 0, [cylinder(32, 0.4 + 6.5, -36, 3.5, 13, C.silo, { segments: 16 })]));
  out.push(...skinnedAt("silo_big", [32, 0, -36], 0, [cylinder(32, 13.4 + 1.2, -36, 3.8, 2.4, C.metal, { segments: 16, radiusTop: 0 })]));
  out.push(...skinnedAt("silo_small", [37.5, 0, -27.5], 0, [cylinder(37.5, 4.5, -27.5, 2.2, 9, C.silo, { segments: 12 })]));
  out.push(...skinnedAt("silo_small", [37.5, 0, -27.5], 0, [cylinder(37.5, 9 + 0.8, -27.5, 2.4, 1.6, C.metal, { segments: 12, radiusTop: 0 })]));
  // Ladder cage on the big silo (visual).
  out.push(...skinnedAt("silo_big", [32, 0, -36], 0, [block(35.5, 0.4, -36.4, 35.65, 12.5, -35.6, C.dark, { collide: false })]));

  // Grain auger leaning on the big silo: a pipe in the x-y plane.
  const lowX = 25.6, lowY = 0.4, highX = 28.4, highY = 12.4;
  const len = Math.hypot(highX - lowX, highY - lowY);
  out.push(...skinnedAt("grain_auger", [27, 0, -36], 0, [cylinder((lowX + highX) / 2, (lowY + highY) / 2, -36, 0.2, len, C.rust, {
    segments: 8, rot: [0, 0, -Math.atan2(highX - lowX, highY - lowY)],
  }), block(25.0, 0, -36.4, 26.2, 0.6, -35.6, C.rust)])); // and its hopper

  // Lean-to shed, open to the north-east.
  out.push(...wall("x", -46, 17, 25, 0, 3.1, 0.2, C.plankDark));
  out.push(...wall("z", 17, -46, -42.5, 0, 2.7, 0.2, C.plankDark));
  out.push(...wall("z", 25, -46, -42.5, 0, 2.7, 0.2, C.plankDark));
  out.push({ kind: "box", pos: [21, 3.0, -44.2], size: [8.6, 0.15, 4.4], rot: [0.11, 0, 0], color: C.roof });
  out.push(...place(pallet(), 18.5, 0, -44.8), ...place(crate(1.0), 18.5, 0.16, -44.8), ...place(crate(0.8), 18.5, 1.16, -44.8, 0.4));
  out.push(...place(pallet(), 20.2, 0, -44.8), ...place(crate(1.0), 20.2, 0.16, -44.8, 0.1));

  // Fuel tank on stands.
  out.push(...skinnedAt("fuel_tank", [24, 0, -40.2], 0, [block(22.4, 0, -40.9, 22.7, 0.7, -39.5, C.metal), block(25.3, 0, -40.9, 25.6, 0.7, -39.5, C.metal)]));
  out.push(...skinnedAt("fuel_tank", [24, 0, -40.2], 0, [cylinder(24, 1.55, -40.2, 0.9, 4.2, C.metal, { segments: 12, rot: [0, 0, Math.PI / 2] })]));

  // Old tractor and a plough.
  out.push(...place(tractor(), 21, 0, -30, 0.5));
  out.push(...skinnedAt("plough", [19.4, 0, -34.2], 0, [block(18.2, 0, -34.6, 20.6, 0.5, -33.8, C.rust), block(18.6, 0.5, -34.5, 18.8, 1.1, -33.9, C.rust)]));

  // Outdoor storage: pallets of crates, hay, barrels, water trough.
  out.push(...place(pallet(), 36.5, 0, -43), ...place(crate(1.0), 36.5, 0.16, -43), ...place(crate(1.0), 36.5, 1.16, -43, 0.3));
  out.push(...place(pallet(), 38.2, 0, -43), ...place(crate(1.0), 38.2, 0.16, -43, -0.2));
  out.push(...place(hayBale(), 40, 0, -38, Math.PI / 2), ...place(hayBale(), 40, 0, -35.8, Math.PI / 2), ...place(hayBale(), 40, 1, -36.9, Math.PI / 2));
  out.push(...skinnedAt("trough", [28, 0, -24.8], 0, [block(26.5, 0, -25.2, 29.5, 0.6, -24.4, C.metal)]));

  // Floodlight on a pole.
  out.push(cylinder(26, 3.6, -28, 0.12, 7.2, C.dark, { segments: 6 }));
  out.push(box(26.3, 7.0, -28.3, 0.5, 0.35, 0.3, C.bulbCold, { emissive: true, collide: false, lightGroup: "silo" }));

  // A bare bulb under the lean-to shed roof.
  out.push(box(21, 2.75, -44.3, 0.1, 0.14, 0.1, C.lampWarm, { emissive: true, collide: false, lightGroup: "silo" }), box(21, 2.88, -44.3, 0.02, 0.14, 0.02, C.dark, { collide: false }));
  const lights: MapLight[] = [
    { pos: [26.6, 6.6, -28.8], color: 0xcfe0ff, intensity: 30, distance: 24, group: "silo" },
    { pos: [21, 2.5, -44.2], color: 0xffb466, intensity: 4, distance: 7, group: "silo" },
  ];
  return { shapes: out, lights };
}
