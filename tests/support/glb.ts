/** Reads the model bundles in Node, in the layout modelLibrary.ts gives the game (non-indexed, plain floats). */
import { readFileSync } from "node:fs";
import * as THREE from "three";

const KINDS: Record<number, [number, (b: Buffer, o: number) => number]> = {
  5126: [4, (b, o) => b.readFloatLE(o)], 5123: [2, (b, o) => b.readUInt16LE(o)], 5125: [4, (b, o) => b.readUInt32LE(o)], 5121: [1, (b, o) => b.readUInt8(o)],
};
const NAMES: Array<[string, string, number]> = [["POSITION", "position", 3], ["NORMAL", "normal", 3], ["COLOR_0", "color", 3], ["_DETAILUV", "detailUv", 2], ["_DETAILLAYER", "detailLayer", 1]];

export function bundleModels(path: string): Map<string, THREE.BufferGeometry> {
  const buf = readFileSync(path), jsonLength = buf.readUInt32LE(12), bin = 28 + jsonLength;
  const doc = JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8"));
  const read = (accessor: number, size: number): number[] => {
    const a = doc.accessors[accessor], v = doc.bufferViews[a.bufferView], [bytes, get] = KINDS[a.componentType]!;
    const own = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type as string]!, stride = v.byteStride ?? own * bytes, at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const scale = a.normalized ? 1 / (2 ** (bytes * 8) - 1) : 1, out: number[] = [];
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out.push(get(buf, at + i * stride + k * bytes) * scale);
    return out;
  };
  const models = new Map<string, THREE.BufferGeometry>();
  for (const n of doc.nodes) {
    const prim = doc.meshes[n.mesh].primitives[0], index = read(prim.indices, 1), g = new THREE.BufferGeometry();
    for (const [from, to, size] of NAMES) {
      // A body modelled as one skin has no uvs; its pattern is the first value of _SURF.
      const accessor = prim.attributes[from] ?? (to === "detailLayer" ? prim.attributes._SURF : undefined);
      if (accessor === undefined) continue;
      const src = read(accessor, size), out = new Float32Array(index.length * size);
      index.forEach((v, i) => { for (let k = 0; k < size; k++) out[i * size + k] = src[v * size + k]!; });
      g.setAttribute(to, new THREE.BufferAttribute(out, size));
    }
    models.set(n.name, g);
  }
  return models;
}
