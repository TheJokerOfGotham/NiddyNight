import type RAPIER from "@dimforge/rapier3d-compat";
import {
  createMoveState,
  createPhysicsWorld,
  createPlayerCollider,
  removePlayerCollider,
  stepMovement,
  TEST_LEVEL,
  PLAYER_CENTER_HEIGHT,
  type MoveInput,
  type MoveState,
  type PhysicsWorld,
} from "@niddynight/shared";

interface Body {
  collider: RAPIER.Collider;
  state: MoveState;
}

/**
 * Owns the room's Rapier world and each player's capsule + movement state.
 * Knows nothing about networking: the room feeds it inputs and copies results
 * into the synchronised schema.
 */
export class PlayerBodies {
  private readonly phys: PhysicsWorld;
  private readonly bodies = new Map<string, Body>();

  constructor() {
    this.phys = createPhysicsWorld(TEST_LEVEL);
  }

  spawn(id: string, spawnIndex: number): MoveState {
    const points = TEST_LEVEL.spawnPoints;
    const p = points[spawnIndex % points.length] ?? [0, 0, 0];
    const state = createMoveState(p[0], p[1] + PLAYER_CENTER_HEIGHT, p[2]);
    const collider = createPlayerCollider(this.phys, state.x, state.y, state.z);
    this.bodies.set(id, { collider, state });
    return state;
  }

  despawn(id: string): void {
    const body = this.bodies.get(id);
    if (!body) return;
    removePlayerCollider(this.phys, body.collider);
    this.bodies.delete(id);
  }

  step(id: string, input: MoveInput, dt: number): MoveState | undefined {
    const body = this.bodies.get(id);
    if (!body) return undefined;
    stepMovement(this.phys, body.collider, body.state, input, dt);
    return body.state;
  }

  dispose(): void {
    this.bodies.clear();
    this.phys.dispose();
  }
}
