import { block, box, cylinder, place } from "../builders.js";
import { C, crate, fenceSegment } from "../furniture.js";
import type { MapShape } from "../types.js";
import { DOG } from "../../dog.js";
import { BOUNDS } from "./layout.js";
import { escapeFenceGaps, skinnedAt } from "./objectives.js";

/** The farm dog's kennel: plank box on a sill, pitched roof, open toward -z, a water bowl beside it. */
function kennel(x: number, z: number): MapShape[] {
  const wood = C.plank, dark = C.plankDark;
  return [
    block(x - 0.75, 0, z - 0.8, x + 0.75, 0.1, z + 0.8, dark),
    block(x - 0.75, 0.1, z - 0.75, x - 0.65, 0.95, z + 0.75, wood), block(x + 0.65, 0.1, z - 0.75, x + 0.75, 0.95, z + 0.75, wood),
    block(x - 0.65, 0.1, z + 0.65, x + 0.65, 0.95, z + 0.75, wood),
    // Front: a doorway a dog wide, and the gables.
    block(x - 0.65, 0.1, z - 0.75, x - 0.32, 0.95, z - 0.65, wood), block(x + 0.32, 0.1, z - 0.75, x + 0.65, 0.95, z - 0.65, wood),
    block(x - 0.32, 0.8, z - 0.75, x + 0.32, 0.95, z - 0.65, wood),
    ...[-0.7, 0.7].flatMap((dz) => [box(x, 1.05, z + dz, 1.1, 0.2, 0.08, wood), box(x, 1.23, z + dz, 0.6, 0.18, 0.08, wood)]),
    box(x - 0.45, 1.15, z, 1.12, 0.07, 1.8, C.roof, { rot: [0, 0, 0.55] }), box(x + 0.45, 1.15, z, 1.12, 0.07, 1.8, C.roof, { rot: [0, 0, -0.55] }),
    box(x, 0.13, z, 1.2, 0.06, 1.2, C.bedding, { collide: false }),
    cylinder(x + 1.15, 0.06, z - 0.6, 0.17, 0.12, C.metal, { segments: 9, radiusTop: 0.2, collide: false, detail: "metal" }),
    cylinder(x + 1.15, 0.115, z - 0.6, 0.15, 0.02, 0x2b3a44, { segments: 9, collide: false }),
  ];
}

/** Yard props, backyard, and the decorative perimeter fence. */
export function buildYard(): MapShape[] {
  const out: MapShape[] = [];

  // Stone well, north-west of the yard.
  out.push(...skinnedAt("well", [-6, 0, -17], 0, [cylinder(-6, 0.45, -17, 0.95, 0.9, C.stone, { segments: 10 })]));
  out.push(...skinnedAt("well", [-6, 0, -17], 0, [block(-7.0, 0.9, -17.1, -6.85, 2.4, -16.9, C.plankDark), block(-5.15, 0.9, -17.1, -5.0, 2.4, -16.9, C.plankDark)]));
  out.push(...skinnedAt("well", [-6, 0, -17], 0, [{ kind: "box", pos: [-6, 2.5, -17], size: [2.4, 0.1, 1.4], rot: [0, 0, 0], color: C.roof }]));

  // (The old pickup by the backyard is drivable: drawn and simulated as a movable object, see physics/truck.ts.)

  // Woodpile against the farmhouse east side.
  out.push(...skinnedAt("woodpile", [-7.2, 0, 11], 0, [block(-7.6, 0, 9.5, -6.8, 1.0, 12.5, C.plankDark)]));

  // Backyard: outhouse, clothesline, garden beds.
  out.push(...skinnedAt("outhouse", [-12.5, 0, 20], 0, [block(-13.2, 0, 19.3, -11.8, 2.3, 20.7, C.plankDark), block(-13.3, 2.3, 19.2, -11.7, 2.45, 20.8, C.roof)]));
  for (const x of [-22, -17]) out.push(cylinder(x, 1.1, 19.5, 0.06, 2.2, C.plankDark, { segments: 6 }));
  out.push(box(-19.5, 2.1, 19.5, 5, 0.02, 0.02, C.trim, { collide: false }));
  out.push(box(-20.5, 1.5, 19.5, 0.9, 1.1, 0.04, C.bedding, { collide: false }));
  for (const z of [18.5, 20.5]) out.push(block(-29, 0, z, -25, 0.3, z + 1.2, C.earth));

  // Crates and barrels along the barn's south side.
  out.push(...place(crate(1.0), 11, 0, 5.4, 0.2), ...place(crate(0.8), 12.2, 0, 5.3, -0.1));

  // Paddock fence south of the barn (open to the east, so it is not a sealed pocket).
  out.push(...place(fenceSegment(14), 16, 0, 9.5));
  out.push(...place(fenceSegment(5), 9, 0, 7, Math.PI / 2));

  out.push(...kennel(DOG.kennel.x, DOG.kennel.z));

  // Decorative perimeter fence (collision comes from the invisible boundary walls), with gaps for the escape doors.
  const b = BOUNDS;
  const gaps = escapeFenceGaps();
  const fence = (pieces: MapShape[]) => pieces.map((p) => ({ ...p, collide: false }));
  /** Fence runs along one side, from..to, skipping the gate gaps on that line. */
  const run = (axis: "x" | "z", at: number, line: number, from: number, to: number) => {
    const cuts = gaps.filter((g) => g.axis === axis && Math.abs(g.at - line) < 1).sort((a, c) => a.from - c.from);
    let s0 = from;
    const spans: Array<[number, number]> = [];
    for (const g of cuts) {
      if (g.from > s0) spans.push([s0, g.from]);
      s0 = Math.max(s0, g.to);
    }
    if (to > s0) spans.push([s0, to]);
    for (const [a0, a1] of spans) {
      for (let u = a0; u < a1 - 0.5; u += 10) {
        const len = Math.min(10, a1 - u);
        out.push(...fence(axis === "x" ? place(fenceSegment(len), u + len / 2, 0, at) : place(fenceSegment(len), at, 0, u + len / 2, Math.PI / 2)));
      }
    }
  };
  run("x", b.minZ + 0.3, b.minZ, b.minX, b.maxX);
  run("x", b.maxZ - 0.3, b.maxZ, b.minX, b.maxX);
  run("z", b.minX + 0.3, b.minX, b.minZ, b.maxZ);
  run("z", b.maxX - 0.3, b.maxX, b.minZ, b.maxZ);
  return out;
}
