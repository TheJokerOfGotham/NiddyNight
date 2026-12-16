import RAPIER from "@dimforge/rapier3d-compat";
import type { PhysicsWorld } from "./world.js";

/**
 * The barn tractor (see BALANCE.tractor). Parked, it is a solid box in the physics
 * world (server and every client, so prediction collides with it the same way);
 * while someone drives it, the box is gone and the driver's own body (TRACTOR_FORM)
 * is the tractor. Each round it starts at home in the barn, facing the big doors.
 */
export interface TractorPose {
  x: number;
  /** Ground height under it (its base). */
  y: number;
  z: number;
  /** Facing: forward is (-sin, -cos), like a player's heading. */
  heading: number;
}

export const TRACTOR = {
  /** Half extents of the parked collider (m): width, height, length. */
  half: { x: 1.05, y: 1.25, z: 1.75 },
  /** Where it waits at the start of every round: in the barn, nose toward the big west doors. */
  home: { x: 15.5, y: 0, z: -7.5, heading: 1.85 } as TractorPose,
  /** The driver's seat in the tractor's own frame (forward -z): feet on the seat. */
  seat: { y: 1.12, z: 0.7 },
} as const;

/** Keeps the parked tractor's collider in one physics world in step with its pose (null: being driven). */
export class TractorCollider {
  private collider: RAPIER.Collider | null = null;
  private key = "";

  constructor(private readonly phys: PhysicsWorld) {}

  set(pose: TractorPose | null): void {
    const key = pose ? `${pose.x},${pose.y},${pose.z},${pose.heading}` : "";
    if (key === this.key) return;
    this.key = key;
    if (this.collider) {
      this.phys.world.removeCollider(this.collider, false);
      this.collider = null;
    }
    // Like doors and props: changes reach scene queries (rays, the character controller) only
    // after a world step. There are no rigid bodies, so the step moves nothing. Changes are rare
    // (getting on or off), so it is done right here.
    if (!pose) {
      this.phys.world.step();
      return;
    }
    const h = TRACTOR.half;
    const half = pose.heading / 2;
    this.collider = this.phys.world.createCollider(
      RAPIER.ColliderDesc.cuboid(h.x, h.y, h.z)
        .setTranslation(pose.x, pose.y + h.y, pose.z)
        .setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }),
    );
    this.phys.world.step();
  }

  /** The collider (tests, queries that must skip it). */
  get handle(): RAPIER.Collider | null {
    return this.collider;
  }
}
