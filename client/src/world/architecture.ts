import * as THREE from "three";
import { eulerToQuat, type BoxShape, type MapShape, type Vec3 } from "@niddynight/shared";
import type { Surface } from "../render/detailTextures.js";
import { noteWear, type Run, type WornWall } from "./bake.js";
import type { Occluders } from "./occlusion.js";
import { hash } from "./shading.js";

/**
 * What a carpenter would add to the plain shapes of the map: casings round doors and windows, skirting
 * and wall panelling, studs, rafters, eaves boards, rail caps, stair treads. Only for the eye, only in
 * the client. Rules so it never matters to the game:
 *  - within reach the trim stands at most 4 cm out of the surface it is on, and the fittings (MODELS) lie
 *    flat against their wall; anything deeper is overhead;
 *  - it adds nothing to stand on, climb or hide behind, and is the same at every quality level.
 *
 * Most of it is found in the map data (an opening is a lintel between two wall pieces, a roof is a
 * tilted box in a roof colour), so a new building gets the same treatment. Rooms and the few hero
 * pieces are placed by hand at the end of the file.
 */
export interface Architecture {
  trim: MapShape[];
  /** Models of environment/buildings.glb; a missing one is left out. */
  models: Array<{ model: string; pos: Vec3; yaw: number; scale: number }>;
}

const ROOFS = new Set([0x3d3434, 0x4a3e3a, 0x6e4634]);
const PAINT = 0xa49c8e, OAK = 0x54402c, DARK = 0x5a4028, STONE = 0x5d5a55;
const WALL_COLOURS: Record<number, { casing: number; inside: number }> = {
  0x8d7d6a: { casing: PAINT, inside: OAK }, // farmhouse siding
  0x8a7f6a: { casing: OAK, inside: OAK }, // inside walls
  0x7e2f26: { casing: PAINT, inside: DARK }, // red barns
  0xa39a8a: { casing: DARK, inside: DARK }, // dairy
  0x7a5a3a: { casing: DARK, inside: DARK }, // pickers' hut
  0x6c7378: { casing: 0x4b4f50, inside: 0x4b4f50 }, // machine shed
};
const EDGE = 0.003;

export function isRoof(s: MapShape): boolean {
  return s.kind === "box" && ROOFS.has(s.color) && s.size[0] * s.size[2] > 2;
}

/** The map's shapes with the few that are drawn differently from how the map describes them. Same order, same indices. */
export function redrawn(shapes: readonly MapShape[]): MapShape[] {
  return shapes.map((s, i) => {
    // Silo bands: flush at the foot. Their undersides, black and thinner than a pixel, broke up into crawling dots.
    if (s.kind === "cylinder" && s.collide === false && s.height < 0.1 && s.radius > 2) return { ...s, radius: s.radius - 0.045, radiusTop: s.radius };
    if (milkTank(s)) return { ...s, segments: 24 };
    if (s.kind !== "box" || s.visible === false || s.emissive || s.skin || s.rot?.some((v) => v !== 0)) return s;
    // Painted damp streaks: weathering does that now, without an edge. (The dark patch is a missing board: it stays.)
    if (s.collide === false && s.detail === "concrete" && Math.min(...s.size) < 0.013 && s.color !== 0x3a3026) return { ...s, visible: false };
    if (parapet(s)) return { ...s, detail: "boards" };
    if (shedWall(s)) return { ...s, detail: "corrugated" };
    return cornerBoard(s) ?? step(s, shapes[i + 1]) ?? s;
  });
}

/** The machine shed's walls: the map gives them their colour, the sheets are drawn here. */
function shedWall(s: BoxShape): boolean {
  return s.color === 0x6c7378 && s.collide !== false && Math.abs(Math.min(s.size[0], s.size[2]) - 0.2) < 1e-6 && Math.max(s.size[0], s.size[2]) > 1 && s.pos[0] > 59 && s.pos[0] < 77 && s.pos[2] < -44 && s.pos[2] > -55;
}

/** The bulk milk tank: a big steel drum on its side. */
function milkTank(s: MapShape): s is Extract<MapShape, { kind: "cylinder" }> {
  return s.kind === "cylinder" && s.color === 0xa9aeb0 && s.radius > 0.5 && !!s.rot && Math.abs(s.rot[2] - Math.PI / 2) < 1e-6;
}

/** What makes the drum a tank: dished ends, weld bands, a saddle, the lid with its clamp, a gauge and the outlet. */
function tank(s: Extract<MapShape, { kind: "cylinder" }>, add: (...s: MapShape[]) => void): void {
  const [x, y, z] = s.pos, r = s.radius, l = s.height / 2, lying: Vec3 = [0, 0, Math.PI / 2], STEEL = 0x8b9194, WORN = 0xb9bec0, IRON = 0x3b3936;
  const round = (cx: number, cy: number, cz: number, radius: number, height: number, color: number, rot?: Vec3, radiusTop = radius, segments = 24) =>
    add({ kind: "cylinder", pos: [cx, cy, cz], radius, radiusTop, height, segments, color, detail: "metal", ...(rot ? { rot } : {}) });
  // Turned on its side, the top of a cylinder points to -x.
  round(x - l - 0.02, y, z, r * 0.95, 0.04, WORN, lying, r * 0.72);
  round(x + l + 0.02, y, z, r * 0.72, 0.04, WORN, lying, r * 0.95);
  for (const t of [-0.93, -0.34, 0.34, 0.93]) round(x + t * l, y, z, r + 0.012, t * t > 0.5 ? 0.07 : 0.045, STEEL, lying);
  for (const dx of [-1.1, 1.1]) add({ kind: "box", pos: [x + dx, 0.17, z], size: [0.14, 0.34, 0.5], color: 0x6c7378, detail: "metal" });
  round(x, y + r + 0.11, z, 0.28, 0.035, WORN, undefined, 0.22, 16);
  add({ kind: "box", pos: [x, y + r + 0.14, z], size: [0.34, 0.025, 0.05], color: IRON, detail: "metal" });
  // On the side of the room: a sight gauge and the maker's plate.
  add({ kind: "box", pos: [x + 0.62, y, z - r - 0.012], size: [0.045, 0.62, 0.03], color: IRON, detail: "metal" }, { kind: "box", pos: [x + 0.62, y - 0.08, z - r - 0.026], size: [0.02, 0.4, 0.01], color: 0xd8cfc0, detail: "flat" });
  add({ kind: "box", pos: [x - 0.1, y + 0.02, z - r - 0.004], size: [0.42, 0.2, 0.02], color: 0x7a3a34, detail: "metal" });
  round(x - l - 0.035, y - r * 0.62, z, 0.05, 0.07, IRON, lying, 0.05, 8);
}

/** Every step of a stair in the map runs on under all the higher ones, side on side: keep the part that shows. */
function step(s: BoxShape, next: MapShape | undefined): BoxShape | null {
  if (s.collide !== false || next?.kind !== "box" || next.collide !== false || next.color !== s.color) return null;
  const lo = (b: BoxShape, k: number) => b.pos[k]! - b.size[k]! / 2, hi = (b: BoxShape, k: number) => b.pos[k]! + b.size[k]! / 2;
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  if (!same(lo(s, 1), lo(next, 1)) || hi(next, 1) - hi(s, 1) < 0.05 || hi(next, 1) - hi(s, 1) > 0.4) return null;
  for (const k of [0, 2]) {
    const o = 2 - k;
    if (!same(lo(s, o), lo(next, o)) || !same(hi(s, o), hi(next, o))) continue;
    const atLow = same(hi(s, k), hi(next, k)), cut = s.size[k]! - next.size[k]!;
    if (cut < 0.05 || (!atLow && !same(lo(s, k), lo(next, k)))) continue;
    const at = atLow ? lo(s, k) + cut / 2 : hi(s, k) - cut / 2;
    return { ...s, pos: k ? [s.pos[0], s.pos[1], at] : [at, s.pos[1], s.pos[2]], size: k ? [s.size[0], s.size[1], cut] : [cut, s.size[1], s.size[2]] };
  }
  return null;
}

type Axis = "x" | "z";
/** A straight wall: runs along `axis` at `at` on the other one. */
interface Line { axis: Axis; at: number; thick: number; color: number }
interface Hole extends Line { from: number; to: number; bottom: number; top: number; base: number }

/** A thin board on (or in) a wall: u along the wall, y up, n across it. */
function board(l: { axis: Axis }, u0: number, u1: number, y0: number, y1: number, n0: number, n1: number, color: number, detail: Surface = "planks"): BoxShape {
  const a = Math.min(n0, n1), b = Math.max(n0, n1);
  return {
    kind: "box", color, detail,
    pos: l.axis === "x" ? [(u0 + u1) / 2, (y0 + y1) / 2, (a + b) / 2] : [(a + b) / 2, (y0 + y1) / 2, (u0 + u1) / 2],
    size: l.axis === "x" ? [u1 - u0, y1 - y0, b - a] : [b - a, y1 - y0, u1 - u0],
  };
}

/** `shapes`: the map's, redrawn(). */
export function architecture(shapes: readonly MapShape[], solids: Occluders): Architecture {
  const trim: MapShape[] = [];
  const add = (...s: MapShape[]) => { trim.push(...s); };
  const boxes = shapes.filter((s): s is BoxShape => s.kind === "box" && s.visible !== false && !s.emissive && !s.skin);
  const holes = findHoles(boxes);
  const panes = shapes.filter((s): s is BoxShape => s.kind === "box" && !!s.emissive && s.collide !== false);
  for (const h of holes) casing(h, solids, panes, add);
  for (const s of boxes) if (isRoof(s)) roof(s, solids, add);
  for (const s of boxes) if (parapet(s)) rail(s, add);
  for (const s of shapes) if (milkTank(s)) tank(s, add);
  shapes.forEach((s, i) => { if (s.kind === "ramp") treads(shapes, i, add); });
  for (const r of ROOMS) room(r, holes, add);
  for (const b of BARNS) barnInside(b, holes, add);
  farmhouse(add);
  sheds(add);
  silos(add);
  hangers(add);
  // How the walls have weathered depends on what is on them: bake.ts paints it.
  noteWear(solids, { walls: WORN, runs: runs(holes) });
  return { trim, models: MODELS };
}

// ------------------------------------------------------------------ openings

/** Openings made by the map's wall() builder: a piece above the floor held between two full-height ones. */
function findHoles(boxes: readonly BoxShape[]): Hole[] {
  const out: Hole[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  for (const axis of ["x", "z"] as const) {
    const along = axis === "x" ? 0 : 2, across = axis === "x" ? 2 : 0;
    const lines = new Map<string, BoxShape[]>();
    for (const s of boxes) {
      if (!WALL_COLOURS[s.color] || s.collide === false || s.size[across]! > 0.35) continue;
      const key = `${s.pos[across]!.toFixed(3)}|${s.size[across]!.toFixed(3)}|${s.color}`;
      lines.set(key, [...(lines.get(key) ?? []), s]);
    }
    const lo = (s: BoxShape, k: number) => s.pos[k]! - s.size[k]! / 2, hi = (s: BoxShape, k: number) => s.pos[k]! + s.size[k]! / 2;
    for (const pieces of lines.values()) for (const p of pieces) {
      const left = pieces.find((q) => q !== p && near(hi(q, along), lo(p, along)) && near(hi(q, 1), hi(p, 1)) && lo(q, 1) < lo(p, 1) - 0.5);
      const right = pieces.find((q) => q !== p && near(lo(q, along), hi(p, along)) && near(hi(q, 1), hi(p, 1)) && lo(q, 1) < lo(p, 1) - 0.5);
      if (!left || !right) continue;
      const base = lo(left, 1);
      const sill = pieces.find((q) => q !== p && near(lo(q, along), lo(p, along)) && near(hi(q, along), hi(p, along)) && near(lo(q, 1), base));
      out.push({ axis, at: p.pos[across]!, thick: p.size[across]!, color: p.color, from: lo(p, along), to: hi(p, along), bottom: sill ? hi(sill, 1) : base, top: lo(p, 1), base });
    }
  }
  return out;
}

const INSIDES = [[-26, -8, 4, 16], [6, 26, -16, 4], [52, 70, -8, 8], [56, 76, -80, -67], [46, 56, -78, -68], [76, 84, -79, -68], [30, 36, -82, -77], [60, 76, -54, -44]] as const;
const isInside = (x: number, z: number) => INSIDES.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);

/** A corner board of the map goes right through the wall: keep only what shows outside. */
function cornerBoard(s: BoxShape): BoxShape | null {
  const [w, h, d] = s.size, [x, y, z] = s.pos;
  if (s.collide !== false || w !== d || w < 0.3 || w > 0.5 || h < 2) return null;
  const r = INSIDES.find(([a, b, c, e]) => (x === a || x === b) && (z === c || z === e));
  if (!r) return null;
  const sx = x === r[0] ? 1 : -1, sz = z === r[2] ? 1 : -1, cut = w / 2 - 0.06;
  return { ...s, pos: [x - (sx * cut) / 2, y, z - (sz * cut) / 2], size: [w - cut, h, d - cut] };
}

function casing(h: Hole, solids: Occluders, panes: readonly BoxShape[], add: (...s: MapShape[]) => void): void {
  const window = h.bottom > h.base + 0.1, half = h.thick / 2, mid = (h.from + h.to) / 2;
  const big = h.to - h.from > 2.4;
  const colours = WALL_COLOURS[h.color]!;
  // How far the lining comes out of the wall on either side: nearly to the front of the casing, over its edge.
  const reach = [-EDGE, -EDGE];
  const tones: number[] = [];
  for (const side of [-1, 1]) {
    const face = h.at + side * half;
    const inside = h.axis === "x" ? isInside(mid, face + side * 0.1) : isInside(face + side * 0.1, mid);
    const color = inside ? colours.inside : colours.casing;
    tones.push(color);
    const probe = (u: number, y: number) => { const n = face + side * 0.02; return h.axis === "x" ? solids.inside(u, y, n) : solids.inside(n, y, u); };
    // The map already frames some of them.
    if (probe(h.from - 0.05, (h.bottom + h.top) / 2) || probe(mid, h.top + 0.05)) continue;
    reach[side < 0 ? 0 : 1] = 0.024;
    const w = big ? 0.16 : 0.1, d = side * 0.03, foot = window ? h.bottom : h.base;
    add(board(h, h.from - w, h.from, foot, h.top, face, face + d, color), board(h, h.to, h.to + w, foot, h.top, face, face + d, color));
    // The head is a little wider and prouder, with a drip cap over it.
    add(board(h, h.from - w - 0.03, h.to + w + 0.03, h.top, h.top + w * 1.15, face, face + side * 0.036, color));
    add(board(h, h.from - w - 0.05, h.to + w + 0.05, h.top + w * 1.15, h.top + w * 1.15 + 0.03, face, face + side * 0.04, color));
    if (window) add(board(h, h.from - w - 0.03, h.to + w + 0.03, h.bottom - 0.05, h.bottom, face, face + side * 0.04, color), board(h, h.from - w, h.to + w, h.bottom - 0.13, h.bottom - 0.05, face, face + side * 0.02, color));
  }
  // Boards lining the opening, so it isn't cut out of wallpaper. Each half has the colour of the casing
  // on its side: the other colour would show as a bright thread along the casing's edge.
  const t = 0.008, n0 = h.at - half - reach[0]!, n1 = h.at + half + reach[1]!, foot = window ? h.bottom : h.base;
  const halves = tones[0] === tones[1] ? [[n0, n1, tones[0]!]] as const : [[n0, h.at, tones[0]!], [h.at, n1, tones[1]!]] as const;
  for (const [a, b, lining] of halves) {
    add(board(h, h.from, h.from + t, foot, h.top, a, b, lining), board(h, h.to - t, h.to, foot, h.top, a, b, lining), board(h, h.from, h.to, h.top - t, h.top, a, b, lining));
    if (window) add(board(h, h.from, h.to, h.bottom, h.bottom + t, a, b, lining));
  }
  if (!window) return;
  // The sash: a frame, and a cross only over a (solid) pane. The other windows are open holes that
  // small props jump through: a cross would make them look shut.
  const s0 = h.at - 0.045, s1 = h.at + 0.045, f = 0.045, c = 0.02, y = h.bottom + (h.top - h.bottom) * 0.55;
  const sash = h.color === 0x7e2f26 || h.color === 0x8d7d6a ? PAINT : colours.casing;
  add(board(h, h.from, h.from + f, h.bottom, h.top, s0, s1, sash), board(h, h.to - f, h.to, h.bottom, h.top, s0, s1, sash));
  add(board(h, h.from, h.to, h.bottom, h.bottom + f, s0 - EDGE, s1 + EDGE, sash), board(h, h.from, h.to, h.top - f, h.top, s0 - EDGE, s1 + EDGE, sash));
  const centre = h.axis === "x" ? [mid, y, h.at] : [h.at, y, mid];
  if (!panes.some((p) => centre.every((v, k) => Math.abs(v - p.pos[k]!) < p.size[k]! / 2))) return;
  add(board(h, mid - c, mid + c, h.bottom, h.top, s0 + 0.008, s1 - 0.008, sash), board(h, h.from, h.to, y - c, y + c, s0 + 0.004, s1 - 0.004, sash));
}

// ------------------------------------------------------------------ roofs

/** Eaves board, barge boards, ridge cap and the rafters under it, for any tilted roof box. */
function roof(s: BoxShape, solids: Occluders, add: (...s: MapShape[]) => void): void {
  const rot = s.rot ?? [0, 0, 0];
  if (s.size[0] * s.size[2] < 8 || (rot[0] === 0) === (rot[2] === 0)) return;
  const slopeX = rot[2] !== 0; // the slope runs along local x (else z)
  const L = slopeX ? s.size[0] : s.size[2], W = slopeX ? s.size[2] : s.size[0], th = s.size[1];
  const q = eulerToQuat(rot), Q = new THREE.Quaternion(q.x, q.y, q.z, q.w), v = new THREE.Vector3();
  /** A piece in the roof's own space: l up or down the slope, y through it, w along the ridge. */
  const piece = (l: number, y: number, w: number, sl: number, sy: number, sw: number, color: number, detail: Surface = "planks") => {
    v.set(slopeX ? l : w, y, slopeX ? w : l).applyQuaternion(Q);
    add({ kind: "box", pos: [s.pos[0] + v.x, s.pos[1] + v.y, s.pos[2] + v.z], size: slopeX ? [sl, sy, sw] : [sw, sy, sl], rot: s.rot!, color, detail });
  };
  // The map turns one side of a pitched roof past the vertical: there, outwards is down the box's own y.
  const out = v.set(0, 1, 0).applyQuaternion(Q).y < 0 ? -1 : 1;
  const at = (l: number, y: number, w: number) => v.set(slopeX ? l : w, y, slopeX ? w : l).applyQuaternion(Q).add(new THREE.Vector3(...s.pos));
  const wood = 0x4a3726, edge = s.color === 0x4a3e3a ? PAINT : 0x5b4a3a;
  let ridge = 0;
  for (const end of [-1, 1]) {
    const p = at(end * (L / 2 + 0.12), 0, 0), up = p.y > s.pos[1];
    if (up && solids.inside(p.x, p.y - 0.03, p.z)) { ridge = end; continue; }
    piece(end * (L / 2 + 0.018), -0.075 * out, 0, 0.036, th + 0.15, W + 0.06, edge);
  }
  // Barge boards along the gable ends, with a dark shadow gap of roof above them.
  for (const end of [-1, 1]) piece(0, -0.055 * out, end * (W / 2 + 0.018), L + (ridge ? 0 : 0.03), th + 0.11, 0.036, edge);
  if (ridge) {
    piece(ridge * (L / 2 - 0.11), (th / 2 + 0.015) * out, 0, 0.24, 0.03, W + 0.08, 0x2f2827, "metal");
  }
  // Rafters. In the attic people stand right under them, so there they are only 4 cm deep.
  const attic = s.color === 0x3d3434 && s.pos[1] > 4 && W > 15, deep = attic ? 0.04 : 0.12;
  const n = Math.max(2, Math.round(W / (attic ? 1.25 : 1.7)));
  for (let i = 0; i <= n; i++) {
    const w = -W / 2 + 0.12 + ((W - 0.24) * i) / n;
    piece(-0.02 * (ridge || 1), (-th / 2 - deep / 2) * out, w, L - 0.1, deep, 0.1, wood);
  }
  mend(s, L, W, th * out, ridge, piece);
  // Purlins across them, high up only.
  if (!attic && L > 4) for (const l of [-0.18, 0.22]) piece(l * L * (ridge || 1), (-th / 2 - deep - 0.03) * out, 0, 0.09, 0.06, W - 1, wood);
}

/** Repairs and gaps on a roof: sheets that were replaced, courses of shingles that blew off, a few that slipped. */
function mend(s: BoxShape, L: number, W: number, up: number, ridge: number, piece: (l: number, y: number, w: number, sl: number, sy: number, sw: number, color: number, detail?: Surface) => void): void {
  if (!ridge || L * W < 40) return;
  const shingled = s.color === 0x3d3434, seed = Math.round(s.pos[0] * 7 + s.pos[2] * 13), n = Math.round((L * W) / (shingled ? 13 : 20));
  const tones = shingled ? [0x51463f, 0x463c39] : s.color === 0x6e4634 ? [0x82573c, 0x5b4c45, 0x633b2c] : [0x5e5753, 0x65483a, 0x3d3431];
  const side = Math.sign(up), top = Math.abs(up) / 2;
  for (let i = 0; i < n; i++) {
    const r = (k: number) => hash(seed + i, 40 + k), w = (r(0) - 0.5) * (W - 3), l = (r(1) - 0.5) * (L - 3.4), color = tones[Math.floor(r(2) * tones.length)]!;
    if (!shingled) { piece(l, (top + 0.004 + i * 0.0009) * side, w, 1.5 + r(3) * 1.1, 0.016, 0.75 + r(4) * 0.5, color, "corrugated"); continue; }
    // Courses of shingles are 16 cm: three or four rows, each its own width, so the edge is ragged.
    const gone = i % 3 === 0, rows = 3 + Math.floor(r(3) * 2);
    for (let k = 0; k < rows; k++) {
      const a = hash(seed + i, 50 + k), b = hash(seed + i, 60 + k);
      piece(l + (k - rows / 2) * 0.157, (top + 0.003 + i * 0.0009) * side, w + (a - 0.5) * 0.35, 0.155, 0.012, 0.45 + b * 0.75, gone ? 0x1f1916 : color, gone ? "planks" : "shingles");
    }
    // One of them lies further down, across the others.
    if (gone) piece(l - ridge * (0.7 + r(5) * 0.6), (top + 0.016) * side, w + r(6) - 0.5, 0.17, 0.014, 0.3, 0x574a42, "planks");
  }
}

// ------------------------------------------------------------------ rails and stairs

/** A solid rail of the map: round stairs and lofts, between stalls, along the porch. */
function parapet(s: BoxShape): boolean {
  if (s.collide === false || s.rot?.some((v) => v !== 0) || ![0x5a4028, 0xd8cfc0, 0x8a6c4a].includes(s.color)) return false;
  return Math.min(s.size[0], s.size[2]) <= 0.13 && s.size[1] >= 0.8 && s.size[1] <= 1.5 && Math.max(s.size[0], s.size[2]) >= 1;
}

/** Posts, rails and a cap, so a parapet reads as joinery instead of a slab. */
function rail(s: BoxShape, add: (...s: MapShape[]) => void): void {
  const [x, y, z] = s.size, thin = Math.min(x, z), run = Math.max(x, z);
  const l = { axis: x > z ? "x" as const : "z" as const }, along = x > z ? 0 : 2, at = s.pos[2 - along]!;
  const u0 = s.pos[along]! - run / 2, u1 = s.pos[along]! + run / 2, y0 = s.pos[1] - y / 2, y1 = s.pos[1] + y / 2, t = thin / 2;
  const c = s.color === 0x5a4028 ? 0x664a30 : s.color;
  add(board(l, u0, u1, y1 - 0.004, y1 + 0.036, at - t - 0.035, at + t + 0.035, c)); // cap
  const n = Math.max(1, Math.round(run / 1.4));
  for (const side of [-1, 1]) {
    const f = at + side * t;
    add(board(l, u0, u1, y1 - 0.13, y1 - 0.004, f, f + side * 0.022, c), board(l, u0, u1, y0, y0 + 0.13, f, f + side * 0.022, c));
    for (let i = 0; i <= n; i++) {
      const u = u0 + 0.045 + ((run - 0.09) * i) / n;
      add(board(l, u - 0.045, u + 0.045, y0 + 0.13, y1 - 0.13, f, f + side * 0.022, c));
    }
  }
}

/** Wooden stairs (the steps just before their invisible ramp): a tread with a nosing on every step. */
function treads(shapes: readonly MapShape[], ramp: number, add: (...s: MapShape[]) => void): void {
  const r = shapes[ramp]!;
  if (r.kind !== "ramp" || r.color === STONE) return;
  const yaw = r.rot?.[1] ?? 0, dx = Math.round(Math.cos(yaw)), dz = -Math.round(Math.sin(yaw));
  for (let i = ramp - 1; i >= 0; i--) {
    const s = shapes[i]!;
    if (s.kind !== "box" || s.collide !== false || s.color !== r.color || Math.abs(s.pos[1] - s.size[1] / 2 - r.pos[1]) > 1e-3) break;
    const top = s.pos[1] + s.size[1] / 2, nose = 0.03;
    add({
      kind: "box", color: 0x86653f, detail: "planks", pos: [s.pos[0] - dx * nose / 2, top - 0.016, s.pos[2] - dz * nose / 2],
      size: [s.size[0] + (dx ? nose : 0.02), 0.038, s.size[2] + (dz ? nose : 0.02)],
    });
  }
}

// ------------------------------------------------------------------ rooms

interface Room {
  x0: number; x1: number; z0: number; z1: number; y0: number; y1: number;
  paper: number; surface: Surface;
  /** Panelling up to this height (0: none). */
  dado: number; panel: number; panelSurface: Surface;
}
const wall = (x0: number, x1: number, z0: number, z1: number, o: Partial<Room>): Room =>
  ({ x0, x1, z0, z1, y0: 0.5, y1: 3.5, paper: 0x8a7f6a, surface: "wallpaper", dado: 0.95, panel: 0x7a664e, panelSurface: "boards", ...o });

const ROOMS: Room[] = [
  wall(-25.875, -17.075, 4.125, 9.925, { paper: 0x928368 }), // living room: faded ochre
  wall(-16.925, -8.125, 4.125, 9.925, { paper: 0x868f7a, panel: 0x938c78 }), // kitchen: tired green over cream boards
  wall(-25.875, -8.125, 10.075, 12.325, { paper: 0x938878, panel: 0x857058 }), // hallway
  wall(-25.875, -19.075, 12.475, 15.875, { paper: 0x868b95, dado: 0 }), // bedroom 1: grey-blue
  wall(-18.925, -13.075, 12.475, 15.875, { paper: 0x947d72, dado: 0 }), // bedroom 2: old rose
  wall(-12.925, -8.125, 12.475, 15.875, { paper: 0x909b9b, dado: 1.35, panel: 0xa8b1b4, panelSurface: "tile" }), // bathroom
];

/** The four sides of a rectangle: the wall line, which way the room is, and the span. */
function sides(r: { x0: number; x1: number; z0: number; z1: number }) {
  return [
    { axis: "x" as const, face: r.z0, into: 1, a: r.x0, b: r.x1 }, { axis: "x" as const, face: r.z1, into: -1, a: r.x0, b: r.x1 },
    { axis: "z" as const, face: r.x0, into: 1, a: r.z0, b: r.z1 }, { axis: "z" as const, face: r.x1, into: -1, a: r.z0, b: r.z1 },
  ];
}
const holesOn = (holes: readonly Hole[], axis: Axis, face: number, a: number, b: number) =>
  holes.filter((h) => h.axis === axis && Math.abs(Math.abs(h.at - face) - h.thick / 2) < 0.02 && h.to > a && h.from < b).sort((p, q) => p.from - q.from);

function room(r: Room, holes: readonly Hole[], add: (...s: MapShape[]) => void): void {
  const SKIN = 0.006;
  for (const s of sides(r)) {
    const cuts = holesOn(holes, s.axis, s.face, s.a, s.b);
    /** A strip along the wall between two heights, cut where openings are. */
    const strip = (y0: number, y1: number, d: number, color: number, surface: Surface, lap = 0) => {
      let u = s.a;
      const piece = (u0: number, u1: number, v0: number, v1: number) => {
        if (u1 - u0 > 0.02 && v1 - v0 > 0.005) add(board(s, u0, u1, v0, v1, s.face, s.face + s.into * d, color, surface));
      };
      for (const h of cuts) {
        piece(u, h.from - lap, y0, y1);
        if (h.bottom > y0) piece(h.from - lap, h.to + lap, y0, Math.min(y1, h.bottom - (lap ? 0.13 : 0)));
        if (h.top < y1) piece(h.from - lap, h.to + lap, Math.max(y0, h.top + (lap ? 0.15 : 0)), y1);
        u = h.to + lap;
      }
      piece(u, s.b, y0, y1);
    };
    const waist = r.y0 + r.dado;
    if (r.dado) {
      strip(r.y0, waist, SKIN + 0.002, r.panel, r.panelSurface);
      strip(waist - 0.03, waist + 0.03, 0.03, OAK, "planks", 0.1);
    }
    strip(waist, r.y1, SKIN, r.paper, r.surface);
    strip(r.y0, r.y0 + 0.14, 0.022, OAK, "planks", 0.1);
    strip(r.y1 - 0.09, r.y1, 0.035, OAK, "planks", 0.1);
  }
}

/** Timber frames inside the barns: studs, a sill and a plate, flat against the boards. */
const BARNS = [
  { x0: 6.15, x1: 25.85, z0: -15.85, z1: 3.85, y1: 5, step: 2.4 },
  { x0: 52.15, x1: 69.85, z0: -7.85, z1: 7.85, y1: 4.5, step: 2.3 },
  { x0: 56.15, x1: 75.85, z0: -79.85, z1: -67.15, y1: 5, step: 2.4 },
  { x0: 46.15, x1: 55.85, z0: -77.85, z1: -68.15, y1: 3.2, step: 2.1 },
  { x0: 76.15, x1: 83.85, z0: -78.85, z1: -68.15, y1: 3.4, step: 2.1 },
];
function barnInside(r: (typeof BARNS)[number], holes: readonly Hole[], add: (...s: MapShape[]) => void): void {
  for (const s of sides(r)) {
    const cuts = holesOn(holes, s.axis, s.face, s.a, s.b);
    const put = (u0: number, u1: number, y0: number, y1: number, d: number) => add(board(s, u0, u1, y0, y1, s.face, s.face + s.into * d, 0x4e3826));
    put(s.a, s.b, r.y1 - 0.16, r.y1, 0.04);
    let u = s.a;
    for (const h of [...cuts.filter((c) => c.bottom < 0.1), { from: s.b, to: s.b }]) { if (h.from - 0.1 > u) put(u, h.from - 0.1, 0, 0.14, 0.032); u = h.to + 0.1; }
    const n = Math.round((s.b - s.a) / r.step);
    for (let i = 0; i <= n; i++) {
      const c = Math.min(s.b - 0.07, Math.max(s.a + 0.07, s.a + ((s.b - s.a) * i) / n));
      const h = cuts.find((k) => c > k.from - 0.2 && c < k.to + 0.2);
      if (!h) put(c - 0.07, c + 0.07, 0, r.y1, 0.036);
      else {
        if (h.top < r.y1 - 0.5) put(c - 0.07, c + 0.07, h.top + 0.15, r.y1, 0.036);
        if (h.bottom > 0.3) put(c - 0.07, c + 0.07, 0, h.bottom - 0.13, 0.036);
      }
    }
  }
}

// ------------------------------------------------------------------ by hand

/** A brace overhead between a post and what it carries, in the plane of `axis`. */
function knee(axis: Axis, u: number, y: number, n: number, dir: number, reach: number, color: number, w = 0.09): BoxShape {
  const len = reach * Math.SQRT2, c = u + (dir * reach) / 2, cy = y - reach / 2;
  return axis === "x"
    ? { kind: "box", pos: [c, cy, n], size: [len, w, w], rot: [0, 0, (dir * Math.PI) / 4], color, detail: "planks" }
    : { kind: "box", pos: [n, cy, c], size: [w, w, len], rot: [(-dir * Math.PI) / 4, 0, 0], color, detail: "planks" };
}
const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, detail: Surface = "planks"): BoxShape =>
  ({ kind: "box", pos: [x, y, z], size: [w, h, d], color, detail });

function farmhouse(add: (...s: MapShape[]) => void): void {
  const F = 0.5, WHITE = 0xd8cfc0;
  // Water table over the foundation, frieze under the eaves (front and back, and round the ends).
  for (const [axis, face, out, a, b] of [["x", 3.875, -1, -26.17, -7.83], ["x", 16.125, 1, -26.17, -7.83], ["z", -26.125, -1, 3.83, 16.17], ["z", -7.875, 1, 3.83, 16.17]] as const) {
    add(board({ axis }, a, b, F + 0.08, F + 0.13, face, face + out * 0.1, PAINT));
    add(board({ axis }, a, b, 3.32, 3.5, face, face + out * 0.03, PAINT));
  }
  // Porch: a beam on the posts, brackets, bases and capitals, the boards' nosing and slats below.
  add(board({ axis: "x" }, -22.05, -11.95, F + 2.42, F + 2.6, 1.72, 1.88, WHITE));
  add(board({ axis: "x" }, -22.34, -11.66, F + 2.55, F + 2.78, 1.262, 1.3, PAINT));
  for (const [x, d] of [[-21.8, 1], [-12.2, -1]] as const) {
    add(box(x, F + 0.98, 1.8, 0.27, 0.1, 0.27, WHITE), box(x, F + 2.36, 1.8, 0.28, 0.1, 0.28, WHITE));
    add(knee("x", x + d * 0.08, F + 2.42, 1.8, d, 0.42, WHITE, 0.07), knee("z", 1.88, F + 2.42, x, 1, 0.42, WHITE, 0.07));
  }
  for (let x = -19.7 + 1.5; x < -12; x += 0.21) if (x > -18.15) add(board({ axis: "x" }, x, x + 0.13, 0.03, F - 0.06, 1.6, 1.578, 0x4a3726));
  for (const [a, b] of [[-22.02, -21], [-18.2, -11.98]] as const) add(board({ axis: "x" }, a, b, F - 0.05, F + 0.002, 1.6, 1.562, 0x86653f));
  // Chimney: a corbel under the cap.
  add(box(-25.5, 7.5, 8.7, 1.14, 0.16, 1.14, STONE, "stone"), box(-25.5, 6.35, 8.7, 1.08, 0.1, 1.08, STONE, "stone"));
}

function sheds(add: (...s: MapShape[]) => void): void {
  // Foundations the map leaves out, 4 cm proud like the rest of the trim.
  const course = (axis: Axis, face: number, out: number, a: number, b: number) => add(board({ axis }, a, b, 0, 0.34, face, face + out * 0.04, STONE, "stone"));
  course("x", -8.15, -1, 52, 70); course("x", 8.15, 1, 61.2, 70); course("z", 70.15, 1, -8, 3.3); course("z", 70.15, 1, 6.3, 8);
  course("x", -78.15, -1, 46, 56); course("x", -67.85, 1, 46, 50.2); course("x", -67.85, 1, 51.8, 56);
  course("x", -79.15, -1, 76, 84); course("x", -67.85, 1, 76, 79.4); course("x", -67.85, 1, 81, 84);
  course("x", -76.9, 1, 30, 32.2); course("x", -76.9, 1, 33.8, 36); course("z", 36.1, 1, -82, -77); course("z", 29.9, -1, -82, -77); course("x", -82.1, -1, 30, 36);
  // Belt boards where the gable meets the wall, on both red barns.
  for (const [axis, face, out, a, b, y] of [["x", -16.15, -1, 5.8, 26.2, 5], ["x", 4.15, 1, 5.8, 26.2, 5], ["z", 51.85, -1, -8.2, 8.2, 4.5], ["z", 70.15, 1, -8.2, 8.2, 4.5]] as const) {
    add(board({ axis }, a, b, y - 0.1, y + 0.1, face, face + out * 0.04, PAINT));
  }
  for (const [face, out] of [[5.85, -1], [26.15, 1]] as const) add(board({ axis: "z" }, -16.2, 4.2, 4.72, 4.92, face, face + out * 0.036, PAINT));
  for (const [face, out] of [[-8.15, -1], [8.15, 1]] as const) add(board({ axis: "x" }, 51.8, 70.2, 4.22, 4.42, face, face + out * 0.036, PAINT));
  // Hay doors high in the gables.
  const hayDoor = (axis: Axis, face: number, out: number, u: number, y: number) => {
    const w = 0.85, h = 1.6, t = 0.13, l = { axis }, f1 = face + out * 0.03, f2 = face + out * 0.055;
    add(board(l, u - w, u + w, y, y + h, face, f1, 0x74291f, "boards"));
    add(board(l, u - w - t, u - w, y - t, y + h + t, face, f2, PAINT), board(l, u + w, u + w + t, y - t, y + h + t, face, f2, PAINT));
    add(board(l, u - w, u + w, y - t, y, face, f2, PAINT), board(l, u - w, u + w, y + h, y + h + t, face, f2, PAINT), board(l, u - 0.05, u + 0.05, y, y + h, f1, f2, PAINT));
    const len = Math.hypot(w, h), a = Math.atan2(h, w), n = (f1 + f2) / 2;
    for (const s of [-1, 1]) add(axis === "x"
      ? { kind: "box", pos: [u + (s * w) / 2, y + h / 2, n], size: [len, 0.1, 0.02], rot: [0, 0, s * a], color: PAINT, detail: "planks" }
      : { kind: "box", pos: [n, y + h / 2, u + (s * w) / 2], size: [0.02, 0.1, len], rot: [-s * a, 0, 0], color: PAINT, detail: "planks" });
  };
  hayDoor("x", -16.15, -1, 16, 5.6);
  hayDoor("x", 4.15, 1, 16, 5.6);
  hayDoor("z", 51.85, -1, 0, 5.05);
  hayDoor("z", 70.15, 1, 0, 5.05);
  // Press shed: plates on the posts, and braces above head height.
  for (const z of [-69.5, -60.5]) {
    add(board({ axis: "x" }, 6.1, 14.4, 2.82, 3.0, z - 0.09, z + 0.09, DARK));
    for (const [x, ds] of [[6.5, [1]], [10.25, [-1, 1]], [14, [-1]]] as const) for (const d of ds) add(knee("x", x + d * 0.14, 2.84, z, d, 0.6, DARK));
  }
  for (const x of [6.5, 10.25, 14]) {
    add(board({ axis: "z" }, -69.4, -60.6, 2.85, 2.99, x - 0.07, x + 0.07, DARK));
    add(knee("z", -69.36, 2.86, x, 1, 0.6, DARK), knee("z", -60.64, 2.86, x, -1, 0.6, DARK));
  }
  // Machine shed: a beam over the open front.
  add(board({ axis: "x" }, 59.9, 76.1, 3.04, 3.24, -44.2, -44.04, DARK));
  // Lofts: joists under the boards and braces on the posts, over head height.
  for (let z = -15.3; z < -4.2; z += 1.1) add(board({ axis: "x" }, 20.45, 25.85, 2.21, 2.25, z - 0.05, z + 0.05, 0x4e3826));
  for (let z = -7.3; z < 1.9; z += 1.1) add(board({ axis: "x" }, 64.45, 69.85, 2.14, 2.18, z - 0.05, z + 0.05, 0x4e3826));
}

function silos(add: (...s: MapShape[]) => void): void {
  for (const [x, z, r, n, y0, y1, k] of [[32, -36, 3.5, 16, 1.05, 13.38, 2], [37.5, -27.5, 2.2, 12, 0.6, 8.98, 3]] as const) {
    // Seams on the corners of the polygon, and a hood over the eaves of the cone.
    for (let i = 0; i < n; i += k) {
      const a = (i / n) * Math.PI * 2;
      add({ kind: "box", pos: [x + Math.cos(a) * r, (y0 + y1) / 2, z + Math.sin(a) * r], size: [0.07, y1 - y0, 0.09], rot: [0, -a, 0], color: 0x83878a, detail: "metal" });
    }
    add({ kind: "cylinder", pos: [x, y1 + 0.02, z], radius: r + 0.1, height: 0.12, segments: n, color: 0x5f6568, detail: "metal" });
  }
}

/** Rods for the bulbs the map leaves floating: milking room, feed room, attic. */
function hangers(add: (...s: MapShape[]) => void): void {
  const rod = (x: number, z: number, y0: number, y1: number) => add({ kind: "cylinder", pos: [x, (y0 + y1) / 2, z], radius: 0.013, height: y1 - y0, segments: 6, color: 0x2a2624, detail: "metal" });
  rod(51, -73, 3.2, 4.7);
  rod(80, -72.5, 3.38, 4.68);
  rod(-20, 10, 6.29, 6.68);
  // Plates over the bulbs that sit right under a ceiling: machine shed, cellar.
  add(box(67, 3.49, -49, 0.42, 0.06, 0.24, 0x3b3936, "metal"));
  for (const [x, z] of [[-30.5, -6], [-18.5, -6.5], [-16.7, 3]] as const) add(box(x, -0.42, z, 0.26, 0.04, 0.26, 0x3b3936, "metal"));
}

/** Which way a model on a wall looks (its front is -Z). */
const N = 0, W = Math.PI / 2, S = Math.PI, E = -Math.PI / 2;
/** Lengths of gutter along an eaves board, from the middle outwards. */
const gutters = (n: number, length: number, y: number, at: (u: number) => readonly [number, number], yaw: number): Architecture["models"] =>
  Array.from({ length: n }, (_, i) => { const [x, z] = at((i - (n - 1) / 2) * length); return { model: "gutter", pos: [x, y, z] as Vec3, yaw, scale: length / 4 }; });

const MODELS: Architecture["models"] = [
  { model: "cupola", pos: [16, 9.27, -6], yaw: 0, scale: 1 },
  { model: "cupola", pos: [61, 7.97, 0], yaw: Math.PI / 2, scale: 0.85 },
  { model: "hoist", pos: [16, 7.75, -16.15], yaw: 0, scale: 1 },
  { model: "hoist", pos: [51.85, 6.95, 0], yaw: Math.PI / 2, scale: 0.9 },
  { model: "chimney-pots", pos: [-25.5, 7.72, 8.7], yaw: 0, scale: 1 },
  // Lamp fittings, round the glowing cubes of the map.
  { model: "lamp-shade", pos: [17, 4.8, -7], yaw: 0, scale: 1 },
  { model: "lamp-shade", pos: [61, 4.1, 0], yaw: 0, scale: 1 },
  { model: "lamp-shade", pos: [66, 4.35, -71.5], yaw: 0, scale: 1 },
  { model: "lamp-shade", pos: [51, 2.95, -73], yaw: 0, scale: 0.7 },
  { model: "lamp-shade", pos: [21, 2.75, -44.3], yaw: 0, scale: 0.45 },
  { model: "lamp-lantern", pos: [5.43, 2.85, -11], yaw: 0, scale: 1 },
  { model: "lamp-lantern", pos: [51.43, 3.65, -3], yaw: 0, scale: 1 },
  { model: "lamp-lantern", pos: [66, 4.05, -66.73], yaw: 0, scale: 1.12 },
  { model: "lamp-lantern", pos: [10.25, 3.55, -65], yaw: 0, scale: 1.12 },
  { model: "lamp-lantern", pos: [80, 3.15, -72.5], yaw: 0, scale: 1.12 },
  { model: "lamp-bracket", pos: [5.43, 2.85, -11], yaw: W, scale: 1 },
  { model: "lamp-bracket", pos: [51.43, 3.65, -3], yaw: W, scale: 1 },
  { model: "lamp-porch", pos: [-18.6, 2.75, 3.795], yaw: N, scale: 1 },
  { model: "lamp-cage", pos: [-17, 3.3, 11.6], yaw: 0, scale: 1 },
  { model: "lamp-cage", pos: [-20, 6.1, 10], yaw: 0, scale: 1 },
  { model: "lamp-flood", pos: [26.3, 7, -28.3], yaw: 0, scale: 1 },
  // Farmhouse.
  { model: "shutter", pos: [-24.45, 2.1, 3.875], yaw: N, scale: 1 },
  { model: "shutter", pos: [-22.55, 2.1, 3.875], yaw: N, scale: 1 },
  { model: "shutter", pos: [-12.45, 2.1, 3.875], yaw: N, scale: 1 },
  { model: "shutter-askew", pos: [-10.55, 2.1, 3.875], yaw: N, scale: 1 },
  { model: "shutter", pos: [-23.45, 2.1, 16.125], yaw: S, scale: 1 },
  { model: "shutter", pos: [-21.55, 2.1, 16.125], yaw: S, scale: 1 },
  { model: "shutter", pos: [-16.95, 2.1, 16.125], yaw: S, scale: 1 },
  { model: "shutter-askew", pos: [-15.0, 2.06, 16.125], yaw: S, scale: 1 },
  { model: "shutter", pos: [-26.125, 2.1, 5.55], yaw: W, scale: 1 },
  { model: "louvre", pos: [-26.125, 5.15, 10], yaw: W, scale: 1 },
  { model: "louvre", pos: [-7.875, 5.15, 10], yaw: E, scale: 1 },
  { model: "ivy-tall", pos: [-26.13, 0.6, 8.8], yaw: W, scale: 0.92 },
  { model: "ivy-low", pos: [-13.4, 0.6, 16.13], yaw: S, scale: 1 },
  { model: "loose-siding", pos: [-7.875, 2.75, 11.6], yaw: E, scale: 1 },
  { model: "loose-siding", pos: [-19.3, 2.9, 16.125], yaw: S, scale: 1 },
  // Barn.
  { model: "star-sign", pos: [26.15, 3.45, -5.6], yaw: E, scale: 1 },
  { model: "date-board", pos: [26.15, 3.35, -1], yaw: E, scale: 1 },
  { model: "horseshoe", pos: [9.5, 3.4, -16.15], yaw: N, scale: 1.2 },
  { model: "wagon-wheel", pos: [16.2, 3.3, 4.15], yaw: S, scale: 1 },
  { model: "repair-boards", pos: [13.6, 1.75, -16.15], yaw: N, scale: 1 },
  { model: "tin-patch", pos: [18.4, 1.2, 4.15], yaw: S, scale: 1 },
  { model: "ivy-low", pos: [19.3, 0.3, -16.16], yaw: N, scale: 1.25 },
  { model: "downpipe-barn", pos: [5.85, 0, 3.2], yaw: W, scale: 1 },
  { model: "downpipe-barn", pos: [26.15, 0, -15.2], yaw: E, scale: 1 },
  { model: "downpipe-barn", pos: [26.15, 0, 3.2], yaw: E, scale: 1 },
  // Stable.
  { model: "star-sign", pos: [70.15, 3.35, -2.6], yaw: E, scale: 0.85 },
  { model: "horseshoe", pos: [60.2, 2.85, 8.15], yaw: S, scale: 1.2 },
  { model: "wagon-wheel", pos: [60, 3.2, -8.15], yaw: N, scale: 0.95 },
  { model: "repair-boards", pos: [66.2, 1.6, 8.15], yaw: S, scale: 1 },
  { model: "tin-patch", pos: [67.2, 1.35, -8.15], yaw: N, scale: 1 },
  { model: "downpipe-stable", pos: [52.8, 0, -8.15], yaw: N, scale: 1 },
  { model: "downpipe-stable", pos: [69.2, 0, 8.15], yaw: S, scale: 1 },
  // Dairy, its milking room and its feed room.
  { model: "louvre", pos: [55.85, 6.6, -73.5], yaw: W, scale: 1 },
  { model: "louvre", pos: [76.15, 6.6, -73.5], yaw: E, scale: 1 },
  { model: "crosscut-saw", pos: [45.85, 2.75, -70.8], yaw: W, scale: 1 },
  { model: "scythe", pos: [74.2, 3.2, -66.85], yaw: S, scale: 1 },
  { model: "tin-patch", pos: [57.6, 1.7, -66.85], yaw: S, scale: 1 },
  { model: "repair-boards", pos: [84.15, 1.6, -76.6], yaw: E, scale: 1 },
  { model: "ivy-low", pos: [84.16, 0.3, -73.9], yaw: E, scale: 1 },
  { model: "downpipe-dairy", pos: [56.7, 0, -80.15], yaw: N, scale: 1 },
  { model: "downpipe-dairy", pos: [75.2, 0, -80.15], yaw: N, scale: 1 },
  { model: "stovepipe", pos: [48.6, 4.27, -70.6], yaw: 0, scale: 1 },
  // Pickers' hut, machine shed.
  { model: "crosscut-saw", pos: [33, 2.85, -76.9], yaw: S, scale: 1 },
  { model: "stovepipe", pos: [34.6, 3.46, -80.6], yaw: 0, scale: 1 },
  { model: "tin-patch", pos: [63.6, 1.5, -54.1], yaw: N, scale: 1.1 },
  { model: "tin-patch", pos: [59.9, 2.1, -51.2], yaw: W, scale: 1 },
];

/** Gutters on the eaves boards. The house has its own in the map. */
MODELS.push(
  ...gutters(5, 4, 4.885, (u) => [5.355, -6 + u], W), ...gutters(5, 4, 4.885, (u) => [26.645, -6 + u], E),
  ...gutters(4, 4.8, 4.385, (u) => [61 + u, -8.645], N), ...gutters(4, 4.8, 4.385, (u) => [61 + u, 8.645], S),
  ...gutters(5, 4, 4.775, (u) => [66 + u, -80.61], N),
);

// ------------------------------------------------------------------ wear

/** Outside walls for the weathering: rain runs down from the eaves (less under a gable), the ground splashes up over the foundation (`foot`: its top). */
const WORN: WornWall[] = (([
  [-26, -8, 4, 16, 0.125, 0.58, 3.4, "x"], [6, 26, -16, 4, 0.15, 0.35, 5, "z"], [52, 70, -8, 8, 0.15, 0.35, 4.5, "x"], [56, 76, -80, -67, 0.15, 0.35, 5, "x"],
  [46, 56, -78, -68, 0.15, 0.35, 3.2, "x"], [76, 84, -79, -68, 0.15, 0.35, 3.4, "x"], [30, 36, -82, -77, 0.1, 0.34, 2.6, "z"], [60, 76, -54, -44, 0.1, 0, 3.6, "x"],
]) as Array<[number, number, number, number, number, number, number, Axis]>).flatMap(([x0, x1, z0, z1, t, foot, eave, eaves]) => ([
  { axis: "x", at: z0 - t, out: -1, a: x0, b: x1 }, { axis: "x", at: z1 + t, out: 1, a: x0, b: x1 },
  { axis: "z", at: x0 - t, out: -1, a: z0, b: z1 }, { axis: "z", at: x1 + t, out: 1, a: z0, b: z1 },
] as const).map((w) => ({ ...w, foot, eave, rain: w.axis === eaves ? 1 : 0.6 })));

/** What runs down the wall below a fitting: half its width, how far, how strong. */
const STAINS: Record<string, readonly [Run["kind"], number, number, number]> = {
  "lamp-bracket": ["rust", 0.3, 1.3, 0.8], "tin-patch": ["rust", 0.6, 1.4, 0.9], "wagon-wheel": ["rust", 0.45, 2, 0.7], "star-sign": ["rain", 0.7, 1.6, 0.8],
  "date-board": ["rain", 0.8, 0.5, 0.6], louvre: ["rain", 0.55, 1.6, 0.8], "crosscut-saw": ["rust", 0.7, 1.4, 0.7], scythe: ["rust", 0.5, 1.6, 0.6], "repair-boards": ["rain", 0.7, 0.9, 0.7],
};

function runs(holes: readonly Hole[]): Run[] {
  const out: Run[] = [];
  // Under the sills outside.
  for (const h of holes) for (const side of [-1, 1] as const) {
    const at = h.at + (side * h.thick) / 2, u = (h.from + h.to) / 2;
    if (h.bottom < h.base + 0.1 || (h.axis === "x" ? isInside(u, at + side * 0.1) : isInside(at + side * 0.1, u))) continue;
    out.push({ kind: "rain", axis: h.axis, at, out: side, u, y: h.bottom - 0.08, w: (h.to - h.from) / 2 + 0.15, len: 1.5, much: 1 });
  }
  for (const m of MODELS) {
    const stain = STAINS[m.model], along = m.yaw === N || m.yaw === S;
    // (A bracket's origin is its lantern, 0.42 off the wall.)
    const side = m.yaw === N || m.yaw === W ? -1 : 1, at = (along ? m.pos[2] : m.pos[0]) - (m.model === "lamp-bracket" ? side * 0.42 : 0);
    if (stain) out.push({ kind: stain[0], axis: along ? "x" : "z", at, out: side, u: along ? m.pos[0] : m.pos[2], y: m.pos[1], w: stain[1] * m.scale, len: stain[2], much: stain[3] });
  }
  // Smoke above the flames: the lanterns and the living-room fire.
  out.push(
    { kind: "soot", axis: "z", at: 5.85, out: -1, u: -11, y: 3, w: 0.45, len: 1.5, much: 0.9 }, { kind: "soot", axis: "z", at: 51.85, out: -1, u: -3, y: 3.8, w: 0.45, len: 1.5, much: 0.9 },
    { kind: "soot", axis: "x", at: -66.85, out: 1, u: 66, y: 4.1, w: 0.5, len: 1.2, much: 0.9 }, { kind: "soot", axis: "x", at: 3.875, out: -1, u: -18.6, y: 2.85, w: 0.4, len: 1, much: 0.8 },
    { kind: "soot", axis: "z", at: -25.875, out: 1, u: 8.7, y: 1.7, w: 1.2, len: 2.2, much: 0.9 },
  );
  return out;
}
