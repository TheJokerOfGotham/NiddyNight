import type { MoveParams } from "../constants/movement.js";
import type { PropSize } from "../constants/props.js";
import type { MapShape, Vec3 } from "../map/types.js";

/**
 * A prop TYPE: what a wooden chair is. Many instances share one type.
 * Pure data, so the client renders it and the server/client physics collide
 * with it from the same definition.
 */
export interface PropType {
  /** Unique type id, e.g. "chair". */
  id: string;
  /** Display name, e.g. "Wooden chair". */
  name: string;
  /** Where this kind of object is typically found (for docs/tests; not a placement rule). */
  home: "farmhouse" | "barn" | "outdoor";
  /**
   * Geometry reference: the shared furniture kit the prop is built from (in
   * kit units), in prop-local space: origin at the centre of the base, front
   * facing -Z. The client renders exactly these shapes.
   */
  kit: () => MapShape[];
  /** Uniform scale applied to the kit. */
  scale: number;
  /** Final shapes (kit × scale). Derived. */
  shapes: readonly MapShape[];
  /**
   * Material configuration. Props use the map's flat-shaded, vertex-coloured
   * Lambert material (colours live in the shapes), so a prop looks exactly like
   * the same object would as static scenery.
   */
  material: { shading: "flat-vertex-color"; castShadow: boolean; receiveShadow: boolean };
  size: PropSize;
  /**
   * Collision, derived from the shapes so the visible prop always fits inside:
   * an upright cylinder (`radius`, `height`) around the base centre, which always
   * encloses the prop and is what spacing, placement, cameras and rays use; and,
   * unless the prop is round, a box (`box`, half extents on the prop's own X and Z)
   * that is what actually collides, turned with the prop's yaw. Round props
   * (`box` null) collide as the cylinder.
   */
  collision: PropCollision;
  /** Movement while a player controls it (by size class unless overridden). */
  movement: MoveParams;
  /** Rotation constraints: props stay upright and only turn about Y, at `movement.turnRate`. */
  rotation: { axis: "yaw" };
  /** Whether players may transform into it. */
  transformable: boolean;
  /**
   * Pieces drawn separately so they can move about a pivot (a clock's
   * pendulum, cupboard doors, a wheel, a rattling lid, a scarecrow's arms).
   * Visual only: collision is the type's cylinder, which encloses them at rest.
   */
  parts: readonly PropPart[];
  /** What the prop is made of and how it behaves beyond moving (sound, ambient motion, effects, interaction). */
  behaviour: PropBehaviour;
}

/** A prop type's collision volume (see PropType.collision). */
export interface PropCollision {
  radius: number;
  height: number;
  /** Half extents of the collision box (prop-local X, Z); null: the prop is round and collides as the cylinder. */
  box: { hx: number; hz: number } | null;
}

/** Impact / movement sound family. */
export type PropMaterial = "wood" | "metal" | "hollow" | "hay" | "cloth" | "ceramic" | "rubber";

/**
 * How an animated part moves (client-side, from time and the prop's synced state):
 *  - sway: idle wind sway, `amp` rad at `rate` rad/s (scarecrow arms);
 *  - pendulum: steady swing, `amp` rad at `rate` rad/s (clock);
 *  - door: opens to `amp` rad when the prop's door flag is set (cupboard);
 *  - rattle: jitters by up to `amp` rad when the prop moves, lands or is struck (toolbox lid);
 *  - wheel: turns with the distance travelled, `rate` = 1 / wheel radius (wheelbarrow).
 */
export type PartMotion = "sway" | "pendulum" | "door" | "rattle" | "wheel";

export interface PropPart {
  id: string;
  /** Final shapes (kit × scale), in prop-local space at rest. */
  shapes: readonly MapShape[];
  /** Rotation pivot (prop-local, scaled) and local axis. */
  pivot: Vec3;
  axis: "x" | "y" | "z";
  motion: PartMotion;
  amp: number;
  rate: number;
}

export interface PropBehaviour {
  material: PropMaterial;
  /** Whole-body idle rocking about the prop's local X axis (rocking chair, rocking horse): `amp` rad at `rate` rad/s. */
  idleRock: { amp: number; rate: number } | null;
  /** Sound while it moves (heard by everyone nearby): a squeaky wheel, a rattling lid. */
  moveSound: "squeak" | "rattle" | null;
  /** A steady ambient sound (originals and copies alike): a ticking clock. */
  ambientSound: "tick" | null;
  /** Watering can: leaves a short-lived wet trail while moving and spills when it tips over. */
  water: boolean;
  /** Birdhouse: birds burst out when it is disturbed (E, struck, knocked over). */
  birds: boolean;
  /** Cupboard: doors anyone can open and close with E (originals and copies). */
  doors: boolean;
  /** Seat height (m) a human can sit at when standing still on it (bench), or 0. */
  seat: number;
}

/** One placed prop. `id` is unique across the map and doubles as the index into the props array. */
export interface PropInstance {
  id: number;
  type: string;
  /** Base centre (where the prop touches its support). */
  pos: Vec3;
  /** Rotation about Y. */
  yaw: number;
}

/** A prop's resting pose (base centre + yaw). */
export interface PropPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
