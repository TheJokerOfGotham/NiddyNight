import * as THREE from "three";
import type { BoxShape } from "@niddynight/shared";
import type { Builder } from "./staticGeometry.js";
import type { Occluders } from "./occlusion.js";
import { hash, shade } from "./shading.js";

/** A cut edge is worn: a little lighter than its faces, so it catches the eye the way a real bevel catches light. */
const WEAR = 1.16;
/** Underside of a roof: bare sheathing boards. */
const SHEATHING = new THREE.Color(0x47382a);

interface Face { points: THREE.Vector3[]; /** Colour seed of a flat side; 0 = a bevel. */ seed: number }

/** Sides as [axis, sign], with the colour seeds of addBox(), so a box keeps the tones it had. */
const SIDES = [[1, -1, 1], [2, 1, 2], [2, -1, 3], [0, 1, 4], [0, -1, 5], [1, 1, 6]] as const;

/**
 * A box of the map as the client draws it: faces buried in another solid are left out, edges that
 * stand free are cut off at 45 degrees (into the box, never out of it), and wood grain runs along
 * the longest side of a post or beam. `hidden`: sides nobody can see (Cover.hidden()).
 */
export function chamferedBox(b: Builder, shape: BoxShape, index: number, m: THREE.Matrix4, solids: Occluders, hidden: readonly boolean[], roof: boolean, bevel: boolean): void {
  const h = shape.size.map((v) => v / 2) as [number, number, number];
  const [least, middle, most] = [...shape.size].sort((p, q) => p - q) as [number, number, number];
  const own = index < 5000 ? index : -1;
  const p = new THREE.Vector3();
  const world = (x: number, y: number, z: number) => p.set(x, y, z).applyMatrix4(m);
  const base = new THREE.Color(shape.color), top = new THREE.Color(shape.topColor ?? shape.color);
  const surface = b.surface;

  // The box as a list of faces; every cut clips them all.
  let faces: Face[] = [];
  for (const [axis, sign, seed] of SIDES) {
    if (hidden[axis * 2 + (sign > 0 ? 1 : 0)]) continue;
    const u = (axis + 1) % 3, w = (axis + 2) % 3;
    const corner = (su: number, sw: number, out = 0) => {
      const c = [0, 0, 0];
      c[axis] = sign * (h[axis] + out); c[u] = su * h[u]!; c[w] = sw * h[w]!;
      return new THREE.Vector3(c[0], c[1], c[2]);
    };
    const probe = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).flatMap(([su, sw]) => corner(su * 0.999, sw * 0.999, 0.003).applyMatrix4(m).toArray());
    if (solids.buried(probe, own)) continue;
    faces.push({ points: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], seed });
  }

  // Bevels: bigger on bigger things, none on trim, cage bars and boards too thin to show one.
  const fence = most > 4 && least < 0.1;
  const width = !bevel || own < 0 || middle < 0.09 || least < 0.035 || fence ? 0 : Math.min(0.022, Math.max(0.006, least * 0.14));
  if (width > 0) {
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, w = (axis + 2) % 3;
      if (h[axis]! * 2 < 0.05) continue;
      for (const su of [-1, 1]) for (const sw of [-1, 1]) {
        if (!freeEdge(axis, u, w, su, sw)) continue;
        const n = [0, 0, 0];
        n[u] = su * Math.SQRT1_2; n[w] = sw * Math.SQRT1_2;
        faces = clip(faces, new THREE.Vector3(n[0], n[1], n[2]), (h[u]! + h[w]! - width) * Math.SQRT1_2);
      }
    }
  }

  const long = h.indexOf(Math.max(...h)), beam = surface === "planks" && least < 0.45 && middle < 0.5 && most > middle * 1.5;
  const center = new THREE.Vector3(...shape.pos);
  // One side of a pitched roof is a box turned past the vertical: its underside is its top face.
  const under = m.elements[5]! < 0 ? 6 : 1;
  for (const f of faces) {
    const pts = f.points.map((v) => v.clone().applyMatrix4(m));
    let color: THREE.Color, s = surface;
    if (f.seed === 0) color = shade(base, hash(index, 7)).multiplyScalar(WEAR);
    else if (roof && f.seed === under) { color = shade(SHEATHING, hash(index, 1)); s = "planks"; }
    else color = shade(f.seed === 6 ? top : base, hash(index, f.seed));
    // Builder.tri() maps u along the horizontal of a wall (x on floors): turn the grain when the long side is the other way.
    b.turned = false;
    if (beam) {
      const dir = new THREE.Vector3().setComponent(long, 1).transformDirection(m);
      const n = new THREE.Vector3().subVectors(pts[1]!, pts[0]!).cross(new THREE.Vector3().subVectors(pts[2]!, pts[0]!)).normalize();
      b.turned = Math.abs(n.y) < 0.7 ? Math.abs(dir.y) > 0.7 : Math.abs(dir.z) > 0.7;
    }
    for (let i = 2; i < pts.length; i++) b.tri(pts[0]!, pts[i - 1]!, pts[i]!, color, center, s);
  }
  b.turned = false;

  /** Nothing continues the surface on either side of the edge (checked near both ends and in the middle). */
  function freeEdge(axis: number, u: number, w: number, su: number, sw: number): boolean {
    const c = [0, 0, 0];
    for (const t of [-0.94, 0, 0.94]) {
      c[axis] = t * h[axis]!;
      for (const [du, dw] of [[0.012, -0.03], [-0.03, 0.012], [0.01, 0.01]] as const) {
        c[u] = su * (h[u]! + du); c[w] = sw * (h[w]! + dw);
        world(c[0]!, c[1]!, c[2]!);
        if (solids.inside(p.x, p.y, p.z, own)) return false;
      }
    }
    return true;
  }
}

/** Cuts a convex solid with a plane (keeps n·p <= d) and closes the cut with a new face. */
function clip(faces: Face[], n: THREE.Vector3, d: number): Face[] {
  const out: Face[] = [], cut: THREE.Vector3[] = [];
  for (const f of faces) {
    const kept: THREE.Vector3[] = [];
    for (let i = 0; i < f.points.length; i++) {
      const a = f.points[i]!, c = f.points[(i + 1) % f.points.length]!, da = n.dot(a) - d, dc = n.dot(c) - d;
      if (da <= 1e-7) kept.push(a);
      if ((da < -1e-7 && dc > 1e-7) || (da > 1e-7 && dc < -1e-7)) {
        const v = a.clone().lerp(c, da / (da - dc));
        kept.push(v);
        cut.push(v);
      } else if (Math.abs(da) <= 1e-7) cut.push(a);
    }
    if (kept.length > 2) out.push({ points: kept, seed: f.seed });
  }
  const ring: THREE.Vector3[] = [];
  for (const v of cut) if (!ring.some((r) => r.distanceToSquared(v) < 1e-10)) ring.push(v);
  if (ring.length > 2) {
    // In order round the cut.
    const mid = ring.reduce((t, v) => t.add(v), new THREE.Vector3()).multiplyScalar(1 / ring.length);
    const e = ring[0]!.clone().sub(mid).normalize(), g = n.clone().cross(e);
    const angle = (v: THREE.Vector3) => { const q = v.clone().sub(mid); return Math.atan2(q.dot(g), q.dot(e)); };
    ring.sort((v, w) => angle(v) - angle(w));
    out.push({ points: ring, seed: 0 });
  }
  return out;
}
