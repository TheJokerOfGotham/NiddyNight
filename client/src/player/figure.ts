import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { modelGeometry } from "../assets/modelLibrary.js";
import { surfaceIndex, type Surface } from "../render/detailTextures.js";
import type { Binder } from "./bakeSkinned.js";

/**
 * The modelled parts of people and animals (blender/scripts/models/people.py and animals.py): one
 * model per moving part, built round its pivot. A face whose surface is in `tints` takes that colour
 * times its own (grey) vertex colour; every other face keeps its vertex colour.
 */
export type Tints = Partial<Record<Surface, THREE.Color>>;

const PLAIN = new THREE.MeshLambertMaterial({ vertexColors: true });

export interface PartOptions {
  tints?: Tints;
  /** The left-hand copy of a right-hand part. */
  mirror?: boolean;
  /** Follows more than the pivot it hangs from (bakeSkinned). */
  bind?: Binder;
  /** Last touch on the coloured geometry (a cow's patches). */
  finish?: (g: THREE.BufferGeometry) => THREE.BufferGeometry;
}

/** The model as a mesh ready to be baked, or the plain shapes that stand in for it. */
export function part(name: string, shapes: () => THREE.Object3D[], options: PartOptions = {}): THREE.Object3D[] {
  const source = modelGeometry(name);
  if (!source) return shapes();
  const { tints = {}, mirror = false, bind, finish } = options;
  const position = (source.getAttribute("position").array as Float32Array).slice();
  const normal = (source.getAttribute("normal").array as Float32Array).slice();
  const color = (source.getAttribute("color").array as Float32Array).slice();
  const layer = source.getAttribute("detailLayer").array;
  const byLayer = new Map(Object.entries(tints).map(([s, c]) => [surfaceIndex(s as Surface), c!]));
  for (let i = 0; i < layer.length; i++) {
    const t = byLayer.get(Math.round(layer[i]!));
    if (!t) continue;
    color[i * 3]! *= t.r; color[i * 3 + 1]! *= t.g; color[i * 3 + 2]! *= t.b;
  }
  if (mirror) for (const a of [position, normal, color]) {
    if (a !== color) for (let i = 0; i < a.length; i += 3) a[i]! *= -1;
    // Swap two corners of every triangle, so it still faces outward.
    for (let i = 0; i < a.length; i += 9) for (let k = 3; k < 6; k++) { const v = a[i + k]!; a[i + k] = a[i + k + 3]!; a[i + k + 3] = v; }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  if (finish) g = finish(g);
  const mesh = new THREE.Mesh(g, PLAIN);
  if (bind) mesh.userData.bind = bind;
  return [mesh];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * A piece of a limb hanging down its own -y, bending smoothly with its neighbours: `up` is the bone
 * it hangs from, `down` the next one, whose pivot is at `down.at`. `r`: how far (m) each side of the
 * joint the bend spreads. Both pieces' end rings lie on the pivot, so they stay closed.
 */
export function limb(own: THREE.Object3D, up?: { bone: THREE.Object3D; r: number } | null, down?: { bone: THREE.Object3D; at: number; r: number } | null): Binder {
  return (p, add) => {
    const a = up ? clamp01(0.5 + p.y / (2 * up.r)) : 0, b = down ? clamp01(0.5 - (p.y - down.at) / (2 * down.r)) : 0;
    if (a > 0) add(up!.bone, a);
    if (b > 0) add(down!.bone, b);
    add(own, 1 - a - b);
  };
}

/** The same for a neck, which goes up (+y) or forward (-z) from its pivot. */
export function neckBind(own: THREE.Object3D, body: THREE.Object3D, along: "up" | "ahead", r: number): Binder {
  return (p, add) => {
    const k = clamp01(0.5 - (along === "up" ? p.y : -p.z) / (2 * r));
    if (k > 0) add(body, k);
    add(own, 1 - k);
  };
}

const UNLIT = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Eyes: small unlit shapes that catch what light there is, all in one mesh (kept out of the baked one). */
export function eyes(shapes: Array<[THREE.BufferGeometry, number]>): THREE.Mesh {
  const c = new THREE.Color();
  const g = mergeGeometries(shapes.map(([shape, color]) => {
    const plain = shape.index ? shape.toNonIndexed() : shape, n = plain.getAttribute("position").count, data = new Float32Array(n * 3);
    c.setHex(color);
    for (let i = 0; i < n; i++) c.toArray(data, i * 3);
    plain.setAttribute("color", new THREE.BufferAttribute(data, 3));
    return plain;
  }));
  return new THREE.Mesh(g, UNLIT);
}

/** Edges longer than this (m) make a patch's outline look straight. */
const COARSE = 0.235;

/**
 * Coat patches for a part's `finish`: `inside(p)` is negative within a patch. Triangles on the edge
 * are cut along it, so a patch has a clean outline whatever the mesh. `ratio`: patch colour over coat colour.
 */
export function patched(inside: (p: THREE.Vector3) => number, ratio: THREE.Color): (g: THREE.BufferGeometry) => THREE.BufferGeometry {
  return (g) => {
    const names = ["position", "normal", "color"] as const, from = names.map((n) => g.getAttribute(n).array as Float32Array);
    const out: number[][] = [[], [], []], p = new THREE.Vector3(), q = new THREE.Vector3(), tint = [ratio.r, ratio.g, ratio.b];
    /** A corner: [vertex, vertex, how far from the one to the other]. */
    type Corner = [number, number, number];
    const put = (corners: Corner[], dark: boolean) => {
      for (const [a, b, k] of corners) from.forEach((src, s) => {
        for (let i = 0; i < 3; i++) out[s]!.push((src[a * 3 + i]! + (src[b * 3 + i]! - src[a * 3 + i]!) * k) * (s === 2 && dark ? tint[i]! : 1));
      });
    };
    // Coarse triangles on the edge are quartered first, so the outline curves.
    let count = from[0]!.length / 3;
    const near: number[] = [];
    for (let v = 0; v < count; v += 3) {
      const f = [0, 1, 2].map((k) => inside(p.fromArray(from[0]!, (v + k) * 3)));
      if (Math.min(...f) >= 0 || Math.max(...f) < 0) continue;
      const at = (k: number) => q.fromArray(from[0]!, (v + k % 3) * 3), long = Math.max(...[0, 1, 2].map((k) => p.copy(at(k)).distanceTo(at(k + 1))));
      if (long > COARSE) near.push(v);
    }
    from.forEach((src, s) => {
      const more = new Float32Array(src.length + near.length * 27);
      more.set(src);
      const corner = (a: number, b: number, at: number) => { for (let i = 0; i < 3; i++) more[at * 3 + i] = (src[a * 3 + i]! + src[b * 3 + i]!) / 2; };
      near.forEach((v, n) => {
        const a = v, b = v + 1, c = v + 2, at = count + n * 9;
        [[b, b], [b, c], [a, b], [c, c], [a, c], [b, c], [a, b], [b, c], [a, c]].forEach(([x, y], i) => corner(x!, y!, at + i));
        corner(a, b, b); corner(a, c, c);
      });
      from[s] = more;
    });
    count += near.length * 9;
    for (let v = 0; v < count; v += 3) {
      const f = [0, 1, 2].map((k) => inside(p.fromArray(from[0]!, (v + k) * 3)));
      const dark = f.map((d) => d < 0), within = dark.filter(Boolean).length;
      if (within === 0 || within === 3) { put([[v, v, 0], [v + 1, v, 0], [v + 2, v, 0]], within === 3); continue; }
      // One corner is on its own: a triangle there, a quad on the other side.
      const lone = dark.findIndex((d) => d === (within === 1)), i = v + lone, j = v + (lone + 1) % 3, k = v + (lone + 2) % 3;
      const cut = (to: number): Corner => [i, to, f[lone]! / (f[lone]! - f[to - v]!)];
      put([[i, i, 0], cut(j), cut(k)], within === 1);
      put([cut(j), [j, j, 0], [k, k, 0], cut(j), [k, k, 0], cut(k)], within !== 1);
    }
    const result = new THREE.BufferGeometry();
    names.forEach((n, s) => result.setAttribute(n, new THREE.Float32BufferAttribute(out[s]!, 3)));
    g.dispose();
    return result;
  };
}
