import type { TractorPose, VehicleBox } from "./tractor.js";

/**
 * The broken pickup by the backyard (see BALANCE.truck): parked and driven exactly like the
 * tractor (a `TractorCollider` with these boxes; TRUCK_FORM while someone drives it).
 */
export const TRUCK = {
  /** Parked collider: the body from bumper to bumper, and the cab on it (so the bed can be stood on). */
  boxes: [
    { y: 0.56, z: 0, half: { x: 0.95, y: 0.56, z: 2.3 } },
    { y: 1.58, z: -0.35, half: { x: 0.9, y: 0.5, z: 0.8 } },
  ] as readonly VehicleBox[],
  /** Top of the cab (m). */
  height: 2.08,
  /** Where every round finds it: by the backyard, nose toward the yard. */
  home: { x: -3.5, y: 0, z: 17.5, heading: 0.25 } as TractorPose,
  /** The driver's seat in the truck's own frame (forward -z): feet on the seat. */
  seat: { x: -0.36, y: 0.78, z: -0.1 },
} as const;
