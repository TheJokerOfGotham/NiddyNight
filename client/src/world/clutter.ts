import * as THREE from "three";
import { insideRect, type MapDefinition, type Rect } from "@niddynight/shared";
import type { QualitySettings } from "../core/quality.js";
import { groundBlockers, lerp, mulberry32, plantable } from "./decor.js";
import { bareness, dryness, earthDistance, strawiness } from "./ground.js";

/** Nothing here stands higher than this (m): it is never cover, and never looks like something to pick up. */
const TALLEST = 0.12;

type Point = readonly [number, number, number];

/**
 * What lies about on the ground: stones, fallen leaves under the apple trees, twigs, needles and cones by the tree
 * line, straw round the barns, torn leaves beside the corn, a few mushrooms. Visual only, seeded, the same on
 * every client. All of it is one mesh and one draw call: every piece is different, and there are only some thousand
 * triangles, so instancing would cost more draw calls than it saves.
 *
 * The pieces are in no order, so lower settings draw the first part of the list. Each vertex knows the middle of
 * its piece and closes in on it far from the camera: far off, pieces would only flicker.
 */
export class Clutter {
  readonly mesh: THREE.Mesh;
  private readonly reach = { value: 0 };
  /** Where each piece starts in the buffer (vertices), and the end. */
  private readonly starts: number[];

  constructor(map: MapDefinition) {
    const pieces = scatter(map);
    const total = pieces.reduce((n, p) => n + p.pos.length, 0);
    const pos = new Float32Array(total), nrm = new Float32Array(total), col = new Float32Array(total), middle = new Float32Array((total / 3) * 2);
    this.starts = [0];
    let at = 0;
    for (const p of pieces) {
      pos.set(p.pos, at); nrm.set(p.nrm, at); col.set(p.col, at);
      for (let i = at / 3; i < (at + p.pos.length) / 3; i++) { middle[i * 2] = p.x; middle[i * 2 + 1] = p.z; }
      at += p.pos.length;
      this.starts.push(at / 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("middle", new THREE.BufferAttribute(middle, 2));
    this.mesh = new THREE.Mesh(g, this.material());
    this.mesh.name = "clutter";
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
  }

  applyQuality(q: QualitySettings): void {
    this.mesh.visible = q.clutter > 0;
    this.reach.value = q.grassDistance * 0.6;
    this.mesh.geometry.setDrawRange(0, this.starts[Math.round((this.starts.length - 1) * q.clutter)]!);
  }

  private material(): THREE.MeshLambertMaterial {
    // Thin things are seen from both sides and lit from above on both, like the ground they lie on.
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.clutterReach = this.reach;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 middle;\nuniform float clutterReach;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
transformed = mix(transformed, vec3(middle.x, 0.0, middle.y), smoothstep(clutterReach * 0.65, clutterReach, distance(middle, cameraPosition.xz)));`);
      shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
    };
    material.customProgramCacheKey = () => "niddy-clutter";
    return material;
  }
}

/** One piece, built around its own origin and put down turned by `yaw`. Colours are given per corner. */
class Piece {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  private readonly c: number;
  private readonly s: number;

  constructor(readonly x: number, readonly z: number, yaw: number) {
    this.c = Math.cos(yaw);
    this.s = Math.sin(yaw);
  }

  /** A flat-shaded triangle whose light comes from above, whichever way round it is given. */
  tri(a: Point, b: Point, d: Point, ca: THREE.Color, cb = ca, cd = ca): void {
    const p = [a, b, d].map(([x, y, z]) => [this.x + x * this.c + z * this.s, Math.min(y, TALLEST), this.z - x * this.s + z * this.c] as const) as [Point, Point, Point];
    const n = new THREE.Vector3(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]).cross(new THREE.Vector3(p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]));
    if (n.lengthSq() < 1e-14) return;
    n.normalize();
    if (n.y < 0) n.negate();
    for (const [v, color] of [[p[0], ca], [p[1], cb], [p[2], cd]] as const) {
      this.pos.push(...v);
      this.nrm.push(n.x, n.y, n.z);
      this.col.push(color.r, color.g, color.b);
    }
  }

  quad(a: Point, b: Point, d: Point, e: Point, near: THREE.Color, far = near): void {
    this.tri(a, b, d, near, near, far);
    this.tri(a, d, e, near, far, far);
  }
}

const tone = (hex: number, light: number) => new THREE.Color(hex).multiplyScalar(light);

/** A stone half sunk in the ground: an uneven ring, a smaller one above it, an off-centre top. */
function stone(p: Piece, r: number, rng: () => number): void {
  const n = r > 0.04 ? 6 : 5, h = r * (0.45 + rng() * 0.35), long = 1 + rng() * 0.6, light = 0.75 + rng() * 0.45, hex = rng() < 0.7 ? 0x5f5545 : 0x5e4d38;
  const foot = tone(hex, light * 0.5), side = tone(hex, light * 0.9), top = tone(hex, light * 1.12);
  const ring = (k: number, y: number) => Array.from({ length: n }, (_, i): Point => {
    const a = ((i + rng() * 0.5) / n) * Math.PI * 2, d = r * k * (0.8 + rng() * 0.4);
    return [Math.cos(a) * d * long, y * (0.85 + rng() * 0.3), Math.sin(a) * d];
  });
  const low = ring(1, -0.004);
  if (r <= 0.04) { // a pebble
    const peak: Point = [r * 0.2, h, 0];
    for (let i = 0; i < n; i++) p.tri(low[i]!, low[(i + 1) % n]!, peak, foot, foot, top);
    return;
  }
  const high = ring(0.68, h);
  for (let i = 0; i < n; i++) p.quad(low[i]!, low[(i + 1) % n]!, high[(i + 1) % n]!, high[i]!, foot, side);
  for (let i = 2; i < n; i++) p.tri(high[0]!, high[i - 1]!, high[i]!, top);
}

/** A fallen leaf, folded along its middle. */
function leaf(p: Piece, rng: () => number): void {
  const l = 0.045 + rng() * 0.03, w = l * 0.55, y = 0.006 + rng() * 0.012, up = 0.008 + rng() * 0.02, hex = [0x7d552a, 0x8c6a34, 0x5c4326, 0x6e6832][Math.floor(rng() * 4)]!;
  const light = 0.75 + rng() * 0.5, a: Point = [-l, y, 0], b: Point = [l, y + up * 0.5, 0];
  p.tri(a, b, [0, y + up, w], tone(hex, light));
  p.tri(a, b, [0, y + up, -w], tone(hex, light * 0.72));
}

/** A crooked twig, a ridge of two sides, with a shorter one branching off. */
function twig(p: Piece, rng: () => number): void {
  const l = 0.1 + rng() * 0.14, r = 0.007 + rng() * 0.006, bend = (rng() - 0.5) * l * 0.5, bark = tone(0x4a3626, 0.8 + rng() * 0.5), dark = tone(0x33261c, 0.9);
  const bit = (x0: number, z0: number, x1: number, z1: number, w: number) => {
    const d = Math.hypot(x1 - x0, z1 - z0), nx = (-(z1 - z0) / d) * w, nz = ((x1 - x0) / d) * w, y = w * 1.7;
    p.quad([x0 + nx, 0, z0 + nz], [x1 + nx * 0.7, 0, z1 + nz * 0.7], [x1, y, z1], [x0, y, z0], dark, bark);
    p.quad([x0 - nx, 0, z0 - nz], [x1 - nx * 0.7, 0, z1 - nz * 0.7], [x1, y, z1], [x0, y, z0], dark, bark);
  };
  bit(-l, 0, 0, bend, r);
  bit(0, bend, l, 0, r * 0.75);
  if (rng() < 0.6) bit(0, bend, l * 0.45, bend + l * (rng() < 0.5 ? 0.5 : -0.5), r * 0.6);
}

/** `count` thin strips lying across each other: straw, or pine needles. */
function wisps(p: Piece, count: number, spread: number, length: number, width: number, hexes: readonly number[], rng: () => number): void {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI, c = Math.cos(a), s = Math.sin(a), l = length * (0.6 + rng() * 0.6), x = (rng() - 0.5) * spread, z = (rng() - 0.5) * spread, y = 0.006 + rng() * 0.014, tip = y + rng() * 0.02;
    const color = tone(hexes[Math.floor(rng() * hexes.length)]!, 0.75 + rng() * 0.5);
    p.quad([x - c * l - s * width, y, z - s * l + c * width], [x - c * l + s * width, y, z - s * l - c * width], [x + c * l + s * width, tip, z + s * l - c * width], [x + c * l - s * width, tip, z + s * l + c * width], color);
  }
}

/** A torn, dried corn leaf: a strip that curls up from the ground in the middle. */
function cornLeaf(p: Piece, rng: () => number): void {
  const l = 0.13 + rng() * 0.12, w = 0.018 + rng() * 0.012, up = 0.015 + rng() * 0.04, side = (rng() - 0.5) * 0.12, light = 0.7 + rng() * 0.45, hex = rng() < 0.7 ? 0x85733e : 0x66683a;
  const a = tone(hex, light * 0.7), b = tone(hex, light), y = 0.008;
  p.tri([-l, y, side], [-l * 0.3, up, -w], [-l * 0.3, up * 0.8, w], a, b, b);
  p.quad([-l * 0.3, up, -w], [-l * 0.3, up * 0.8, w], [l * 0.4, up * 0.6, w], [l * 0.4, up * 0.7, -w], b, a);
  p.tri([l * 0.4, up * 0.6, w], [l * 0.4, up * 0.7, -w], [l, y, side], a, a, b);
}

/** A pine cone on its side. */
function cone(p: Piece, rng: () => number): void {
  const l = 0.035 + rng() * 0.015, r = l * 0.55, dark = tone(0x33261c, 0.9), light = tone(0x6a5034, 0.8 + rng() * 0.4);
  const ring = [0, 1, 2, 3, 4].map((i): Point => { const a = (i / 4) * Math.PI; return [-l * 0.2, Math.sin(a) * r * 1.7, Math.cos(a) * r]; });
  for (let i = 0; i < 4; i++) {
    p.tri(ring[i]!, ring[i + 1]!, [l, r * 0.7, 0], light, light, dark);
    p.tri(ring[i]!, ring[i + 1]!, [-l, r * 0.7, 0], light, light, dark);
  }
}

/** Two to four pale mushrooms, the tallest under 10 cm. */
function mushrooms(p: Piece, rng: () => number): void {
  for (let k = 2 + Math.floor(rng() * 3); k > 0; k--) {
    const x = (rng() - 0.5) * 0.16, z = (rng() - 0.5) * 0.16, h = 0.03 + rng() * 0.035, r = 0.016 + rng() * 0.018, light = 0.8 + rng() * 0.3;
    const stem = tone(0x8d8468, light * 0.7), rim = tone(0x7a6248, light * 0.8), cap = tone(0x9c8464, light);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094, b = a + 2.094, s = r * 0.3;
      p.quad([x + Math.cos(a) * s, 0, z + Math.sin(a) * s], [x + Math.cos(b) * s, 0, z + Math.sin(b) * s], [x + Math.cos(b) * s, h, z + Math.sin(b) * s], [x + Math.cos(a) * s, h, z + Math.sin(a) * s], stem);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, b = ((i + 1) / 6) * Math.PI * 2;
      p.tri([x + Math.cos(a) * r, h - 0.004, z + Math.sin(a) * r], [x + Math.cos(b) * r, h - 0.004, z + Math.sin(b) * r], [x, h + r * 0.75, z], rim, rim, cap);
    }
  }
}

const STRAWS = [0x8f783c, 0xa58c4e, 0x7a6532], NEEDLES = [0x5b4128, 0x6d4f2e, 0x3f3a22];

function scatter(map: MapDefinition): Piece[] {
  const rng = mulberry32(0xc1a77e4), ground = groundBlockers(map), closed = keptClear(map), { decor, bounds: b } = map;
  const pieces: Piece[] = [];
  /** Open ground, off everything that stands on it and every place players use. */
  const free = (x: number, z: number, room = 0.12) => plantable(map, ground, x, z, room, 0.15) && !closed.some((r) => insideRect(r, x, z));
  const put = (x: number, z: number, make: (p: Piece) => void) => {
    const p = new Piece(x, z, rng() * Math.PI * 2);
    make(p);
    pieces.push(p);
  };
  /** Up to `count` pieces where `spot` says; it answers null to try again. */
  const strew = (count: number, spot: () => readonly [number, number] | null, make: (p: Piece) => void, room?: number) => {
    for (let n = 0, attempt = 0; n < count && attempt < count * 30; attempt++) {
      const at = spot();
      if (!at || !free(at[0], at[1], room)) continue;
      put(at[0], at[1], make);
      n++;
    }
  };
  const anywhere = () => [lerp(b.minX, b.maxX, rng()), lerp(b.minZ, b.maxZ, rng())] as const;

  // Stones: kicked to the edges of the paths, some on them, few in the meadow. The larger ones bring pebbles along.
  strew(750, () => {
    const [x, z] = anywhere(), edge = earthDistance(x, z, decor);
    return rng() < (Math.abs(edge) < 0.4 ? 1 : edge < 0 ? 0.3 : 0.035) ? [x, z] : null;
  }, (p) => {
    const r = 0.018 + rng() ** 3 * 0.075;
    stone(p, r, rng);
    if (r < 0.04) return;
    for (let i = 0; i < 3; i++) {
      const a = rng() * 6.28, d = r * 1.6 + rng() * 0.2, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (free(x, z)) put(x, z, (q) => stone(q, 0.012 + rng() * 0.014, rng));
    }
  });

  // Leaves under the apple trees, thickest inside the crown's reach.
  const trees = new Map(map.shapes.filter((s) => s.skin?.model.startsWith("apple_tree")).map((s) => [s.skin!.pos.join(), s.skin!.pos] as const));
  for (const [x, , z] of trees.values()) {
    strew(55, () => { const a = rng() * 6.28, d = 0.3 + rng() * 2.1; return [x + Math.cos(a) * d, z + Math.sin(a) * d]; }, (p) => leaf(p, rng));
    strew(1, () => { const a = rng() * 6.28, d = 0.5 + rng() * 1.3; return [x + Math.cos(a) * d, z + Math.sin(a) * d]; }, (p) => twig(p, rng));
  }

  // Under the pines, along the fence: needles, cones, twigs, mushrooms.
  const fence = () => {
    const edge = Math.floor(rng() * 4), t = rng(), d = 0.25 + rng() ** 2 * 3.5;
    return [edge === 0 ? b.minX + d : edge === 1 ? b.maxX - d : lerp(b.minX, b.maxX, t), edge === 2 ? b.minZ + d : edge === 3 ? b.maxZ - d : lerp(b.minZ, b.maxZ, t)] as const;
  };
  strew(420, fence, (p) => wisps(p, 5, 0.22, 0.035, 0.0035, NEEDLES, rng));
  strew(170, fence, (p) => cone(p, rng));
  strew(200, fence, (p) => twig(p, rng));
  strew(60, () => { const at = fence(); return dryness(at[0], at[1]) < 0 ? at : null; }, (p) => mushrooms(p, rng));

  // Straw carried out of the barns.
  strew(420, () => {
    const p = decor.groundPatches[Math.floor(rng() * decor.groundPatches.length)]!.rect, x = lerp(p.minX - 5, p.maxX + 5, rng()), z = lerp(p.minZ - 5, p.maxZ + 5, rng());
    return rng() < strawiness(x, z, decor) * 1.5 ? [x, z] : null;
  }, (p) => wisps(p, 4, 0.3, 0.07, 0.005, STRAWS, rng));

  // Torn leaves beside the corn, and a few further out on the paths through it.
  strew(480, () => {
    const c = decor.corn[Math.floor(rng() * decor.corn.length)];
    if (!c) return null;
    const side = Math.floor(rng() * 4), t = rng(), d = 0.22 + rng() ** 2 * 1.1;
    return [side === 0 ? c.minX - d : side === 1 ? c.maxX + d : lerp(c.minX, c.maxX, t), side === 2 ? c.minZ - d : side === 3 ? c.maxZ + d : lerp(c.minZ, c.maxZ, t)];
  }, (p) => cornLeaf(p, rng));

  // Odd twigs and leaves the wind left in the meadow.
  strew(160, () => { const [x, z] = anywhere(); return bareness(x, z, decor) < 0.5 ? [x, z] : null; }, (p) => (rng() < 0.4 ? twig(p, rng) : leaf(p, rng)));

  for (let i = pieces.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pieces[i], pieces[j]] = [pieces[j]!, pieces[i]!];
  }
  return pieces;
}

/** Doorways, stairs, machines, cages, gates and switches: nothing lies where players look for something to use. */
function keptClear(map: MapDefinition): Rect[] {
  const { round, interactives } = map;
  const about = (x: number, z: number, r: number): Rect => ({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r });
  const wider = (r: Rect, by: number): Rect => ({ minX: r.minX - by, maxX: r.maxX + by, minZ: r.minZ - by, maxZ: r.maxZ + by });
  return [
    ...map.placementKeepOut.filter((k) => Math.abs(k.y) < 0.5).map((k) => k.rect),
    ...interactives.doors.map((d) => about(d.hinge[0] + (d.closedDir[0] * d.width) / 2, d.hinge[2] + (d.closedDir[1] * d.width) / 2, d.width)),
    ...[...interactives.switches, ...interactives.devices, ...round.objectives, ...round.escapes.map((e) => e.lever), ...round.prisons.map((p) => p.lock)]
      .flatMap((s) => [about(s.stand[0], s.stand[2], 0.9), about(s.point[0], s.point[2], 0.9)]),
    ...round.prisons.map((p) => wider(p.area, 0.4)),
    ...round.escapes.map((e) => wider(e.zone, 0.5)),
  ];
}
