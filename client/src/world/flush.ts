import { eulerToQuat, type MapShape, type Vec3 } from "@niddynight/shared";

/** How far one of two surfaces in the same plane is moved out (m): enough for the depth buffer at 50 m, too little to see. */
const LIFT = 0.0035;
/** Closer than this, two parallel faces count as one plane. */
const SAME = 0.0015;
const CELL = 2;

/** An upright, unturned box: six numbers, lower corner first. */
type Bounds = readonly [number, number, number, number, number, number];
type Rect = [number, number, number, number];

const NO_TURN: Vec3 = [0, 0, 0];

/** Bounds of a box that lies along the world's axes (quarter turns included), else null. */
function straight(s: MapShape): { bounds: Bounds; quarter: boolean } | null {
  if (s.kind !== "box") return null;
  const [rx, ry, rz] = s.rot ?? NO_TURN, turns = ry / (Math.PI / 2);
  if (Math.abs(rx) > 1e-6 || Math.abs(rz) > 1e-6 || Math.abs(turns - Math.round(turns)) > 1e-5) return null;
  const quarter = Math.round(turns) % 2 !== 0;
  const [w, h, d] = quarter ? [s.size[2], s.size[1], s.size[0]] : s.size, [x, y, z] = s.pos;
  return { bounds: [x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2], quarter };
}

/** Everything drawn as a plain box, to ask whether a face is hidden behind others. Exact: no samples. */
export class Cover {
  private readonly cells = new Map<number, Bounds[]>();

  constructor(shapes: Iterable<MapShape>) {
    for (const s of shapes) {
      const b = s.visible === false || s.emissive ? null : straight(s)?.bounds;
      if (!b) continue;
      for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[3] / CELL); i++) for (let k = Math.floor(b[2] / CELL); k <= Math.floor(b[5] / CELL); k++) {
        const list = this.cells.get(i * 4096 + k);
        if (list) list.push(b); else this.cells.set(i * 4096 + k, [b]);
      }
    }
  }

  /** Is the rectangle (on the two axes after `axis`) at height `at` along `axis` inside boxes all over? */
  covers(axis: number, at: number, rect: Rect): boolean {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const x0 = axis === 0 ? at : rect[u === 0 ? 0 : 1], x1 = axis === 0 ? at : rect[u === 0 ? 2 : 3], z0 = axis === 2 ? at : rect[u === 2 ? 0 : 1], z1 = axis === 2 ? at : rect[u === 2 ? 2 : 3];
    let open: Rect[] = [rect];
    const i1 = Math.floor(x1 / CELL), k1 = Math.floor(z1 / CELL);
    for (let i = Math.floor(x0 / CELL); i <= i1; i++) for (let k = Math.floor(z0 / CELL); k <= k1; k++) {
      const list = this.cells.get(i * 4096 + k);
      if (!list) continue;
      for (const b of list) {
        if (b[axis]! >= at || b[axis + 3]! <= at || b[u]! >= rect[2] || b[u + 3]! <= rect[0] || b[v]! >= rect[3] || b[v + 3]! <= rect[1]) continue;
        const l0 = b[u]! - 1e-5, m0 = b[v]! - 1e-5, l1 = b[u + 3]! + 1e-5, m1 = b[v + 3]! + 1e-5;
        const next: Rect[] = [];
        for (const r of open) {
          if (l0 >= r[2] || l1 <= r[0] || m0 >= r[3] || m1 <= r[1]) { next.push(r); continue; }
          if (r[0] < l0) next.push([r[0], r[1], l0, r[3]]);
          if (r[2] > l1) next.push([l1, r[1], r[2], r[3]]);
          const a = Math.max(r[0], l0), c = Math.min(r[2], l1);
          if (r[1] < m0) next.push([a, r[1], c, m0]);
          if (r[3] > m1) next.push([a, m1, c, r[3]]);
        }
        open = next;
        if (open.length === 0) return true;
      }
    }
    return false;
  }

  /** Which sides of a box can't be seen, as [-x, +x, -y, +y, -z, +z] of the box itself. */
  hidden(s: MapShape): boolean[] {
    const b = straight(s), out = [false, false, false, false, false, false];
    if (!b) return out;
    const turns = ((Math.round((s.rot?.[1] ?? 0) / (Math.PI / 2)) % 4) + 4) % 4, e = b.bounds;
    // Own +x and +z in the world, after 0 to 3 quarter turns about Y (as three.js turns).
    const own = [[0, 1], [2, -1], [0, -1], [2, 1]][turns]!, side = [[2, 1], [0, 1], [2, -1], [0, -1]][turns]!;
    for (const axis of [0, 1, 2]) for (const sign of [-1, 1]) {
      const [k, dir] = (axis === 0 ? own : axis === 2 ? side : [1, 1]) as [number, number], up = sign * dir > 0, u = (k + 1) % 3, v = (k + 2) % 3;
      out[axis * 2 + (sign > 0 ? 1 : 0)] = this.covers(k, up ? e[k + 3]! + 0.0005 : e[k]! - 0.0005, [e[u]!, e[v]!, e[u + 3]!, e[v + 3]!]);
    }
    return out;
  }
}

interface Side { frame: number; shape: number; axis: number; sign: number; at: number; rect: Rect; size: number }

/**
 * Where two shapes show a surface in the same plane, the GPU can't tell which is in front and the
 * picture flickers. The smaller of the two is drawn a few millimetres proud, as if laid on the other.
 * Same order, same indices; collision never sees it.
 */
export function separate(shapes: readonly MapShape[], cover: Cover): MapShape[] {
  const sides: Side[] = [];
  const frames = new Map<string, { id: number; m: readonly number[] | null }>([["", { id: 0, m: null }]]);
  shapes.forEach((s, shape) => {
    if (s.visible === false || s.skin || (s.kind !== "box" && s.kind !== "cylinder")) return;
    const own = straight(s), rot = s.rot ?? NO_TURN, level = own || (s.kind === "cylinder" && Math.abs(rot[0]) + Math.abs(rot[2]) < 1e-6);
    const name = level ? "" : rot.map((v) => v.toFixed(5)).join();
    let frame = frames.get(name);
    if (!frame) frames.set(name, (frame = { id: frames.size, m: unturn(rot) }));
    const m = frame.m, at = m ? [0, 1, 2].map((k) => m[k * 3]! * s.pos[0] + m[k * 3 + 1]! * s.pos[1] + m[k * 3 + 2]! * s.pos[2]) : s.pos;
    // Caps of a cylinder: the square inside its circle.
    const r = s.kind === "cylinder" ? Math.max(s.radius, s.radiusTop ?? 0) * 0.7 : 0;
    const half = s.kind === "cylinder" ? [r, s.height / 2, r] : own?.quarter ? [s.size[2] / 2, s.size[1] / 2, s.size[0] / 2] : [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2];
    for (let axis = 0; axis < 3; axis++) {
      if (s.kind === "cylinder" && axis !== 1) continue;
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      for (let sign = -1; sign < 2; sign += 2) {
        sides.push({
          frame: frame.id, shape, axis, sign, at: at[axis]! + sign * half[axis]!, size: half[0]! * half[1]! * half[2]!,
          rect: [at[u]! - half[u]!, at[v]! - half[v]!, at[u]! + half[u]!, at[v]! + half[v]!],
        });
      }
    }
  });

  // Runs of sides that lie in one plane, found by sorting.
  const order = (s: Side) => (s.frame * 3 + s.axis) * 2 + (s.sign > 0 ? 1 : 0);
  sides.sort((a, b) => order(a) - order(b) || a.at - b.at);
  const planes: Side[][] = [];
  for (let i = 0; i < sides.length;) {
    let j = i + 1;
    while (j < sides.length && order(sides[j]!) === order(sides[i]!) && sides[j]!.at - sides[j - 1]!.at <= SAME) j++;
    if (j - i > 1) planes.push(sides.slice(i, j));
    i = j;
  }

  const lifts = new Map<Side, number>();
  for (const sides of planes) {
    // Big ones first, so each is lifted off those already in place.
    sides.sort((a, b) => b.size - a.size || a.shape - b.shape);
    for (let i = 1; i < sides.length; i++) {
      const a = sides[i]!;
      let lift = lifts.get(a) ?? 0;
      for (let j = 0; j < i; j++) {
        const b = sides[j]!;
        if (b.shape === a.shape || Math.abs(a.at - b.at) > SAME) continue;
        if (a.rect[0] >= b.rect[2] || a.rect[2] <= b.rect[0] || a.rect[1] >= b.rect[3] || a.rect[3] <= b.rect[1]) continue;
        const o: Rect = [Math.max(a.rect[0], b.rect[0]), Math.max(a.rect[1], b.rect[1]), Math.min(a.rect[2], b.rect[2]), Math.min(a.rect[3], b.rect[3])];
        if (o[2] - o[0] < 1e-3 || o[3] - o[1] < 1e-3) continue;
        const need = (lifts.get(b) ?? 0) + LIFT;
        if (lift >= need) continue;
        if (a.frame === 0 && cover.covers(a.axis, a.at + a.sign * 0.0005, o)) continue; // nobody sees it
        lift = need;
      }
      if (lift) lifts.set(a, lift);
    }
  }

  const out = [...shapes];
  for (const [side, lift] of lifts) {
    const s = out[side.shape]!, own = straight(s);
    if (s.kind === "cylinder") { out[side.shape] = { ...s, height: s.height + lift, pos: moved(s, [0, (side.sign * lift) / 2, 0]) }; continue; }
    if (s.kind !== "box") continue;
    const local = own?.quarter && side.axis !== 1 ? 2 - side.axis : side.axis, size: number[] = [...s.size], d = [0, 0, 0];
    size[local]! += lift;
    d[side.axis] = (side.sign * lift) / 2;
    out[side.shape] = { ...s, size: size as unknown as Vec3, pos: own ? [s.pos[0] + d[0]!, s.pos[1] + d[1]!, s.pos[2] + d[2]!] : moved(s, d) };
  }
  return out;
}

/** World-to-own-space rotation, rows first. */
function unturn(rot: Vec3): number[] {
  const { x, y, z, w } = eulerToQuat(rot);
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
}

/** Position of a shape after a shift in its own space. */
function moved(s: MapShape, d: readonly number[]): Vec3 {
  const m = unturn(s.rot ?? [0, 0, 0]);
  return [0, 1, 2].map((k) => s.pos[k]! + m[k]! * d[0]! + m[k + 3]! * d[1]! + m[k + 6]! * d[2]!) as unknown as Vec3;
}
