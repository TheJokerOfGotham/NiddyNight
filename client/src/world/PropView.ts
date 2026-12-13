import * as THREE from "three";
import { BALANCE, MAX_PLAYERS, PROP_TYPES, propType, type MapDefinition, type PropPose } from "@niddynight/shared";
import { buildShapesGeometry } from "./staticGeometry.js";

/**
 * Every prop drawn by ONE BatchedMesh (one draw call): the map's original
 * props, plus one temporary copy per transformed player.
 *
 * Each prop type's geometry is uploaded once. Originals are batch instances
 * that never move. A transformed player is shown as an extra instance of the
 * same geometry and material (so it looks exactly like the original), added
 * when they transform and deleted when they switch props or return to normal.
 */
export class PropView {
  readonly mesh: THREE.BatchedMesh;
  /** Batch instance id per original prop id. */
  private readonly instanceOf: number[] = [];
  private readonly poses: PropPose[] = [];
  private readonly geometryOf = new Map<string, number>();
  /** Copies keyed by player session id. */
  private readonly copies = new Map<string, { instance: number; type: string; pose: PropPose; tiltX: number; tiltZ: number }>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qTilt = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private static readonly ONE = new THREE.Vector3(1, 1, 1);
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(private readonly map: MapDefinition, material: THREE.Material) {
    const geometries = PROP_TYPES.map((t) => buildShapesGeometry(t.shapes));
    let vertices = 0;
    for (const g of geometries) vertices += g.attributes.position!.count;

    // Originals + one copy per player + decoys.
    this.mesh = new THREE.BatchedMesh(map.props.length + MAX_PLAYERS + BALANCE.abilities.decoy.maxActiveTotal, Math.max(3, vertices), 0, material);
    this.mesh.name = "props";
    PROP_TYPES.forEach((t, i) => this.geometryOf.set(t.id, this.mesh.addGeometry(geometries[i]!)));
    for (const inst of map.props) this.instanceOf[inst.id] = this.mesh.addInstance(this.geometryOf.get(inst.type)!);

    // Copies move, so the static moon shadow map must not contain props (it would
    // leave a shadow behind). Originals and copies are lit the same.
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    // Copies move anywhere; the batch's own bounds would go stale. Per-instance culling stays on.
    this.mesh.frustumCulled = false;
    this.reset();
  }

  /** Originals at their map-definition poses, no copies (lobby backdrop). */
  reset(): void {
    for (const inst of this.map.props) this.setPose(inst.id, inst.pos[0], inst.pos[1], inst.pos[2], inst.yaw);
    for (const key of [...this.copies.keys()]) this.removeCopy(key);
  }

  /** An original prop's pose (base centre + yaw). Cheap no-op if unchanged. */
  setPose(id: number, x: number, y: number, z: number, yaw: number): void {
    const last = this.poses[id];
    if (last && last.x === x && last.y === y && last.z === z && last.yaw === yaw) return;
    this.poses[id] = { x, y, z, yaw };
    this.q.setFromAxisAngle(PropView.UP, yaw);
    this.mesh.setMatrixAt(this.instanceOf[id]!, this.m.compose(this.p.set(x, y, z), this.q, PropView.ONE));
  }

  pose(id: number): PropPose | undefined {
    return this.poses[id];
  }

  /**
   * Shows `key`'s copy of a prop type at a base pose (centre of the base, yaw),
   * tipped by (tiltX, tiltZ): rotations about the world X and Z axes. The tip
   * pivots at the base centre and the copy is lifted by radius·sin(tilt), so it
   * rocks on its lower base edge instead of sinking into the floor.
   */
  setCopy(key: string, type: string, x: number, y: number, z: number, yaw: number, tiltX: number, tiltZ: number): void {
    let c = this.copies.get(key);
    if (c && c.type !== type) {
      this.removeCopy(key);
      c = undefined;
    }
    if (!c) {
      c = { instance: this.mesh.addInstance(this.geometryOf.get(type)!), type, pose: { x, y, z, yaw }, tiltX, tiltZ };
      this.copies.set(key, c);
    }
    c.pose.x = x;
    c.pose.y = y;
    c.pose.z = z;
    c.pose.yaw = yaw;
    c.tiltX = tiltX;
    c.tiltZ = tiltZ;
    const tilt = Math.hypot(tiltX, tiltZ);
    this.q.setFromAxisAngle(PropView.UP, yaw);
    if (tilt > 1e-6) {
      this.qTilt.setFromAxisAngle(this.axis.set(tiltX / tilt, 0, tiltZ / tilt), tilt);
      this.q.premultiply(this.qTilt);
    }
    const lift = propType(type).collision.radius * Math.sin(tilt);
    this.mesh.setMatrixAt(c.instance, this.m.compose(this.p.set(x, y + lift, z), this.q, PropView.ONE));
  }

  removeCopy(key: string): void {
    const c = this.copies.get(key);
    if (!c) return;
    this.mesh.deleteInstance(c.instance);
    this.copies.delete(key);
  }

  /** Removes every copy whose key is not in `keep`. */
  pruneCopies(keep: Set<string>): void {
    for (const key of this.copies.keys()) if (!keep.has(key)) this.removeCopy(key);
  }

  /** Test/debug: the copies currently shown. */
  copyList(): Array<{ key: string; type: string; geometry: number; x: number; y: number; z: number; yaw: number; tiltX: number; tiltZ: number }> {
    return [...this.copies].map(([key, c]) => ({ key, type: c.type, geometry: this.mesh.getGeometryIdAt(c.instance), ...c.pose, tiltX: c.tiltX, tiltZ: c.tiltZ }));
  }

  /** Geometry used by an original prop (tests: a copy must use the same one). */
  geometryOfOriginal(id: number): number {
    return this.mesh.getGeometryIdAt(this.instanceOf[id]!);
  }

  /** Number of prop instances drawn: originals plus current copies. */
  /**
   * Milestone 8 distance culling. Every prop, original or copy, is shown iff
   * its horizontal distance from the camera is within its size class's limit.
   * Same rule for all instances: culling can never tell a copy from an original.
   * Returns how many instances are drawn.
   */
  updateCulling(cx: number, cz: number, limit: { small: number; medium: number; large: number } | null): number {
    let shown = 0;
    const apply = (instance: number, type: string, x: number, z: number): void => {
      let visible = true;
      if (limit) {
        const d = limit[propType(type).size];
        const dx = x - cx;
        const dz = z - cz;
        visible = dx * dx + dz * dz <= d * d;
      }
      if (this.mesh.getVisibleAt(instance) !== visible) this.mesh.setVisibleAt(instance, visible);
      if (visible) shown++;
    };
    for (const inst of this.map.props) {
      const pose = this.poses[inst.id]!;
      apply(this.instanceOf[inst.id]!, inst.type, pose.x, pose.z);
    }
    for (const c of this.copies.values()) apply(c.instance, c.type, c.pose.x, c.pose.z);
    this.shown = shown;
    return shown;
  }

  /** Instances drawn after the last culling pass. */
  shown = 0;

  get instanceCount(): number {
    return this.mesh.instanceCount;
  }
}
