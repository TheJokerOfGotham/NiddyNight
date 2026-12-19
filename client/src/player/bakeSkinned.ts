import * as THREE from "three";

/**
 * Merges every Lambert part under `root` into one skinned mesh with vertex colours (one draw
 * call); the groups holding the parts become its bones, so posing them still animates it. Unlit
 * parts stay separate meshes. `bounds`: a fixed culling sphere that covers every pose.
 */
export function bakeSkinned(root: THREE.Object3D, material: THREE.Material, bounds: THREE.Sphere): THREE.SkinnedMesh {
  root.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && (m.material as THREE.Material).type === "MeshLambertMaterial") parts.push(m);
  });
  const bones: THREE.Object3D[] = [];
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], skinIndex: number[] = [], skinWeight: number[] = [];
  const colour = new THREE.Color();
  for (const part of parts) {
    const pivotObj = part.parent!;
    let bi = bones.indexOf(pivotObj);
    if (bi < 0) bi = bones.push(pivotObj) - 1;
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    g.applyMatrix4(part.matrixWorld);
    colour.copy((part.material as THREE.MeshLambertMaterial).color);
    const pos = g.getAttribute("position"), nor = g.getAttribute("normal");
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      colors.push(colour.r, colour.g, colour.b);
      skinIndex.push(bi, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
    g.dispose();
    part.geometry.dispose();
    part.removeFromParent();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  const skinned = new THREE.SkinnedMesh(geo, material);
  // Pivot groups act as bones (Skeleton only reads their world matrices).
  const inverses = bones.map((b) => b.matrixWorld.clone().invert());
  skinned.bind(new THREE.Skeleton(bones as THREE.Bone[], inverses), new THREE.Matrix4());
  skinned.boundingSphere = bounds;
  root.add(skinned);
  return skinned;
}
