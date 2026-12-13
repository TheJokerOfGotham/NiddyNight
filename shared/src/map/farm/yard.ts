import { block, box, cylinder, place } from "../builders.js";
import { C, crate, fenceSegment } from "../furniture.js";
import type { MapShape } from "../types.js";
import { BOUNDS } from "./layout.js";
import { escapeFenceGaps } from "./objectives.js";

/** Yard props, backyard, and the decorative perimeter fence. */
export function buildYard(): MapShape[] {
  const out: MapShape[] = [];

  // Stone well, north-west of the yard.
  out.push(cylinder(-6, 0.45, -17, 0.95, 0.9, C.stone, { segments: 10 }));
  out.push(block(-7.0, 0.9, -17.1, -6.85, 2.4, -16.9, C.plankDark), block(-5.15, 0.9, -17.1, -5.0, 2.4, -16.9, C.plankDark));
  out.push({ kind: "box", pos: [-6, 2.5, -17], size: [2.4, 0.1, 1.4], rot: [0, 0, 0], color: C.roof });

  // Old pickup truck by the backyard.
  const truck: MapShape[] = [
    box(0, 0.75, 0, 1.9, 0.7, 4.6, 0x3e5560),
    box(0, 1.45, 0.4, 1.8, 0.75, 1.5, 0x3e5560),
    box(0, 0.95, -1.35, 1.8, 0.3, 1.8, C.plankDark, { collide: false }),
    ...[-1.5, 1.4].flatMap((z) => [-0.95, 0.95].map((x) => cylinder(x, 0.4, z, 0.4, 0.3, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] }))),
  ];
  out.push(...place(truck, -3.5, 0, 17.5, 0.25));

  // Woodpile against the farmhouse east side.
  out.push(block(-7.6, 0, 9.5, -6.8, 1.0, 12.5, C.plankDark));

  // Backyard: outhouse, clothesline, garden beds.
  out.push(block(-13.2, 0, 19.3, -11.8, 2.3, 20.7, C.plankDark), block(-13.3, 2.3, 19.2, -11.7, 2.45, 20.8, C.roof));
  for (const x of [-22, -17]) out.push(cylinder(x, 1.1, 19.5, 0.06, 2.2, C.plankDark, { segments: 6 }));
  out.push(box(-19.5, 2.1, 19.5, 5, 0.02, 0.02, C.trim, { collide: false }));
  out.push(box(-20.5, 1.5, 19.5, 0.9, 1.1, 0.04, C.bedding, { collide: false }));
  for (const z of [18.5, 20.5]) out.push(block(-29, 0, z, -25, 0.3, z + 1.2, C.earth));

  // Crates and barrels along the barn's south side.
  out.push(...place(crate(1.0), 11, 0, 5.4, 0.2), ...place(crate(0.8), 12.2, 0, 5.3, -0.1));

  // Paddock fence south of the barn (open to the east, so it is not a sealed pocket).
  out.push(...place(fenceSegment(14), 16, 0, 9.5));
  out.push(...place(fenceSegment(5), 9, 0, 7, Math.PI / 2));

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
