import type { PropInstance } from "../props/types.js";

/**
 * Map data model. A map is plain data: the client turns it into meshes and the
 * server (and client prediction) turn the same data into Rapier colliders.
 * Nothing here knows about Three.js or Rapier.
 *
 * Units are metres, +Y is up, -Z is "north". `pos` is the shape centre unless
 * stated otherwise. Rotations are Euler XYZ in radians (Three.js default order).
 */
export type Vec3 = readonly [number, number, number];

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface ShapeBase {
  pos: Vec3;
  rot?: Vec3;
  /** Base colour (sides of boxes, whole surface otherwise). */
  color: number;
  /** Generates a collider. Default true. */
  collide?: boolean;
  /** Rendered. Default true. Invisible colliders are used for boundaries and corn blocks. */
  visible?: boolean;
  /** Rendered unlit and glowing (lamps, lit windows). Not affected by scene lights. */
  emissive?: boolean;
  /** Emissive shapes that belong to a switchable light group go dark with it. */
  lightGroup?: string;
  /** Surface detail pattern (client rendering only); inferred from the colour when absent. */
  detail?: string;
}

export interface BoxShape extends ShapeBase {
  kind: "box";
  /** Full extents (x, y, z) before rotation. */
  size: Vec3;
  /** Optional colour for the +Y face (e.g. grass on top of earth). */
  topColor?: number;
  /** Ground tops are rendered subdivided with ground colouring. */
  surface?: "ground";
}

/**
 * An N-sided vertical prism or frustum (cylinder, cone, tank…). Rendered and
 * collided as the SAME convex polygon, so collision exactly matches what you see.
 */
export interface CylinderShape extends ShapeBase {
  kind: "cylinder";
  radius: number;
  /** Top radius; defaults to `radius`. 0 makes a cone. */
  radiusTop?: number;
  height: number;
  segments: number;
}

/**
 * Triangular prism (gables, wedges). Cross-section in local XY: base from
 * (-w/2, 0) to (w/2, 0), apex at (0, h). Extruded along local Z by `depth`,
 * centred. `pos` is the centre of the base edge.
 */
export interface PrismShape extends ShapeBase {
  kind: "prism";
  width: number;
  height: number;
  depth: number;
}

export type MapShape = BoxShape | CylinderShape | PrismShape;

export interface MapLight {
  pos: Vec3;
  color: number;
  intensity: number;
  /** Range in metres. Lights are unshadowed point lights. */
  distance: number;
  /** Switchable group (see Interactives.lightGroups); always on if absent. */
  group?: string;
}

/** Visual-only instanced vegetation, described as data so every client generates the same set. */
export interface DecorDefinition {
  /** Cells filled with corn stalks. */
  corn: Rect[];
  cornHeight: number;
  /** Areas where grass tufts may be scattered (shapes and holes are avoided automatically). */
  grassAreas: Rect[];
  grassCount: number;
  /** Trees are scattered in this ring: inside `outer` but outside `inner`. */
  treeRing: { outer: Rect; inner: Rect; count: number };
  /** Paths drawn as dirt on the ground: polylines with a half-width. */
  dirtPaths: Array<{ points: Array<[number, number]>; halfWidth: number }>;
  /** Ground areas tinted a different colour (barn dirt floor, shed floor…). */
  groundPatches: Array<{ rect: Rect; color: number }>;
  /** No grass tufts inside these (building interiors). */
  grassExclusions: Rect[];
  /** Milestone 7 vegetation: weed clumps along walls and fences, bushes by the boundary, bare dead trees in the tree line. */
  weedCount?: number;
  bushCount?: number;
  deadTreeCount?: number;
}

/** A survivor objective station. */
export interface ObjectiveSite {
  id: string;
  name: string;
  /** What the HUD tells survivors to do. */
  task: string;
  /** Feet point survivors must be near (horizontal range, about the same floor). */
  stand: Vec3;
  /** The panel the player's eye must see (line of sight). */
  point: Vec3;
  /** Where the client draws the station's state lamp. */
  lamp: Vec3;
}

/**
 * A hinged door in a wall opening. The leaf runs from the hinge along
 * `closedDir` when closed and along `openDir` when open (swung 90° into the
 * room). Directions are unit axis vectors (x, z): no trigonometry, so client
 * and server colliders are bit-identical.
 */
export interface DoorDef {
  id: string;
  name: string;
  /** Hinge at floor level (leaf's bottom edge). */
  hinge: Vec3;
  closedDir: readonly [number, number];
  openDir: readonly [number, number];
  width: number;
  height: number;
  thickness: number;
}

/** A switch box that toggles one light group (press E). */
export interface LightSwitchDef {
  id: string;
  name: string;
  group: string;
  stand: Vec3;
  point: Vec3;
}

/** A distraction survivors can rig (press E); it goes off a moment later. */
export interface DeviceDef {
  id: string;
  name: string;
  kind: "bell" | "tractor" | "crates";
  stand: Vec3;
  /** Where the effect happens (and the panel the player must see). */
  point: Vec3;
  /** Players further than this don't hear or see it (metres). */
  hearRadius: number;
  /** How long the effect runs (ticks): ringing, engine running, crates down. */
  effectTicks: number;
}

export interface Interactives {
  doors: DoorDef[];
  /** Switchable light groups, by name (index = synced state index). */
  lightGroups: string[];
  switches: LightSwitchDef[];
  devices: DeviceDef[];
}

export interface RoundSites {
  objectives: ObjectiveSite[];
  holding: { area: Rect; lock: { stand: Vec3; point: Vec3 }; slots: Vec3[]; release: Vec3; lamp: Vec3 };
  escape: { zone: Rect; hinges: Vec3[]; leafLength: number; lamp: Vec3 };
}

export interface MapArea {
  name: string;
  rect: Rect;
}

export interface MapDefinition {
  name: string;
  /** Playable area; enclosed by invisible boundary walls. */
  bounds: Rect;
  shapes: MapShape[];
  lights: MapLight[];
  decor: DecorDefinition;
  /**
   * Transformable props placed in the map (separate from `shapes`: they are
   * not part of the static geometry, because players can take them over).
   */
  props: PropInstance[];
  /** Feet positions (lobby / warm-up). */
  spawnPoints: Vec3[];
  /** Match start: the hunter's spawn(s) and the survivors' spawns spread over the map (feet positions). */
  roleSpawns: { hunter: Vec3[]; survivor: Vec3[] };
  /** Objective stations, holding cage and escape gate (see farm/objectives.ts). */
  round: RoundSites;
  /** Doors, light switches and distraction devices (Milestone 6). */
  interactives: Interactives;
  /** Named regions, for labels, tests and debugging. */
  areas: MapArea[];
  /** Below this height a player is considered out of the world and respawned. */
  killY: number;
}
