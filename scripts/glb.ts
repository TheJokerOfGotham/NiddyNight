import type * as THREE from "three";

/**
 * A minimal GLB (binary glTF 2.0) writer for our own procedural geometry:
 * non-indexed triangles with POSITION, NORMAL, COLOR_0 and two
 * application-specific attributes (_DETAILUV, _DETAILLAYER: the surface detail
 * UVs and layer the client's shaders use). One mesh per named node.
 */
export function writeGlb(nodes: Array<{ name: string; geometry: THREE.BufferGeometry; translation?: [number, number, number] }>): Buffer {
  const bin: Buffer[] = [];
  let offset = 0;
  const bufferViews: object[] = [], accessors: object[] = [], meshes: object[] = [], gltfNodes: object[] = [];
  const add = (arr: Float32Array, type: string, count: number, minmax = false): number => {
    const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (buf.length % 4)) % 4;
    bin.push(buf, Buffer.alloc(pad));
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length });
    offset += buf.length + pad;
    const acc: Record<string, unknown> = { bufferView: bufferViews.length - 1, componentType: 5126, count, type };
    if (minmax) {
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, arr[i * 3 + k]!); max[k] = Math.max(max[k]!, arr[i * 3 + k]!); }
      acc.min = min;
      acc.max = max;
    }
    accessors.push(acc);
    return accessors.length - 1;
  };
  for (const n of nodes) {
    const g = n.geometry;
    const count = g.attributes.position!.count;
    const attrs: Record<string, number> = {
      POSITION: add(g.attributes.position!.array as Float32Array, "VEC3", count, true),
      NORMAL: add(g.attributes.normal!.array as Float32Array, "VEC3", count),
      COLOR_0: add(g.attributes.color!.array as Float32Array, "VEC3", count),
    };
    if (g.attributes.detailUv) attrs._DETAILUV = add(g.attributes.detailUv.array as Float32Array, "VEC2", count);
    if (g.attributes.detailLayer) attrs._DETAILLAYER = add(g.attributes.detailLayer.array as Float32Array, "SCALAR", count);
    meshes.push({ name: n.name, primitives: [{ attributes: attrs, material: 0, mode: 4 }] });
    gltfNodes.push({ name: n.name, mesh: meshes.length - 1, ...(n.translation ? { translation: n.translation } : {}) });
  }
  const json = {
    asset: { version: "2.0", generator: "NiddyNight scripts/build-assets.ts" },
    scene: 0,
    scenes: [{ nodes: gltfNodes.map((_, i) => i) }],
    nodes: gltfNodes, meshes, accessors, bufferViews,
    buffers: [{ byteLength: offset }],
    materials: [{ name: "farm", pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }],
  };
  let jsonBuf = Buffer.from(JSON.stringify(json), "utf8");
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc((4 - (jsonBuf.length % 4)) % 4, 0x20)]);
  const binBuf = Buffer.concat(bin);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuf.length + 8 + binBuf.length, 8);
  const chunk = (buf: Buffer, type: number) => { const h = Buffer.alloc(8); h.writeUInt32LE(buf.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, buf]); };
  return Buffer.concat([header, chunk(jsonBuf, 0x4e4f534a), chunk(binBuf, 0x004e4942)]);
}
