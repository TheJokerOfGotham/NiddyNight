import { block, box, cylinder, place } from "../builders.js";
import { C, crate, fenceSegment } from "../furniture.js";
import type { MapShape } from "../types.js";
import { BOUNDS } from "./layout.js";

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

  // Decorative perimeter fence (collision comes from the invisible boundary walls).
  const b = BOUNDS;
  const fence = (pieces: MapShape[]) => pieces.map((p) => ({ ...p, collide: false }));
  for (let x0 = b.minX; x0 < b.maxX - 0.5; x0 += 10) {
    const len = Math.min(10, b.maxX - x0);
    out.push(...fence(place(fenceSegment(len), x0 + len / 2, 0, b.minZ + 0.3)), ...fence(place(fenceSegment(len), x0 + len / 2, 0, b.maxZ - 0.3)));
  }
  for (let z0 = b.minZ; z0 < b.maxZ - 0.5; z0 += 10) {
    const len = Math.min(10, b.maxZ - z0);
    out.push(...fence(place(fenceSegment(len), b.minX + 0.3, 0, z0 + len / 2, Math.PI / 2)));
    out.push(...fence(place(fenceSegment(len), b.maxX - 0.3, 0, z0 + len / 2, Math.PI / 2)));
  }
  return out;
}
