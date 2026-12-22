import * as THREE from "three";
import type { BoxShape, DecorDefinition } from "@niddynight/shared";
import type { Surface } from "../render/detailTextures.js";
import type { Builder } from "./staticGeometry.js";
import { hash, shade } from "./shading.js";

/** Max ground cell size; ground tops are subdivided for colour variation and dirt paths. */
const GROUND_CELL = 2;
const DIRT = new THREE.Color(0x5a4630);

/**
 * Ground top: subdivided into <= 2 m cells, each triangle coloured by position (grass variation +
 * dirt paths). Same plane as the flat face it replaces, just more vertices.
 */
export function addGroundTop(
  b: Builder, shape: BoxShape, P: (x: number, y: number, z: number) => THREE.Vector3, center: THREE.Vector3, top: THREE.Color,
  decor: DecorDefinition,
): void {
  const [sx, sy, sz] = shape.size.map((s) => s / 2) as [number, number, number];
  const nx = Math.max(1, Math.ceil((sx * 2) / GROUND_CELL));
  const nz = Math.max(1, Math.ceil((sz * 2) / GROUND_CELL));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = -sx + (2 * sx * i) / nx, x1 = -sx + (2 * sx * (i + 1)) / nx;
      const z0 = -sz + (2 * sz * j) / nz, z1 = -sz + (2 * sz * (j + 1)) / nz;
      const a = P(x0, sy, z0), bb = P(x1, sy, z0), c = P(x1, sy, z1), d = P(x0, sy, z1);
      const g1 = groundColor(top, (a.x + bb.x + c.x) / 3, (a.z + bb.z + c.z) / 3, decor);
      const g2 = groundColor(top, (a.x + c.x + d.x) / 3, (a.z + c.z + d.z) / 3, decor);
      b.tri(a, bb, c, g1, center, groundSurface(g1, top));
      b.tri(a, c, d, g2, center, groundSurface(g2, top));
    }
  }
}

function groundColor(grass: THREE.Color, x: number, z: number, decor: DecorDefinition): THREE.Color {
  const patch = decor.groundPatches.find((p) => x > p.rect.minX && x < p.rect.maxX && z > p.rect.minZ && z < p.rect.maxZ);
  if (patch) return shade(new THREE.Color(patch.color), hash(x, z), 0.08);
  const c = shade(grass, hash(x, z), 0.09);
  let dirt = 0;
  for (const path of decor.dirtPaths) {
    for (let i = 0; i < path.points.length - 1; i++) {
      const [ax, az] = path.points[i]!, [bx, bz] = path.points[i + 1]!;
      const d = distToSegment(x, z, ax, az, bx, bz);
      dirt = Math.max(dirt, 1 - THREE.MathUtils.smoothstep(d, path.halfWidth * 0.6, path.halfWidth * 1.4));
    }
  }
  return dirt > 0 ? c.lerp(shade(DIRT, hash(z, x), 0.1), dirt) : c;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Grass texture where the ground is green, soil where paths and patches made it brown. */
function groundSurface(c: THREE.Color, grass: THREE.Color): Surface {
  return c.g > c.r * 1.05 && Math.abs(c.g - grass.g) < 0.12 ? "grass" : "soil";
}
