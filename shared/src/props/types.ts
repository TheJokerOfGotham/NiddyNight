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
   * Collision: an upright cylinder around the base centre. Derived from the
   * shapes, so the visible prop always fits inside it. Upright cylinders are
   * yaw-invariant: a controlled prop can turn freely without its collision
   * ever rotating into a wall.
   */
  collision: { radius: number; height: number };
  /** Movement while a player controls it (by size class unless overridden). */
  movement: MoveParams;
  /** Rotation constraints: props stay upright and only turn about Y, at `movement.turnRate`. */
  rotation: { axis: "yaw" };
  /** Whether players may transform into it. */
  transformable: boolean;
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
