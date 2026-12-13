import { subtractRects } from "./geometry.js";
import type { BoxShape, CylinderShape, MapShape, PrismShape, Rect, Vec3 } from "./types.js";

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
  opts: { segments?: number; radiusTop?: number; rot?: Vec3; collide?: boolean; emissive?: boolean; lightGroup?: string; detail?: string } = {},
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
 * Straight staircase made of solid blocks (each block runs from the floor to
 * its step height and extends to the top end), which Rapier's autostep climbs
 * reliably. `from`/`to` are positions along `axis` of the bottom and top ends;
 * `across` is the [min, max] extent on the other horizontal axis.
 */
export function stairs(
  axis: "x" | "z", from: number, to: number, across: [number, number], baseY: number, topY: number,
  steps: number, color: number,
): BoxShape[] {
  const out: BoxShape[] = [];
  const rise = (topY - baseY) / steps;
  const dir = Math.sign(to - from);
  const tread = Math.abs(to - from) / steps;
  for (let i = 1; i <= steps; i++) {
    const s = from + dir * (i - 1) * tread;
    const u0 = Math.min(s, to), u1 = Math.max(s, to);
    const y1 = baseY + rise * i;
    out.push(axis === "x"
      ? block(u0, baseY, across[0], u1, y1, across[1], color)
      : block(across[0], baseY, u0, across[1], y1, u1, color));
  }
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
    return { ...p, pos, rot: [r[0], r[1] + rotY, r[2]] as Vec3 };
  });
}
