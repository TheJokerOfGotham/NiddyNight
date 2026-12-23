import * as THREE from "three";
import type { BoxShape, DecorDefinition, Rect } from "@niddynight/shared";
import { SURFACE_TILE, surfaceIndex } from "../render/detailTextures.js";
import type { MapDetail } from "./bake.js";
import type { Builder } from "./staticGeometry.js";
import { hash, shade } from "./shading.js";

/** Ground cells (m): open grass (High has the smaller ones), the scenery outside the fence, the finest ones along the edge of a path (Low, then the others), and in wheel ruts (High). */
const CELL = 2.6, OPEN_CELL = 1.3, FAR_CELL = 8, COARSE_CELL = 1.3, FINE_CELL = 0.65, RUT_CELL = 0.325;
const DIRT = new THREE.Color(0x5f4b36), RUT = new THREE.Color(0x35281d), DUST = new THREE.Color(0x7b6546), MUD = new THREE.Color(0x3a2e24);
const DRY_GRASS = new THREE.Color(0x605e36), DEEP_GRASS = new THREE.Color(0x1f3d2a), EARTH = new THREE.Color(0x352b20);
/** Ploughed earth under the corn: as light as the meadow round it, so nobody stands out more in front of it than before. */
const TILLED = new THREE.Color(0x4f4029), STRAW = new THREE.Color(0x9a8246);

/**
 * Ground top: the same plane as the flat face it replaces (it is the collision), coloured per vertex.
 * Cells are split only where bare earth meets grass, and the vertices there slide along the plane onto
 * the wobbling edge, so paths read as worn, not as triangles. `detail`: how small the cells get.
 */
export function addGroundTop(
  b: Builder, shape: BoxShape, P: (x: number, y: number, z: number) => THREE.Vector3, _center: THREE.Vector3, top: THREE.Color,
  decor: DecorDefinition, detail: MapDetail,
): void {
  const [sx, sy, sz] = shape.size.map((s) => s / 2) as [number, number, number];
  const fine = detail === "fine";
  const cell = shape.collide === false ? FAR_CELL : fine ? OPEN_CELL : CELL;
  const finest = detail === "coarse" ? COARSE_CELL : fine && cell !== FAR_CELL ? RUT_CELL : FINE_CELL;
  const levels = Math.ceil(Math.log2(cell / finest)), L = 1 << levels; // finest steps along one cell
  const nx = Math.max(1, Math.ceil((sx * 2) / cell)), nz = Math.max(1, Math.ceil((sz * 2) / cell));
  const maxI = nx * L, maxJ = nz * L;
  const at = (i: number, j: number) => P(-sx + (2 * sx * i) / maxI, sy, -sz + (2 * sz * j) / maxJ);
  const key = (i: number, j: number) => i * (maxJ + 1) + j;

  // Split cells until the ones holding an edge are fine.
  const leaves: Array<[number, number, number]> = [];
  const corners = new Set<number>();
  const split = (i: number, j: number, step: number) => {
    const mid = at(i + step / 2, j + step / 2), size = (cell * step) / L;
    if (step > 1 && needsDetail(mid.x, mid.z, size, decor, fine)) {
      const h = step / 2;
      split(i, j, h); split(i + h, j, h); split(i, j + h, h); split(i + h, j + h, h);
      return;
    }
    leaves.push([i, j, step]);
    for (const [di, dj] of [[0, 0], [step, 0], [step, step], [0, step]] as const) corners.add(key(i + di, j + dj));
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) split(i * L, j * L, L);

  const cache = new Map<number, GroundVertex>();
  const vertex = (i: number, j: number): GroundVertex => {
    const k = key(i, j);
    let v = cache.get(k);
    if (!v) {
      const p = at(i, j);
      if (i > 0 && j > 0 && i < maxI && j < maxJ) snapToEdge(p, decor);
      cache.set(k, (v = { p, edge: edgeDistance(p.x, p.z, decor), color: groundColor(top, p.x, p.z, decor) }));
    }
    return v;
  };
  for (const [i, j, step] of leaves) {
    // The border, with the corners of finer neighbours, so there are no gaps between cell sizes.
    const ring: GroundVertex[] = [];
    for (let k = 0; k < step; k++) if (corners.has(key(i, j + k))) ring.push(vertex(i, j + k));
    for (let k = 0; k < step; k++) if (corners.has(key(i + k, j + step))) ring.push(vertex(i + k, j + step));
    for (let k = 0; k < step; k++) if (corners.has(key(i + step, j + step - k))) ring.push(vertex(i + step, j + step - k));
    for (let k = 0; k < step; k++) if (corners.has(key(i + step - k, j))) ring.push(vertex(i + step - k, j));
    if (ring.length > 4) {
      const mid = vertex(i + step / 2, j + step / 2);
      ring.forEach((v, k) => tri(b, mid, v, ring[(k + 1) % ring.length]!));
      continue;
    }
    const [v0, v1, v2, v3] = ring as [GroundVertex, GroundVertex, GroundVertex, GroundVertex];
    // The diagonal that runs along the edge of the path rather than across it.
    if (Math.abs(v0.edge) + Math.abs(v2.edge) < Math.abs(v1.edge) + Math.abs(v3.edge)) { tri(b, v0, v1, v2); tri(b, v0, v2, v3); }
    else { tri(b, v1, v2, v3); tri(b, v1, v3, v0); }
  }
}

interface GroundVertex { p: THREE.Vector3; edge: number; color: THREE.Color }

/** One upward triangle with a colour per vertex; soil detail inside the edge, grass outside (the switch lies on the edge). */
function tri(b: Builder, ...v: [GroundVertex, GroundVertex, GroundVertex]): void {
  const surface = v[0].edge + v[1].edge + v[2].edge < 0 ? "soil" : "grass";
  const tile = SURFACE_TILE[surface], layer = surfaceIndex(surface);
  for (const { p, color } of v) {
    b.pos.push(p.x, p.y, p.z);
    b.nrm.push(0, 1, 0);
    b.col.push(color.r, color.g, color.b);
    // Turned against the map's axes and pulled about by a slow noise, so that the repeats never line up in rows.
    const u = p.x * 0.891 + p.z * 0.454 + (noise(p.x / 9, p.z / 9, 7) - 0.5) * 3, v = p.z * 0.891 - p.x * 0.454 + (noise(p.x / 9, p.z / 9, 8) - 0.5) * 3;
    b.uv.push(u / tile, v / tile);
    b.layer.push(layer);
  }
}

/** How bare the ground is, 0 (grass) to 1 (trodden earth). Plants keep off it. */
export function bareness(x: number, z: number, decor: DecorDefinition): number {
  return 1 - THREE.MathUtils.smoothstep(edgeDistance(x, z, decor), -0.3, 0.3);
}

/** Distance to the edge of the corn, negative inside; more than a metre away it may say Infinity. The field is sorted into squares: this is asked for a hundred thousand times. */
const cornSquares = new WeakMap<DecorDefinition, Map<number, Rect[]>>();
const CORN_SQUARE = 4, square = (x: number, z: number) => Math.floor(x / CORN_SQUARE) * 4096 + Math.floor(z / CORN_SQUARE);
function cornDistance(x: number, z: number, decor: DecorDefinition): number {
  let squares = cornSquares.get(decor);
  if (!squares) {
    cornSquares.set(decor, (squares = new Map()));
    for (const r of decor.corn) for (let i = Math.floor((r.minX - 1) / CORN_SQUARE); i <= Math.floor((r.maxX + 1) / CORN_SQUARE); i++) for (let j = Math.floor((r.minZ - 1) / CORN_SQUARE); j <= Math.floor((r.maxZ + 1) / CORN_SQUARE); j++) {
      const k = i * 4096 + j, list = squares.get(k);
      if (list) list.push(r); else squares.set(k, [r]);
    }
  }
  let d = Infinity;
  for (const r of squares.get(square(x, z)) ?? []) d = Math.min(d, rectDistance(r, x, z));
  return d;
}

/** Straw trodden out of the barns, 0..1: thick at an earth-floored building's walls, gone a few metres out. */
export function strawiness(x: number, z: number, decor: DecorDefinition): number {
  let near = 0;
  for (const p of decor.groundPatches) {
    const r = p.rect;
    // Buildings with a floor of earth: a patch that is also closed to grass, too large for a shed.
    if ((r.maxX - r.minX) * (r.maxZ - r.minZ) < 100 || !decor.grassExclusions.includes(r)) continue;
    near = Math.max(near, 1 - THREE.MathUtils.smoothstep(rectDistance(r, x, z), 0, 5));
  }
  return near && near * THREE.MathUtils.smoothstep(noise(x / 1.9, z / 1.9, 9), 0.25, 0.75);
}

/** Distance to the edge of the nearest trodden earth, negative on it. For what gathers along a path. */
export function earthDistance(x: number, z: number, decor: DecorDefinition): number {
  return edgeDistance(x, z, decor);
}

/** Slow variation of the meadow, -1 (deep, damp) to 1 (dry): colours the grass and what grows on it. */
export function dryness(x: number, z: number): number {
  return THREE.MathUtils.clamp((noise(x / 13, z / 13, 1) * 0.65 + noise(x / 4.5, z / 4.5, 2) * 0.35 - 0.5) * 3.2, -1, 1);
}

function wobble(x: number, z: number): number {
  return (noise(x / 2.3, z / 2.3, 3) - 0.5) * 1.1 + (noise(x / 0.9, z / 0.9, 4) - 0.5) * 0.45;
}

/**
 * Ground worn by feet and hooves: a wide bare spot where a path ends (a door, a gate, a trough), smaller
 * ones beside the paths, and scrapes out in the open. Each is a very short, wide path without ruts.
 */
function wornSpots(decor: DecorDefinition): number[] {
  const out: number[] = [];
  const spot = (x: number, z: number, r: number, turn: number) => out.push(x, z, x + Math.cos(turn) * r * 0.9, z + Math.sin(turn) * r * 0.9, r);
  for (const { points, halfWidth } of decor.dirtPaths) {
    for (const [x, z] of [points[0]!, points[points.length - 1]!]) spot(x, z, halfWidth + 0.25 + hash(x, z) * 0.4, hash(z, x) * 6.3);
    for (let i = 0; i + 1 < points.length; i++) {
      const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!, len = Math.hypot(bx - ax, bz - az);
      for (let d = 3; d < len - 2; d += 5) {
        const h = hash(ax, bz, d);
        if (h < 0.45) continue;
        const side = (hash(az, bx, d) < 0.5 ? -1 : 1) * (halfWidth + 0.2 + h), t = d / len;
        spot(ax + (bx - ax) * t - ((bz - az) / len) * side, az + (bz - az) * t + ((bx - ax) / len) * side, 0.35 + 0.45 * hash(bx, bz, d), h * 40);
      }
    }
  }
  for (const a of decor.grassAreas) for (let x = a.minX + 6; x < a.maxX; x += 12) for (let z = a.minZ + 6; z < a.maxZ; z += 12) {
    const h = hash(x, z, 5);
    if (h > 0.45) spot(x + (hash(x, z, 6) - 0.5) * 9, z + (hash(x, z, 7) - 0.5) * 9, 0.3 + h * 0.7, h * 50);
  }
  return out;
}

/** One straight piece of a path as plain numbers (a, b - a, 1 / length², bounds, half width): asked for a hundred thousand times. */
const SEGMENT = 10;
const segments = new WeakMap<DecorDefinition, Float64Array>();
/** How many of the pieces are paths; the rest are worn spots. */
const pathsIn = new WeakMap<DecorDefinition, number>();
function segmentsOf(decor: DecorDefinition): Float64Array {
  let s = segments.get(decor);
  if (!s) {
    const out: number[] = [];
    for (const path of decor.dirtPaths) for (let i = 0; i < path.points.length - 1; i++) {
      const [ax, az] = path.points[i]!, [bx, bz] = path.points[i + 1]!, dx = bx - ax, dz = bz - az;
      out.push(ax, az, dx, dz, 1 / (dx * dx + dz * dz || 1), Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), path.halfWidth);
    }
    pathsIn.set(decor, out.length / SEGMENT);
    const spots = wornSpots(decor);
    for (let i = 0; i < spots.length; i += 5) {
      const [ax, az, bx, bz, r] = spots.slice(i, i + 5) as [number, number, number, number, number], dx = bx - ax, dz = bz - az;
      out.push(ax, az, dx, dz, 1 / (dx * dx + dz * dz || 1), Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz), r);
    }
    segments.set(decor, (s = Float64Array.from(out)));
  }
  return s;
}

/** Distance to the nearest path's centre line, less its half width; `track`: wide enough for wheels, so it has ruts. The result is overwritten by the next call. */
const nearest = { edge: Infinity, centre: Infinity, halfWidth: 1, track: false };
function pathDistance(x: number, z: number, decor: DecorDefinition): typeof nearest {
  const s = segmentsOf(decor), paths = pathsIn.get(decor)! * SEGMENT;
  let edge = Infinity, centre = Infinity, halfWidth = 1, track = false;
  for (let i = 0; i < s.length; i += SEGMENT) {
    const w = s[i + 9]!, ox = Math.max(s[i + 5]! - x, x - s[i + 6]!, 0), oz = Math.max(s[i + 7]! - z, z - s[i + 8]!, 0), reach = edge + w;
    if (reach > 0 ? ox * ox + oz * oz >= reach * reach : false) continue;
    const ax = s[i]!, az = s[i + 1]!, dx = s[i + 2]!, dz = s[i + 3]!;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) * s[i + 4]!)), px = x - (ax + t * dx), pz = z - (az + t * dz), d = Math.sqrt(px * px + pz * pz);
    if (d - w < edge) { edge = d - w; centre = d; halfWidth = w; track = w >= 1.2 && i < paths; }
  }
  nearest.edge = edge; nearest.centre = centre; nearest.halfWidth = halfWidth; nearest.track = track;
  return nearest;
}

/** Distance to a rectangle's border, negative inside. */
function rectDistance(r: Rect, x: number, z: number): number {
  const dx = Math.max(r.minX - x, x - r.maxX), dz = Math.max(r.minZ - z, z - r.maxZ);
  const ox = Math.max(dx, 0), oz = Math.max(dz, 0);
  return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(dx, dz), 0);
}

const PATCH_SPILL = 0.3, CORN_SPILL = 0.15;

/** Distance to where bare earth (paths and patches) meets grass, negative on the earth. */
function edgeDistance(x: number, z: number, decor: DecorDefinition): number {
  let d = pathDistance(x, z, decor).edge;
  for (const p of decor.groundPatches) d = Math.min(d, rectDistance(p.rect, x, z) - PATCH_SPILL);
  d = Math.min(d, cornDistance(x, z, decor) - CORN_SPILL);
  return d > 3 ? d : d + wobble(x, z) * 0.75;
}

function needsDetail(x: number, z: number, size: number, decor: DecorDefinition, fine: boolean): boolean {
  if ((!fine || size > FINE_CELL * 1.1) && Math.abs(edgeDistance(x, z, decor)) < size * 0.72) return true;
  // Ruts are narrow: small cells along the two of them only.
  if (fine && size <= CELL) {
    const path = pathDistance(x, z, decor);
    if (path.track && Math.abs(path.centre / path.halfWidth - 0.55) * path.halfWidth < 0.12 + size * 0.7) return true;
  }
  // The dark earth round a building fades over a metre: middle-sized cells are enough.
  return size > 1.1 && size <= CELL && decor.grassExclusions.some((r) => Math.abs(rectDistance(r, x, z) - 0.4) < size * 0.6);
}

function snapToEdge(p: THREE.Vector3, decor: DecorDefinition): void {
  const d = edgeDistance(p.x, p.z, decor), e = 0.05;
  if (Math.abs(d) > 0.3) return;
  const gx = (edgeDistance(p.x + e, p.z, decor) - d) / e, gz = (edgeDistance(p.x, p.z + e, decor) - d) / e;
  const g2 = Math.max(gx * gx + gz * gz, 0.5);
  p.x += THREE.MathUtils.clamp((-d * gx) / g2, -0.2, 0.2);
  p.z += THREE.MathUtils.clamp((-d * gz) / g2, -0.2, 0.2);
}

function groundColor(grass: THREE.Color, x: number, z: number, decor: DecorDefinition): THREE.Color {
  const dry = dryness(x, z), grit = noise(x / 1.6, z / 1.6, 5) - 0.5, damp = THREE.MathUtils.smoothstep(-dry, 0.25, 0.95);
  const c = grass.clone().lerp(dry > 0 ? DRY_GRASS : DEEP_GRASS, Math.abs(dry) * 0.8);
  // Dark hollows where the water stays; elsewhere worn thin, with the earth showing through.
  c.multiplyScalar((1 + grit * 0.36 + (hash(x, z) - 0.5) * 0.1) * (1 - 0.3 * damp));
  c.lerp(EARTH, 0.55 * THREE.MathUtils.smoothstep(noise(x / 2.7, z / 2.7, 10), 0.62, 0.92));
  const soft = wobble(x, z) * 0.75;

  // Earth shows at the foot of buildings, where nothing grows well.
  let foot = Infinity;
  for (const r of decor.grassExclusions) foot = Math.min(foot, rectDistance(r, x, z));
  c.lerp(EARTH, 0.65 * (1 - THREE.MathUtils.smoothstep(foot + soft * 0.5, 0, 1.2)));

  const corn = cornDistance(x, z, decor) - CORN_SPILL + soft;
  if (corn < 0.3) c.lerp(shade(TILLED, hash(x, z), 0.08).multiplyScalar((1 + grit * 0.5) * (1 - 0.2 * damp)), 1 - THREE.MathUtils.smoothstep(corn, -0.3, 0.3));

  const path = pathDistance(x, z, decor);
  const worn = 1 - THREE.MathUtils.smoothstep(path.edge + soft, -0.3, 0.3);
  if (worn > 0) {
    // Dusty where it is trodden most, mud in the hollows; wide tracks have two darker wheel ruts and some grass left between them.
    const t = path.centre / path.halfWidth;
    const dirt = shade(DIRT, hash(z, x), 0.06).multiplyScalar(1 + grit * 0.45).lerp(MUD, 0.75 * damp);
    if (path.track) {
      dirt.lerp(DUST, 0.5 * Math.exp(-(((t - 0.85) / 0.14) ** 2)) * (1 - damp)); // thrown up beside the rut
      dirt.lerp(RUT, 0.85 * Math.exp(-(((t - 0.55) / 0.17) ** 2)));
      dirt.lerp(c, 0.8 * Math.max(0, 1 - t / 0.38) * THREE.MathUtils.smoothstep(noise(x / 3.2, z / 3.2, 6), 0.25, 0.6));
    } else dirt.lerp(DUST, 0.5 * Math.max(0, 1 - t / 0.7) * (1 - damp));
    c.lerp(dirt, worn);
  }
  for (const p of decor.groundPatches) {
    const d = rectDistance(p.rect, x, z) - PATCH_SPILL;
    if (d > 1.5) continue;
    // Muddier in blots, drier and lighter between them.
    const mud = THREE.MathUtils.smoothstep(noise(x / 2.1, z / 2.1, 11), 0.45, 0.8);
    c.lerp(shade(new THREE.Color(p.color), hash(x, z), 0.06).multiplyScalar((1.06 + grit * 0.4) * (1 - 0.3 * mud)), 1 - THREE.MathUtils.smoothstep(d + soft, -0.3, 0.3));
  }
  return c.lerp(STRAW, (foot < 0 ? 0.08 : 0.34) * strawiness(x, z, decor)); // indoors the floor stays as dark as it was
}

/** Smooth value noise over the map, 0..1. */
function noise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  let fx = x - x0, fz = z - z0;
  fx *= fx * (3 - 2 * fx); fz *= fz * (3 - 2 * fz);
  const a = lattice(x0, z0, seed), c = lattice(x0, z0 + 1, seed);
  const p = a + (lattice(x0 + 1, z0, seed) - a) * fx, q = c + (lattice(x0 + 1, z0 + 1, seed) - c) * fx;
  return p + (q - p) * fz;
}

/** Called some hundred thousand times at start-up: plain integer mixing, no arrays. */
function lattice(i: number, j: number, seed: number): number {
  let n = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}
