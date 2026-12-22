import * as THREE from "three";

/**
 * Which bones a point of a part follows, and how much: call `add` for each (at most four, adding up
 * to 1). `p`: the point in the part's own space. Set as `mesh.userData.bind`.
 */
export type Binder = (p: THREE.Vector3, add: (bone: THREE.Object3D, weight: number) => void) => void;

/**
 * Merges every Lambert part under `root` into one skinned mesh with vertex colours (one draw
 * call); the groups holding the parts become its bones, so posing them still animates it. A part
 * follows the group it hangs from, unless it brings a Binder to bend between several. Its colour is
 * its material's times its vertex colours, if it has any. Unlit parts stay separate meshes.
 * `bounds`: a fixed culling sphere that covers every pose.
 */
export function bakeSkinned(root: THREE.Object3D, material: THREE.Material, bounds: THREE.Sphere): THREE.SkinnedMesh {
  root.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  let total = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m.material as THREE.Material).type !== "MeshLambertMaterial") return;
    parts.push(m);
    total += m.geometry.index?.count ?? m.geometry.getAttribute("position").count;
  });
  const bones: THREE.Object3D[] = [];
  const boneIndex = (b: THREE.Object3D) => { const i = bones.indexOf(b); return i < 0 ? bones.push(b) - 1 : i; };
  const positions = new Float32Array(total * 3), normals = new Float32Array(total * 3), colors = new Float32Array(total * 3);
  const skinIndex = new Uint16Array(total * 4), skinWeight = new Float32Array(total * 4);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  let at = 0;
  for (const part of parts) {
    const own = boneIndex(part.parent!), g = part.geometry, index = g.index;
    const bind = part.userData.bind as Binder | undefined;
    const pos = g.getAttribute("position"), nor = g.getAttribute("normal"), col = g.getAttribute("color");
    const tint = (part.material as THREE.MeshLambertMaterial).color;
    normalMatrix.getNormalMatrix(part.matrixWorld);
    for (let k = 0; k < (index?.count ?? pos.count); k++, at++) {
      const i = index ? index.getX(k) : k;
      p.fromBufferAttribute(pos, i);
      if (bind) {
        let slot = at * 4;
        bind(p, (bone, weight) => { if (weight > 1e-4) { skinIndex[slot] = boneIndex(bone); skinWeight[slot++] = weight; } });
      } else { skinIndex[at * 4] = own; skinWeight[at * 4] = 1; }
      p.applyMatrix4(part.matrixWorld).toArray(positions, at * 3);
      n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize().toArray(normals, at * 3);
      colors[at * 3] = tint.r * (col ? col.getX(i) : 1);
      colors[at * 3 + 1] = tint.g * (col ? col.getY(i) : 1);
      colors[at * 3 + 2] = tint.b * (col ? col.getZ(i) : 1);
    }
    g.dispose();
    part.removeFromParent();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  const skinned = new THREE.SkinnedMesh(geo, material);
  // Pivot groups act as bones (Skeleton only reads their world matrices).
  const inverses = bones.map((b) => b.matrixWorld.clone().invert());
  skinned.bind(new THREE.Skeleton(bones as THREE.Bone[], inverses), new THREE.Matrix4());
  skinned.boundingSphere = bounds;
  root.add(skinned);
  return skinned;
}
