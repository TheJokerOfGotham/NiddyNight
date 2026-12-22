import * as THREE from "three";
import type { MapDefinition, MapShape, Rect } from "@niddynight/shared";

/**
 * The minimap's picture: the farm from straight above, painted once from the
 * same map data the scene is built from (every wall, roof, tree and fence in
 * its own colour, lower things first), with woods all round so the farm never
 * ends in a straight edge. All in greys: colour belongs to the marks on top. Static geometry only: props are left out, because
 * where they stand would give disguises away.
 */

/** The two pictures: how much ground is painted beyond the fence, in metres (round the player: more than is seen from the fence), and how finely. */
const PICTURES = { around: { woods: 46, scale: 5 }, whole: { woods: 14, scale: 10 } } as const;
export type MapPicture = keyof typeof PICTURES;
/** The one hue of the finished picture (only its lightness varies). */
const TONE = "#696a6d";
/** Underground: metres painted round the rooms (more than is seen from them), pixels a metre, and its greys. */
const UNDER = { around: 24, scale: 12, earth: "#0b0c10", wall: "#d5d6da", floor: "#5b5c61", stairs: "#8f9095", step: "#3a3b40", thing: "#3f4045" } as const;

const COLORS = { woods: "#16241c", woodsTree: ["#1d3226", "#22392b", "#192b21"], grass: "#30492f", grassPatch: ["#36512f", "#2b4430"], dirt: "#6a5539", corn: "#6d6a2c", cornTip: ["#a3963f", "#8b8437"] } as const;

export interface MinimapGround {
  canvas: HTMLCanvasElement;
  /** What the picture covers, in map metres. */
  rect: Rect;
}

const painted = new Map<string, { map: MapDefinition; ground: MinimapGround }>();

/** The picture of a map (painted the first time, then reused by every room). */
export function minimapGround(map: MapDefinition, picture: MapPicture): MinimapGround {
  let p = painted.get(picture);
  if (p?.map !== map) painted.set(picture, (p = { map, ground: paint(map, PICTURES[picture]) }));
  return p.ground;
}

/** The same map one level down: rooms, passages and stairs, with the surface faint around them to know where you are. */
export function undergroundPicture(map: MapDefinition, picture: MapPicture): MinimapGround {
  const key = `${picture} underground`;
  let p = painted.get(key);
  if (p?.map !== map) painted.set(key, (p = { map, ground: paintUnderground(map, picture) }));
  return p.ground;
}

function paintUnderground(map: MapDefinition, picture: MapPicture): MinimapGround {
  const u = map.underground!, surface = minimapGround(map, picture), all = [...u.spaces, ...u.stairs];
  // Round the player: only the part of the farm that can be seen from down there, painted finer.
  const rect: Rect = picture === "whole" ? surface.rect : {
    minX: Math.min(...all.map((r) => r.minX)) - UNDER.around, maxX: Math.max(...all.map((r) => r.maxX)) + UNDER.around,
    minZ: Math.min(...all.map((r) => r.minZ)) - UNDER.around, maxZ: Math.max(...all.map((r) => r.maxZ)) + UNDER.around,
  };
  const { canvas, ctx } = sheet(rect, UNDER.scale);
  ctx.fillStyle = UNDER.earth;
  ctx.fillRect(rect.minX, rect.minZ, rect.maxX - rect.minX, rect.maxZ - rect.minZ);
  const s = surface.rect;
  ctx.globalAlpha = 0.3;
  ctx.drawImage(surface.canvas, s.minX, s.minZ, s.maxX - s.minX, s.maxZ - s.minZ);
  ctx.globalAlpha = 1;
  const boxes = (list: Rect[]) => { ctx.beginPath(); for (const r of list) ctx.rect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ); };
  // Walls first, all of them, then the floors over their inner half: rooms and passages join up.
  boxes(all);
  ctx.strokeStyle = UNDER.wall;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  boxes(u.spaces);
  ctx.fillStyle = UNDER.floor;
  ctx.fill();
  boxes(u.stairs);
  ctx.fillStyle = UNDER.stairs;
  ctx.fill();
  // Steps across the way you walk.
  ctx.strokeStyle = UNDER.step;
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  for (const r of u.stairs) {
    const alongX = r.maxX - r.minX > r.maxZ - r.minZ;
    for (let a = (alongX ? r.minX : r.minZ) + 0.5; a < (alongX ? r.maxX : r.maxZ); a += 0.6) {
      if (alongX) { ctx.moveTo(a, r.minZ); ctx.lineTo(a, r.maxZ); }
      else { ctx.moveTo(r.minX, a); ctx.lineTo(r.maxX, a); }
    }
  }
  ctx.stroke();
  // What stands in the rooms (built things only, no props), not what hangs from the ceiling.
  ctx.fillStyle = UNDER.thing;
  for (const shape of map.shapes) {
    const [x, y, z] = shape.pos;
    if (shape.visible === false || y < u.floorY || y > u.floorY + 1.4 || !u.spaces.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ)) continue;
    ctx.beginPath();
    outline(shape).points.forEach(([px, pz], i) => (i ? ctx.lineTo(px, pz) : ctx.moveTo(px, pz)));
    ctx.fill();
  }
  return { canvas, rect };
}

/** An empty picture of `rect`, drawn on in map metres. */
function sheet(rect: Rect, scale: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = (rect.maxX - rect.minX) * scale;
  canvas.height = (rect.maxZ - rect.minZ) * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.translate(-rect.minX, -rect.minZ);
  return { canvas, ctx };
}

function paint(map: MapDefinition, { woods, scale }: { woods: number; scale: number }): MinimapGround {
  const b = map.bounds;
  const rect: Rect = { minX: b.minX - woods, maxX: b.maxX + woods, minZ: b.minZ - woods, maxZ: b.maxZ + woods };
  const { canvas, ctx } = sheet(rect, scale);
  const fillRect = (r: Rect, color: string) => { ctx.fillStyle = color; ctx.fillRect(r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ); };
  const dot = (x: number, z: number, r: number, color: string) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2); ctx.fill(); };
  const rnd = random(7);
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;

  // The farm's grass, a little uneven, then the woods around it.
  fillRect(rect, COLORS.woods);
  fillRect(b, COLORS.grass);
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
  ctx.clip();
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 260; i++) dot(b.minX + rnd() * (b.maxX - b.minX), b.minZ + rnd() * (b.maxZ - b.minZ), 1.5 + rnd() * 4, pick(COLORS.grassPatch));
  ctx.restore();
  for (let i = 0, n = ((rect.maxX - rect.minX) * (rect.maxZ - rect.minZ)) / 17.5; i < n; i++) {
    const x = rect.minX + rnd() * (rect.maxX - rect.minX), z = rect.minZ + rnd() * (rect.maxZ - rect.minZ), r = 1.6 + rnd() * 1.8;
    if (x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r) continue;
    dot(x, z, r, pick(COLORS.woodsTree));
  }

  // Bare ground and paths.
  for (const p of map.decor.groundPatches) fillRect(p.rect, css(p.color, 1.1));
  ctx.strokeStyle = COLORS.dirt;
  ctx.lineCap = ctx.lineJoin = "round";
  for (const p of map.decor.dirtPaths) {
    ctx.lineWidth = p.halfWidth * 2;
    ctx.beginPath();
    p.points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.stroke();
  }

  // Corn, cell by cell, so its paths and clearings show.
  for (const c of map.decor.corn) {
    fillRect(c, COLORS.corn);
    for (let x = c.minX + 0.5; x < c.maxX; x += 1) for (let z = c.minZ + 0.5; z < c.maxZ; z += 1) dot(x + (rnd() - 0.5) * 0.4, z + (rnd() - 0.5) * 0.4, 0.34, pick(COLORS.cornTip));
  }

  // Everything built or grown, from the lowest top to the highest.
  const things = map.shapes.filter((s) => s.visible !== false && !(s.kind === "box" && s.surface === "ground")).map(outline).filter((t) => t.top > 0.12).sort((p, q) => p.top - q.top);
  for (const t of things) {
    ctx.beginPath();
    t.points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.closePath();
    ctx.fillStyle = css(t.color, t.shade);
    ctx.fill();
    // Fences and walls are thinner than a pixel from up here: give them some body.
    ctx.lineWidth = t.span < 0.5 ? 0.4 : 0.15;
    ctx.strokeStyle = t.span < 0.5 ? css(t.color, t.shade) : "rgba(0, 0, 0, 0.35)";
    ctx.stroke();
  }
  // More contrast (the picture is small, over a dark scene), then down to one hue: how light everything is stays, its colour goes.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "overlay";
  ctx.globalAlpha = 0.6;
  ctx.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = "color-dodge";
  ctx.globalAlpha = 0.3;
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
  ctx.globalCompositeOperation = "color";
  fillRect(rect, TONE);
  return { canvas, rect };
}

interface Outline { points: Array<[number, number]>; top: number; color: number; shade: number; span: number }

const m = new THREE.Matrix4(), e = new THREE.Euler(), v = new THREE.Vector3();
/** The light on the picture: from the north-west, so the two sides of a roof differ. */
const LIGHT = new THREE.Vector3(-0.5, 0.8, -0.35).normalize();

/** A shape seen from above: its outline, how high it reaches and how much light its top gets. */
function outline(s: MapShape): Outline {
  m.makeRotationFromEuler(e.set(s.rot?.[0] ?? 0, s.rot?.[1] ?? 0, s.rot?.[2] ?? 0)).setPosition(s.pos[0], s.pos[1], s.pos[2]);
  const flat: Array<[number, number]> = [];
  let top = -Infinity;
  for (const p of corners(s)) {
    v.set(p[0], p[1], p[2]).applyMatrix4(m);
    top = Math.max(top, v.y);
    flat.push([v.x, v.z]);
  }
  const light = Math.max(0, v.set(0, 1, 0).transformDirection(m).dot(LIGHT));
  const points = hull(flat);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  return {
    points, top, color: s.kind === "box" ? s.topColor ?? s.color : s.color, // Cones (tree tops, silo roofs) catch light all round.
    shade: s.kind === "cylinder" && s.radiusTop === 0 ? 1.7 : 0.75 + light * 0.75,
    span: Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)),
  };
}

function corners(s: MapShape): Array<[number, number, number]> {
  const box = (x: number, y0: number, y1: number, z: number): Array<[number, number, number]> => [-x, x].flatMap((a) => [y0, y1].flatMap((h) => [-z, z].map((c): [number, number, number] => [a, h, c])));
  switch (s.kind) {
    case "box": return box(s.size[0] / 2, -s.size[1] / 2, s.size[1] / 2, s.size[2] / 2);
    case "prism": return [-s.depth / 2, s.depth / 2].flatMap((z): Array<[number, number, number]> => [[-s.width / 2, 0, z], [s.width / 2, 0, z], [0, s.height, z]]);
    case "ramp": return box(s.length / 2, 0, Math.max(s.heightLow, s.heightHigh), s.width / 2);
    case "hip": return box(s.length / 2, 0, s.wall, s.width / 2);
    case "cylinder": return Array.from({ length: s.segments * 2 }, (_, i) => {
      const a = (i / s.segments) * Math.PI * 2, up = i >= s.segments, r = up ? s.radiusTop ?? s.radius : s.radius;
      return [Math.cos(a) * r, (up ? 1 : -1) * s.height / 2, Math.sin(a) * r];
    });
  }
}

/** Convex hull (monotone chain). */
function hull(pts: Array<[number, number]>): Array<[number, number]> {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2]!, b = out[out.length - 1]!;
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-9) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

function css(color: number, k: number): string {
  const c = (shift: number) => Math.min(255, Math.round(((color >> shift) & 255) * k));
  return `rgb(${c(16)}, ${c(8)}, ${c(0)})`;
}

/** A small repeatable random source: the picture is the same every time. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
