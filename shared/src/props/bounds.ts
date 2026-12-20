import { cylinderPoints, eulerToQuat, hipPoints, prismPoints, quantize, rampPoints } from "../map/geometry.js";
import type { MapShape } from "../map/types.js";

type Quat = { x: number; y: number; z: number; w: number };

/** Rotates (x, y, z) by unit quaternion q. */
export function rotateByQuat(q: Quat, x: number, y: number, z: number): [number, number, number] {
  // v' = v + 2w(q×v) + 2q×(q×v)
  const cx = q.y * z - q.z * y, cy = q.z * x - q.x * z, cz = q.x * y - q.y * x;
  const dx = q.y * cz - q.z * cy, dy = q.z * cx - q.x * cz, dz = q.x * cy - q.y * cx;
  return [x + 2 * (q.w * cx + dx), y + 2 * (q.w * cy + dy), z + 2 * (q.w * cz + dz)];
}

/** Every vertex of a shape in its parent's space (the same vertices the client renders). */
export function shapeVertices(shape: MapShape): Array<[number, number, number]> {
  let local: number[];
  if (shape.kind === "box") {
    const [hx, hy, hz] = [shape.size[0] / 2, shape.size[1] / 2, shape.size[2] / 2];
    local = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) local.push(sx * hx, sy * hy, sz * hz);
  } else if (shape.kind === "cylinder") {
    local = cylinderPoints(shape);
    // Cap centres are on the hull already; nothing else to add.
  } else if (shape.kind === "ramp") {
    local = rampPoints(shape);
  } else if (shape.kind === "hip") {
    local = hipPoints(shape);
  } else {
    local = prismPoints(shape);
  }
  const q = eulerToQuat(shape.rot);
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < local.length; i += 3) {
    const [x, y, z] = rotateByQuat(q, local[i]!, local[i + 1]!, local[i + 2]!);
    out.push([x + shape.pos[0], y + shape.pos[1], z + shape.pos[2]]);
  }
  return out;
}

/** Scales a shape about the origin (positions and dimensions). */
export function scaleShape(shape: MapShape, s: number): MapShape {
  const pos = [shape.pos[0] * s, shape.pos[1] * s, shape.pos[2] * s] as const;
  switch (shape.kind) {
    case "box":
      return { ...shape, pos, size: [shape.size[0] * s, shape.size[1] * s, shape.size[2] * s] };
    case "cylinder":
      return { ...shape, pos, radius: shape.radius * s, height: shape.height * s, ...(shape.radiusTop !== undefined ? { radiusTop: shape.radiusTop * s } : {}) };
    case "prism":
      return { ...shape, pos, width: shape.width * s, height: shape.height * s, depth: shape.depth * s };
    case "ramp":
      return { ...shape, pos, length: shape.length * s, width: shape.width * s, heightLow: shape.heightLow * s, heightHigh: shape.heightHigh * s };
    case "hip":
      return { ...shape, pos, length: shape.length * s, width: shape.width * s, wall: shape.wall * s };
  }
}

/**
 * Half extents of a set of shapes along the local X and Z axes about the origin (the box a
 * prop's collision uses when it is not round): the largest |x| and |z| of any vertex.
 */
export function boxExtents(shapes: readonly MapShape[]): { hx: number; hz: number } {
  let hx = 0, hz = 0;
  for (const sh of shapes) {
    for (const [x, , z] of shapeVertices(sh)) {
      hx = Math.max(hx, Math.abs(x));
      hz = Math.max(hz, Math.abs(z));
    }
  }
  return { hx, hz };
}

/**
 * Bounds of a set of shapes around the vertical axis through the origin:
 * the max horizontal distance of any vertex (radius) and the vertical range.
 */
export function axialBounds(shapes: readonly MapShape[]): { radius: number; minY: number; maxY: number } {
  let radius = 0, minY = Infinity, maxY = -Infinity;
  for (const sh of shapes) {
    for (const [x, y, z] of shapeVertices(sh)) {
      radius = Math.max(radius, quantize(Math.hypot(x, z)));
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { radius, minY, maxY };
}
