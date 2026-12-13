import { block, box } from "./builders.js";
import type { MapShape } from "./types.js";

/**
 * Architectural detail kit (Milestone 7): visual-only trim that sits a few
 * centimetres proud of a wall, so it never changes collision (collide: false)
 * and never z-fights with the wall face. Walls are described like the
 * `wall()` builder does: an axis ("x" = the wall runs along X at fixed z),
 * the wall line `at`, its thickness, and which side is outside (+1 / -1).
 */
export interface WallRef {
  axis: "x" | "z";
  at: number;
  thickness: number;
  /** +1: outside is toward +z (axis "x") or +x (axis "z"); -1 the other way. */
  out: 1 | -1;
}

const PROUD = 0.035;

/** A box on a wall face: `u0..u1` along the wall, `y0..y1` up, `depth` out from the face. */
function onFace(w: WallRef, u0: number, u1: number, y0: number, y1: number, depth: number, color: number, side: 1 | -1 = w.out, extra: Partial<MapShape> = {}): MapShape {
  const face = w.at + side * (w.thickness / 2);
  const a = face, b = face + side * depth;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const shape = w.axis === "x" ? block(u0, y0, lo, u1, y1, hi, color, { collide: false }) : block(lo, y0, u0, hi, y1, u1, color, { collide: false });
  return { ...shape, ...extra } as MapShape;
}

/** A window frame (sill, head and jambs) around an opening, on one face. */
export function windowFrame(w: WallRef, center: number, width: number, bottom: number, top: number, color: number, side: 1 | -1 = w.out): MapShape[] {
  const t = 0.09, d = PROUD + 0.03;
  return [
    onFace(w, center - width / 2 - t, center + width / 2 + t, bottom - t * 1.3, bottom, d + 0.03, color, side), // sill
    onFace(w, center - width / 2 - t, center + width / 2 + t, top, top + t, d, color, side), // head
    onFace(w, center - width / 2 - t, center - width / 2, bottom, top, d, color, side),
    onFace(w, center + width / 2, center + width / 2 + t, bottom, top, d, color, side),
  ];
}

/** A dark streak of weathering running down a wall (under a window, from a gutter...). */
export function streak(w: WallRef, center: number, width: number, y0: number, y1: number, color: number, side: 1 | -1 = w.out): MapShape {
  return onFace(w, center - width / 2, center + width / 2, y0, y1, 0.012, color, side, { detail: "concrete" } as Partial<MapShape>);
}

/** A low stone foundation course along a wall's outside face. */
export function foundation(w: WallRef, u0: number, u1: number, height: number, color: number): MapShape {
  return onFace(w, u0, u1, 0, height, 0.08, color, w.out, { detail: "stone" } as Partial<MapShape>);
}

/** A vertical trim board at a building corner (covers both faces). */
export function cornerTrim(x: number, z: number, y0: number, y1: number, size: number, color: number): MapShape {
  return box(x, (y0 + y1) / 2, z, size, y1 - y0, size, color, { collide: false });
}

/** A board-and-batten panel with a cross brace (barn doors), proud of a wall face. */
export function bracedPanel(w: WallRef, u0: number, u1: number, y0: number, y1: number, color: number, brace: number): MapShape[] {
  const out: MapShape[] = [onFace(w, u0, u1, y0, y1, 0.06, color, w.out, { detail: "boards" } as Partial<MapShape>)];
  const t = 0.12;
  out.push(onFace(w, u0, u1, y0, y0 + t, 0.1, brace), onFace(w, u0, u1, y1 - t, y1, 0.1, brace), onFace(w, u0, u1, (y0 + y1) / 2 - t / 2, (y0 + y1) / 2 + t / 2, 0.1, brace));
  out.push(onFace(w, u0, u0 + t, y0, y1, 0.1, brace), onFace(w, u1 - t, u1, y0, y1, 0.1, brace));
  // Diagonal brace across the lower half (a rotated thin box).
  const mu = (u0 + u1) / 2, my = (y0 + (y0 + y1) / 2) / 2;
  const len = Math.hypot(u1 - u0, (y1 - y0) / 2), ang = Math.atan2((y1 - y0) / 2, u1 - u0);
  const face = w.at + w.out * (w.thickness / 2 + 0.09);
  out.push(w.axis === "x"
    ? box(mu, my, face, len, t, 0.03, brace, { collide: false, rot: [0, 0, ang] })
    : box(face, my, mu, 0.03, t, len, brace, { collide: false, rot: [ang, 0, 0] }));
  return out;
}
