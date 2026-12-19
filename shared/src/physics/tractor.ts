import RAPIER from "@dimforge/rapier3d-compat";
import { quantize, yawToQuat } from "../map/geometry.js";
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

/** One box of a parked vehicle's collider: centre (height, and along its length: forward is -z) and half extents. */
export interface VehicleBox {
  y: number;
  z: number;
  half: { x: number; y: number; z: number };
}

const TRACTOR_BOXES: readonly VehicleBox[] = [{ y: TRACTOR.half.y, z: 0, half: TRACTOR.half }];

/** Keeps the parked tractor's (or another vehicle's: `boxes`) collider in one physics world in step with its pose (null: being driven). */
export class TractorCollider {
  private colliders: RAPIER.Collider[] = [];
  private key = "";

  constructor(private readonly phys: PhysicsWorld, private readonly boxes: readonly VehicleBox[] = TRACTOR_BOXES) {}

  set(pose: TractorPose | null): void {
    const key = pose ? `${pose.x},${pose.y},${pose.z},${pose.heading}` : "";
    if (key === this.key) return;
    this.key = key;
    for (const c of this.colliders) this.phys.world.removeCollider(c, false);
    this.colliders = [];
    // Like doors and props: changes reach scene queries (rays, the character controller) only
    // after a world step. There are no rigid bodies, so the step moves nothing. Changes are rare
    // (getting on or off), so it is done right here.
    if (!pose) {
      this.phys.world.step();
      return;
    }
    const rot = yawToQuat(pose.heading);
    const sin = quantize(Math.sin(pose.heading)), cos = quantize(Math.cos(pose.heading));
    for (const b of this.boxes) {
      this.colliders.push(this.phys.world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.half.x, b.half.y, b.half.z)
          .setTranslation(pose.x + sin * b.z, pose.y + b.y, pose.z + cos * b.z)
          .setRotation(rot),
      ));
    }
    this.phys.world.step();
  }

  /** Whether a body's collider is inside the parked vehicle. */
  overlaps(body: RAPIER.Collider): boolean {
    return this.colliders.some((c) => body.intersectsShape(c.shape, c.translation(), c.rotation()));
  }

  /** The (first) collider (tests, queries that must skip it). */
  get handle(): RAPIER.Collider | null {
    return this.colliders[0] ?? null;
  }
}
