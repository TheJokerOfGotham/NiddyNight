/**
 * Builds the GLB assets in client/public/assets/ from our procedural kits:
 *   npm run assets
 * Deterministic: same kits, same bytes. Every asset is original to this
 * project (see docs/ASSETS.md).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildShapesGeometry } from "../client/src/world/staticGeometry.js";
import { KITS } from "../client/src/assets/kits.js";
import { writeGlb } from "./glb.js";

const OUT = join(import.meta.dirname, "..", "client", "public", "assets");
for (const [path, parts] of Object.entries(KITS)) {
  const nodes = Object.entries(parts).map(([name, kit]) => ({ name, geometry: buildShapesGeometry((kit as () => never)()) }));
  const glb = writeGlb(nodes);
  const file = join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, glb);
  console.log(`${path}: ${nodes.map((n) => `${n.name} ${n.geometry.attributes.position!.count / 3} tris`).join(", ")}, ${(glb.length / 1024).toFixed(1)} KB`);
}
