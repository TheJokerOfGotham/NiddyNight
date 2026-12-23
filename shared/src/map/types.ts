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

/**
 * A model the client draws INSTEAD of the shapes that carry it (furniture, fixtures). The shapes stay
 * the collision, and what is drawn if the model file can't be loaded. Never read by physics or the server.
 */
export interface SkinRef {
  /** Node name in the model bundles (client/src/assets/modelLibrary.ts). */
  model: string;
  pos: Vec3;
  yaw: number;
  scale: number;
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
  /** Nobody can stay on top of it: bodies slide off, away from its middle or its ridge (SLIDE). */
  slippery?: boolean;
  /** Drawn as part of this model instead (client rendering only); see skinned(). */
  skin?: SkinRef;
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

/**
 * Straight ramp (stairs collide as one of these, so walking up is smooth). Local space: the base
 * is the rectangle x in [-length/2, length/2], z in [-width/2, width/2] at y = 0 and the top
 * surface rises toward +x from `heightLow` (at x = -length/2) to `heightHigh` (at +x).
 * `pos` is the centre of the base; turn it with `rot` (yaw). Rendered and collided as the same convex hull.
 */
export interface RampShape extends ShapeBase {
  kind: "ramp";
  length: number;
  width: number;
  heightLow: number;
  heightHigh: number;
}

/**
 * A block with a hipped roof (the corn): walls `wall` high round the rectangle `length` (local X) by
 * `width` (local Z), then rising `slope` metres per metre inwards from every side: a pyramid over a
 * square, a ridge along the middle of anything longer. `pos` is the centre of the base.
 */
export interface HipShape extends ShapeBase {
  kind: "hip";
  length: number;
  width: number;
  wall: number;
  slope: number;
}

export type MapShape = BoxShape | CylinderShape | PrismShape | RampShape | HipShape;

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
  /** Height of the stalks at the edge of the corn; further in they follow the roof of its collision ("hip" shapes). */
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
  /** Milestone 7 vegetation: weed clumps along walls and fences, long and short grass along the boundary fence, bare dead trees in the tree line. */
  weedCount?: number;
  fenceGrassCount?: number;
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
  kind: "bell" | "tractor" | "crates" | "tap";
  stand: Vec3;
  /** Where the effect happens (and the panel the player must see). */
  point: Vec3;
  /** Players further than this don't hear or see it (metres). */
  hearRadius: number;
  /** How long the effect runs (ticks): ringing, engine running, crates down. */
  effectTicks: number;
  /** From the press until it goes off; absent: BALANCE.environment.distraction.armDelayTicks. */
  delayTicks?: number;
}

export interface Interactives {
  doors: DoorDef[];
  /** Switchable light groups, by name (index = synced state index). */
  lightGroups: string[];
  /** Groups whose lamps flicker often (a faulty fitting), not just now and then. Visual only. */
  flickery?: string[];
  switches: LightSwitchDef[];
  devices: DeviceDef[];
}

/** A prison (cage) captured survivors are held in; rescued at its lock. */
export interface PrisonSite {
  id: string;
  name: string;
  /** Inside of the cage. */
  area: Rect;
  lock: { stand: Vec3; point: Vec3 };
  /** Where captured survivors are held (feet positions); the prison's capacity. */
  slots: Vec3[];
  /** Released survivors appear near here (the free-spot search picks a clear place). */
  release: Vec3;
  lamp: Vec3;
}

/** An escape door (a double gate in the perimeter fence). */
export interface EscapeSite {
  id: string;
  name: string;
  /** Stand here, with the doors open, to escape. */
  zone: Rect;
  /** Gate leaves (client-animated): hinge points; closed, each leaf runs along `axis` toward the other. */
  hinges: Vec3[];
  axis: "x" | "z";
  leafLength: number;
  /** The leaves swing open toward this side of the fence (+1 or -1 along the other axis). */
  openSide: 1 | -1;
  lamp: Vec3;
  /** The gate's switch (on the inside of a post): survivors hold E here to open the gate once it has power. */
  lever: { stand: Vec3; point: Vec3 };
}

export interface RoundSites {
  /** Machines survivors repair (Milestone 8: seven, five required). */
  objectives: ObjectiveSite[];
  /** Milestone 8: four prisons around the map. */
  prisons: PrisonSite[];
  /** Two escape gates, each opened at its own switch once enough machines are repaired. */
  escapes: EscapeSite[];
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
  /** Match start: the pools the server draws the hunter's and the survivors' spawns from (feet positions; see SpawnSystem). */
  roleSpawns: { hunter: Vec3[]; survivor: Vec3[] };
  /** Machines, prisons and escape doors (see farm/objectives.ts). */
  round: RoundSites;
  /** Doors, light switches and distraction devices (Milestone 6). */
  interactives: Interactives;
  /** Named regions, for labels, tests and debugging. */
  areas: MapArea[];
  /** Rooms and passages under the ground, and the stairs down to them (for the map on the HUD; the geometry is in `shapes`). */
  underground?: { floorY: number; spaces: Rect[]; stairs: Rect[] };
  /** Below this height a player is considered out of the world and respawned. */
  killY: number;
  /**
   * Milestone 8 seeded prop placement: one slot per prop instance (same order
   * as `props`), saying where that prop may stand in a given match.
   */
  propSlots: PropSlot[];
  /** Extra places props must keep clear of (stairs, stairwells, doorways…), each at a floor level. */
  placementKeepOut: Array<{ rect: Rect; y: number }>;
  /** Main walking lanes (polylines at a floor level): a moved prop never blocks them. */
  navLanes: Array<{ points: Array<[number, number]>; y: number; halfWidth: number }>;
}

/**
 * Where one prop may stand this match: one of its anchors (the first is the
 * authored pose, always valid), moved by up to `jitter` metres and turned by
 * up to `spin` radians; or (if `zone` is set) anywhere in that rectangle at
 * height `zone.y`. Every candidate is validated; if none fits, the prop
 * stands at its authored pose.
 */
export interface PropSlot {
  anchors: Array<{ pos: Vec3; yaw: number }>;
  jitter: number;
  spin: number;
  zone?: { rect: Rect; y: number };
}
