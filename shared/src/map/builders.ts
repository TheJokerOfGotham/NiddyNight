import { subtractRects } from "./geometry.js";
import type { BoxShape, CylinderShape, MapShape, PrismShape, Rect, SkinRef, Vec3 } from "./types.js";

/**
 * Small, composable helpers that turn architectural intent ("a wall with a door
 * here") into primitive shapes. They only produce data.
 */

type Extra = Partial<Pick<BoxShape, "collide" | "visible" | "emissive" | "lightGroup" | "detail" | "topColor" | "surface" | "rot">>;

/** Axis-aligned box from min/max corners. */
export function block(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, color: number, extra: Extra = {}): BoxShape {
  return {
    kind: "box",
    pos: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
    size: [maxX - minX, maxY - minY, maxZ - minZ],
    color,
    ...extra,
  };
}

/** Box from centre + size. */
export function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, extra: Extra = {}): BoxShape {
  return { kind: "box", pos: [x, y, z], size: [w, h, d], color, ...extra };
}

export function cylinder(
  x: number, y: number, z: number, radius: number, height: number, color: number,
  opts: { segments?: number; radiusTop?: number; rot?: Vec3; collide?: boolean; emissive?: boolean; lightGroup?: string; detail?: string; slippery?: boolean } = {},
): CylinderShape {
  const { segments = 10, ...rest } = opts;
  return { kind: "cylinder", pos: [x, y, z], radius, height, segments, color, ...rest };
}

export function prism(x: number, y: number, z: number, width: number, height: number, depth: number, color: number, rot?: Vec3): PrismShape {
  return { kind: "prism", pos: [x, y, z], width, height, depth, color, ...(rot ? { rot } : {}) };
}

/** An opening in a wall, in wall-local coordinates (along the wall; heights relative to wall base). */
export interface Opening {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

export const door = (center: number, width = 1.1, height = 2.3): Opening => ({
  from: center - width / 2, to: center + width / 2, bottom: 0, top: height,
});
export const windowAt = (center: number, width = 1.2, bottom = 1.0, top = 2.2): Opening => ({
  from: center - width / 2, to: center + width / 2, bottom, top,
});

/**
 * A wall running along X (at fixed z) or along Z (at fixed x), from `a` to `b`,
 * base `y0`, height `h`, with openings. Produces full-height pieces between
 * openings plus lintels/sills around them.
 */
export function wall(
  axis: "x" | "z", at: number, a: number, b: number, y0: number, h: number, thickness: number,
  color: number, openings: Opening[] = [],
): BoxShape[] {
  const out: BoxShape[] = [];
  const t = thickness / 2;
  const piece = (u0: number, u1: number, v0: number, v1: number) => {
    if (u1 - u0 < 1e-3 || v1 - v0 < 1e-3) return;
    out.push(axis === "x"
      ? block(u0, y0 + v0, at - t, u1, y0 + v1, at + t, color)
      : block(at - t, y0 + v0, u0, at + t, y0 + v1, u1, color));
  };
  const sorted = [...openings].sort((p, q) => p.from - q.from);
  let cursor = a;
  for (const o of sorted) {
    piece(cursor, o.from, 0, h);
    piece(o.from, o.to, 0, o.bottom);
    piece(o.from, o.to, o.top, h);
    cursor = o.to;
  }
  piece(cursor, b, 0, h);
  return out;
}

/**
 * Straight staircase. The steps are only drawn (collide: false); players walk on one invisible
 * ramp through the middle of the treads (plus a flat block for the last half tread), so climbing
 * is smooth instead of a series of autosteps. The ramp is within half a rise (~0.12 m) of every
 * tread. `from`/`to` are positions along `axis` of the bottom and top ends; `across` is the
 * [min, max] extent on the other horizontal axis.
 */
export function stairs(
  axis: "x" | "z", from: number, to: number, across: [number, number], baseY: number, topY: number,
  steps: number, color: number,
): MapShape[] {
  const out: MapShape[] = [];
  const rise = (topY - baseY) / steps;
  const dir = Math.sign(to - from);
  const tread = Math.abs(to - from) / steps;
  for (let i = 1; i <= steps; i++) {
    const s = from + dir * (i - 1) * tread;
    const u0 = Math.min(s, to), u1 = Math.max(s, to);
    const y1 = baseY + rise * i;
    out.push(axis === "x"
      ? block(u0, baseY, across[0], u1, y1, across[1], color, { collide: false })
      : block(across[0], baseY, u0, across[1], y1, u1, color, { collide: false }));
  }
  // The ramp runs along the line through the tread midpoints, from the first riser to the middle of the top tread.
  const runEnd = to - dir * tread / 2;
  const mid = (from + runEnd) / 2;
  const acrossMid = (across[0] + across[1]) / 2;
  // Local +x of a ramp is its uphill direction: yaw 0 = +x, PI = -x, -PI/2 = +z, PI/2 = -z.
  const yaw = axis === "x" ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
  out.push({
    kind: "ramp",
    pos: axis === "x" ? [mid, baseY, acrossMid] : [acrossMid, baseY, mid],
    rot: [0, yaw, 0],
    length: Math.abs(runEnd - from),
    width: across[1] - across[0],
    heightLow: rise / 2,
    heightHigh: topY - baseY,
    color,
    visible: false,
  });
  // Last half tread: flat, at the top level.
  const t0 = Math.min(runEnd, to), t1 = Math.max(runEnd, to);
  out.push(axis === "x"
    ? block(t0, baseY, across[0], t1, topY, across[1], color, { visible: false })
    : block(across[0], baseY, t0, across[1], topY, t1, color, { visible: false }));
  return out;
}

/** Horizontal slab covering `area` between y0 and y1, with rectangular holes. */
export function slab(area: Rect, y0: number, y1: number, color: number, holes: Rect[] = [], extra: Extra = {}): BoxShape[] {
  return subtractRects(area, holes).map((r) => block(r.minX, y0, r.minZ, r.maxX, y1, r.maxZ, color, extra));
}

/**
 * Two-sided pitched roof over `area`. The ridge runs along `ridgeAxis` through
 * the centre; the underside meets `baseY` at the eaves and `baseY + rise` at the ridge.
 */
export function gableRoof(area: Rect, ridgeAxis: "x" | "z", baseY: number, rise: number, thickness: number, overhang: number, color: number): BoxShape[] {
  const out: BoxShape[] = [];
  // Work in (u = across-ridge coordinate, y); w = along-ridge.
  const [u0, u1, w0, w1] = ridgeAxis === "x"
    ? [area.minZ, area.maxZ, area.minX, area.maxX]
    : [area.minX, area.maxX, area.minZ, area.maxZ];
  const uc = (u0 + u1) / 2;
  const half = (u1 - u0) / 2;
  const len = Math.hypot(half, rise);
  const wLen = w1 - w0 + overhang * 2;
  const wc = (w0 + w1) / 2;
  for (const side of [-1, 1] as const) {
    const eave = side < 0 ? u0 : u1;
    // Unit direction from eave up to ridge, in (u, y).
    const du = (uc - eave) / len, dy = rise / len;
    // Underside segment, extended past the eave by the overhang.
    const su = eave - du * overhang, sy = baseY - dy * overhang;
    const mu = (su + uc) / 2, my = (sy + baseY + rise) / 2;
    // Upward normal of the slope.
    const nu = -dy * Math.sign(du), ny = Math.abs(du);
    const cu = mu + (nu * thickness) / 2, cy = my + (ny * thickness) / 2;
    const L = len + overhang;
    if (ridgeAxis === "x") {
      // Slope lies in the (z, y) plane: rotate about X so local +Z follows (du, dy).
      const a = Math.atan2(-dy, du);
      out.push({ kind: "box", pos: [wc, cy, cu], size: [wLen, thickness, L], rot: [a, 0, 0], color });
    } else {
      // Slope lies in the (x, y) plane: rotate about Z so local +X follows (du, dy).
      const b = Math.atan2(dy, du);
      out.push({ kind: "box", pos: [cu, cy, wc], size: [L, thickness, wLen], rot: [0, 0, b], color });
    }
  }
  return out;
}

/**
 * Places a furniture "kit" (pieces defined around a local origin, facing -Z)
 * at a world position with a rotation about Y.
 */
export function place(pieces: MapShape[], x: number, y: number, z: number, rotY = 0): MapShape[] {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return pieces.map((p) => {
    const [lx, ly, lz] = p.pos;
    // Rotation about Y: x' = x cos + z sin, z' = -x sin + z cos (Three.js convention).
    const pos: Vec3 = [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const r = p.rot ?? [0, 0, 0];
    const out = { ...p, pos, rot: [r[0], r[1] + rotY, r[2]] as Vec3 };
    if (!p.skin) return out;
    const [sx, sy, sz] = p.skin.pos;
    const skin: SkinRef = { ...p.skin, pos: [x + sx * c + sz * s, y + sy, z - sx * s + sz * c], yaw: p.skin.yaw + rotY };
    return { ...out, skin };
  });
}

/**
 * Marks a kit (built round its local origin, facing -Z) as drawn by a model. Emissive pieces keep
 * being drawn as shapes: they belong to the switchable lights. Collision is unchanged.
 */
export function skinned(model: string, pieces: MapShape[], scale = 1): MapShape[] {
  const skin: SkinRef = { model, pos: [0, 0, 0], yaw: 0, scale };
  return pieces.map((p) => (p.emissive ? p : { ...p, skin }));
}
