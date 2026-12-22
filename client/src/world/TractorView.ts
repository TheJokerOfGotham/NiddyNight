import * as THREE from "three";
import { PLAYER_COLORS, TRACTOR, drivableTractor, type TractorPose } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { CharacterRig } from "../player/CharacterRig.js";
import { buildShapesGeometry } from "./staticGeometry.js";

/**
 * The barn tractor: one mesh in the map material (base point at the origin, nose
 * toward local -z, so `rotation.y = heading` matches the movement's heading), plus
 * whoever drives it, seated at the wheel in their own colour. The session moves it
 * every frame: parked from the room state, driven from the driver's predicted
 * (ourselves) or interpolated (others) body. Its shadow is a blob (the shadow map
 * is only refreshed for static scenery).
 */
export class TractorView {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  /** One seated rig per player colour, built when first needed. */
  private readonly rigs = new Map<number, CharacterRig>();
  private rig: CharacterRig | null = null;
  private shake = 0;
  /** The shapes in code, when the model isn't loaded (the model's geometry is shared: not ours to dispose). */
  private readonly fallback: THREE.BufferGeometry | null = null;

  constructor(material: THREE.Material) {
    this.mesh = new THREE.Mesh(modelGeometry("tractor") ?? (this.fallback = buildShapesGeometry(drivableTractor())), material);
    this.mesh.receiveShadow = true;
    this.mesh.name = "tractor";
    this.root.add(this.mesh);
    this.root.name = "tractor-view";
    this.root.position.set(TRACTOR.home.x, TRACTOR.home.y, TRACTOR.home.z);
    this.root.rotation.y = TRACTOR.home.heading;
  }

  /**
   * Places the tractor (`pose.y` = base) and seats the driver (colour index, or null when
   * parked). `speed` (m/s) makes the idling engine shudder a little more when moving.
   */
  update(pose: TractorPose, driverColor: number | null, speed: number, dt: number): void {
    this.root.position.set(pose.x, pose.y, pose.z);
    this.root.rotation.y = pose.heading;
    const want = driverColor === null ? null : this.rigFor(driverColor);
    if (want !== this.rig) {
      if (this.rig) this.rig.root.visible = false;
      this.rig = want;
      if (want) want.root.visible = true;
    }
    if (this.rig) {
      this.shake += dt * (28 + speed * 3);
      this.mesh.position.y = Math.sin(this.shake) * 0.012;
      this.rig.root.position.y = TRACTOR.seat.y + this.mesh.position.y * 1.5;
      this.rig.update(dt, 0, false, false, true, false);
    } else {
      this.mesh.position.y = 0;
    }
  }

  private rigFor(colorIndex: number): CharacterRig {
    let r = this.rigs.get(colorIndex);
    if (!r) {
      r = new CharacterRig("survivor", PLAYER_COLORS[colorIndex % PLAYER_COLORS.length] ?? 0xffffff);
      r.drive = true;
      r.root.position.set(0, TRACTOR.seat.y, TRACTOR.seat.z);
      r.root.visible = false;
      this.rigs.set(colorIndex, r);
      this.root.add(r.root);
    }
    return r;
  }

  dispose(): void {
    this.fallback?.dispose();
    for (const r of this.rigs.values()) r.dispose();
    this.root.removeFromParent();
  }
}
