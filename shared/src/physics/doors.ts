import RAPIER from "@dimforge/rapier3d-compat";
import { doorLeafBox } from "../map/farm/interactives.js";
import type { DoorDef } from "../map/types.js";
import type { PhysicsWorld } from "./world.js";

/**
 * Door leaf colliders, shared by the server (authority) and client prediction.
 * Each door has two solid leaf colliders, closed and open (swung 90° into the
 * room); only the one matching the door's state is enabled. Like
 * PropColliders, enabling/disabling only reaches scene queries (rays, the
 * character controller) after a world step, so changes mark the set dirty and
 * refresh() runs one. There are no rigid bodies, so a step moves nothing.
 */
export class DoorColliders {
  private readonly closed: RAPIER.Collider[] = [];
  private readonly opened: RAPIER.Collider[] = [];
  private readonly state: boolean[] = [];
  private readonly handles = new Set<number>();
  private dirty = false;

  constructor(private readonly phys: PhysicsWorld, readonly doors: readonly DoorDef[], open = true) {
    for (const d of doors) {
      for (const isOpen of [false, true]) {
        const { center, half } = doorLeafBox(d, isOpen);
        const c = phys.world.createCollider(RAPIER.ColliderDesc.cuboid(half[0], half[1], half[2]).setTranslation(center[0], center[1], center[2]));
        (isOpen ? this.opened : this.closed).push(c);
        this.handles.add(c.handle);
      }
      this.state.push(!open);
      this.set(this.state.length - 1, open);
    }
    this.refresh();
  }

  isOpen(i: number): boolean {
    return this.state[i] ?? true;
  }

  set(i: number, open: boolean): void {
    if (this.state[i] === open) return;
    this.state[i] = open;
    this.closed[i]!.setEnabled(!open);
    this.opened[i]!.setEnabled(open);
    this.dirty = true;
  }

  /** Makes pending state changes visible to scene queries. */
  refresh(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.phys.world.step();
  }

  /** Whether a collider is one of the door leaves (any state). */
  isDoor(c: RAPIER.Collider): boolean {
    return this.handles.has(c.handle);
  }
}
