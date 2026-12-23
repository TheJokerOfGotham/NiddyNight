import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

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
