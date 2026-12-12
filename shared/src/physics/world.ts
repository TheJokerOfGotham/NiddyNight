import RAPIER from "@dimforge/rapier3d-compat";
import { PLAYER_SHAPE } from "../constants/movement.js";
import { eulerToQuat, type LevelDefinition } from "../level/testLevel.js";

export type Rapier = typeof RAPIER;

let initPromise: Promise<void> | null = null;

/** Loads the Rapier WASM module once. Safe to call repeatedly. */
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

/**
 * A static level world plus a character controller.
 *
 * There are no dynamic rigid bodies in Milestone 1: players are moved with
 * Rapier's KinematicCharacterController, which performs shape casts against the
 * static colliders. We never call world.step() during gameplay; we only step once
 * after building the level so the broad-phase acceleration structure used by
 * scene queries contains the static colliders.
 */
export interface PhysicsWorld {
  rapier: Rapier;
  world: RAPIER.World;
  controller: RAPIER.KinematicCharacterController;
  dispose(): void;
}

export function createPhysicsWorld(level: LevelDefinition): PhysicsWorld {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });

  // Ground: a thick box whose top face is y = 0 (thick so fast falls cannot tunnel).
  const g = level.groundSize / 2;
  world.createCollider(RAPIER.ColliderDesc.cuboid(g, 5, g).setTranslation(0, -5, 0));

  for (const shape of level.shapes) {
    let desc: RAPIER.ColliderDesc;
    if (shape.kind === "box") {
      desc = RAPIER.ColliderDesc.cuboid(shape.size[0] / 2, shape.size[1] / 2, shape.size[2] / 2).setRotation(
        eulerToQuat(shape.rot),
      );
    } else {
      desc = RAPIER.ColliderDesc.cylinder(shape.height / 2, shape.radius);
    }
    desc.setTranslation(shape.pos[0], shape.pos[1], shape.pos[2]);
    world.createCollider(desc);
  }

  // Populate the query structures with the static geometry.
  world.step();

  const controller = world.createCharacterController(PLAYER_SHAPE.skin);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setSlideEnabled(true);
  controller.enableAutostep(PLAYER_SHAPE.maxStepHeight, PLAYER_SHAPE.minStepWidth, false);
  controller.setMaxSlopeClimbAngle((PLAYER_SHAPE.maxSlopeClimbDeg * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((PLAYER_SHAPE.minSlopeSlideDeg * Math.PI) / 180);
  controller.setApplyImpulsesToDynamicBodies(false);

  return {
    rapier: RAPIER,
    world,
    controller,
    dispose() {
      world.removeCharacterController(controller);
      world.free();
    },
  };
}

/**
 * Creates a player capsule collider. Player colliders are sensors so character
 * controllers (which exclude sensors) never collide with other players.
 * Player-vs-player blocking is deliberately out of scope for M1: it would make
 * client prediction depend on remote players' (interpolated, i.e. past) positions.
 */
export function createPlayerCollider(phys: PhysicsWorld, x: number, y: number, z: number): RAPIER.Collider {
  const desc = RAPIER.ColliderDesc.capsule(PLAYER_SHAPE.halfHeight, PLAYER_SHAPE.radius)
    .setTranslation(x, y, z)
    .setSensor(true);
  return phys.world.createCollider(desc);
}

export function removePlayerCollider(phys: PhysicsWorld, collider: RAPIER.Collider): void {
  phys.world.removeCollider(collider, false);
}
