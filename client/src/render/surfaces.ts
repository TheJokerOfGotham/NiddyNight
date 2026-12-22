import type { MapShape } from "@niddynight/shared";
import type { Surface } from "./detailTextures.js";

/**
 * Which detail pattern a map shape gets (Milestone 7). The map data stays as
 * it was (colours from the shared palette): the surface is inferred from the
 * colour, unless a shape names one explicitly (`detail`). Props get the same
 * mapping through the same builder, so a copy is textured exactly like its
 * original.
 */
const BY_COLOR: Record<number, Surface> = {
  0x2f4a2a: "grass", 0x4a3a2c: "soil", 0x5d5a55: "stone", 0x4b4640: "stone",
  0x7a5a3a: "planks", 0x5a4028: "planks", 0x6b4c32: "planks", 0xd8cfc0: "planks",
  0x8d7d6a: "siding", 0x6e6153: "siding",
  0x3d3434: "shingles", 0x4a3e3a: "corrugated", 0x7e2f26: "boards",
  0x8a7f6a: "wallpaper", 0x9aa3a6: "tile",
  0x5b4a6e: "fabric", 0x7a3a34: "fabric", 0xb9b2a4: "fabric", 0x9a8462: "fabric", 0xd9c9a0: "fabric", 0x6b5a3a: "fabric",
  0x6c7378: "metal", 0x7b4a2e: "metal", 0x8a3a24: "metal", 0x3b3936: "metal", 0x4a6a86: "metal", 0x4f6b4a: "metal", 0x2a2624: "metal",
  0xc9a245: "hay", 0x8c8a3a: "hay",
  0x8a6c4a: "bark", 0x6e4a2c: "boards",
  0x77746e: "concrete", 0x9a5236: "concrete",
  0xa39a8a: "boards", 0x6e4634: "corrugated",
  0x8f9294: "corrugated", 0x3e6a34: "fabric", 0xa49c8e: "planks",
};

export function surfaceOf(shape: MapShape): Surface {
  const explicit = shape.detail as Surface | undefined;
  if (explicit) return explicit;
  if (shape.emissive) return "flat";
  return BY_COLOR[shape.color] ?? "flat";
}
