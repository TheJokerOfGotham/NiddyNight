import { PROP_RULES, ROLLING, TIPPING, propMovement, type PropSize } from "../constants/props.js";
import { burstSkill } from "../constants/movement.js";
import type { MoveParams, PoseProfile, TipProfile } from "../constants/movement.js";
import {
  anvil, appleBasket, barrel, bench, birdhouse, bucket, chair, clockPendulum, crate, cupboard, cupboardDoor, feedTrough, flowerPot, gasCan,
  grandfatherClock, hoseCoil, keg, logStump, metalDrum, milkCan, milkCrate, milkingStool, oilLantern, rubberBoot, washBasin, woodenPallet, paintCan, propaneTank, pumpkin, rockingChair, rockingHorse, roundBale, sack,
  sawHorse, scarecrow, scarecrowArms, smallHayBale, stepLadder, stool, table, tableLamp, tire, toolbox, toolboxLid, wateringCan, wheelbarrow,
  wheelbarrowWheel, woodenBox,
} from "../map/furniture.js";
import type { MapShape, Vec3 } from "../map/types.js";
import { axialBounds, boxExtents, scaleShape } from "./bounds.js";
import type { PartMotion, PropBehaviour, PropCollision, PropMaterial, PropPart, PropType } from "./types.js";

interface PartSpec {
  id: string;
  kit: () => MapShape[];
  pivot: Vec3;
  axis: PropPart["axis"];
  motion: PartMotion;
  amp?: number;
  rate?: number;
}

interface PropSpec {
  id: string;
  name: string;
  home: PropType["home"];
  kit: () => MapShape[];
  size: PropSize;
  scale?: number;
  movement?: Partial<MoveParams>;
  transformable?: boolean;
  /** Round enough to roll on its side (tyres, drums, barrels, cans...). */
  rollable?: boolean;
  /** Impact / movement sound family (default wood). */
  material?: PropMaterial;
  parts?: PartSpec[];
  behaviour?: Partial<Omit<PropBehaviour, "material">>;
  /** Tipping response: damping and stiffness scales (a rocker rocks on longer), topple rules. */
  tip?: { damping?: number; stiffness?: number; hitTopple?: boolean; bumpTopple?: number };
  /** Rolling feel (see PoseProfile): friction, damping, steering, top speed factor. */
  roll?: { resistance?: number; damping?: number; turnRate?: number; turnLoss?: number; speedFactor?: number };
}

const NO_BEHAVIOUR: Omit<PropBehaviour, "material"> = {
  idleRock: null, moveSound: null, ambientSound: null, water: false, birds: false, doors: false, seat: 0,
};

/** Half extents (both) at least this share of the enclosing radius: the prop is round. */
const ROUND_FILL = 0.9;

/**
 * Collision cylinders are rounded up to the next centimetre, plus 1 cm. The
 * value is first snapped to a micrometre so float noise (e.g. a 0.30 m rim
 * measuring 0.30000000000000004) can never push it into a different
 * centimetre on different machines.
 */
const roundUp = (v: number) => (Math.ceil(Math.round(v * 1e6) / 1e4) + 1) / 100;

/** Builds a full prop type from a short spec; collision is derived from the geometry. */
export function definePropType(spec: PropSpec): PropType {
  const scale = spec.scale ?? 1;
  const shapes = spec.kit().map((s) => (scale === 1 ? s : scaleShape(s, scale)));
  const parts: PropPart[] = (spec.parts ?? []).map((p) => ({
    id: p.id,
    shapes: p.kit().map((s) => (scale === 1 ? s : scaleShape(s, scale))),
    pivot: [p.pivot[0] * scale, p.pivot[1] * scale, p.pivot[2] * scale],
    axis: p.axis,
    motion: p.motion,
    amp: p.amp ?? 0,
    rate: p.rate ?? 0,
  }));
  // The collision cylinder encloses the parts at rest too.
  const all = [...shapes, ...parts.flatMap((p) => p.shapes)];
  const b = axialBounds(all);
  if (b.minY < -1e-6) throw new Error(`prop ${spec.id}: geometry extends below its base (${b.minY})`);
  // Anything that fills less than ROUND_FILL of its enclosing circle collides as a box;
  // round things (barrels, tyres, buckets...) keep the cylinder, which is the better fit for them.
  const ext = boxExtents(all);
  const round = Math.min(ext.hx, ext.hz) >= ROUND_FILL * b.radius;
  const box = round ? null : { hx: roundUp(ext.hx), hz: roundUp(ext.hz) };
  const collision: PropCollision = { radius: roundUp(b.radius), height: roundUp(b.maxY), box };
  const move = { ...propMovement(spec.size), ...spec.movement };
  return {
    id: spec.id,
    name: spec.name,
    home: spec.home,
    kit: spec.kit,
    scale,
    shapes,
    material: { shading: "flat-vertex-color", castShadow: false, receiveShadow: true },
    size: spec.size,
    collision,
    movement: {
      ...move,
      tip: tipProfile(spec.size, collision.radius, collision.height, spec.tip),
      pose: poseProfile(spec.size, collision.radius, collision.height, collision.box, move.walkSpeed, spec.rollable ?? false, spec.roll),
      skill: burstSkill(move.walkSpeed),
    },
    rotation: { axis: "yaw" },
    transformable: spec.transformable ?? true,
    parts,
    behaviour: { ...NO_BEHAVIOUR, ...spec.behaviour, material: spec.material ?? "wood" },
  };
}

/**
 * Tipping profile from the prop's size and proportions, treating it as a
 * uniform upright cylinder (radius r, height h) that tips about its base edge:
 *  - moment of inertia about the base edge, per unit mass: I = (3r²+h²)/12 + r² + h²/4;
 *  - an inertial push at the centre of mass (height h/2) gives angular
 *    acceleration ∝ (h/2)/I: tall, narrow things (barrel, lamp) tip more easily
 *    than squat, wide ones (tyre, hay bale);
 *  - gravity restores it with torque ∝ g·r, so stiffness ∝ g·r/I: a wide base
 *    snaps back, a tall barrel sways back slowly.
 * Size class scales the response and recovery and adds damping and hard limits.
 */
function tipProfile(size: PropSize, r: number, h: number, o: PropSpec["tip"] = {}): TipProfile {
  const cls = TIPPING.bySize[size];
  const inertia = (3 * r * r + h * h) / 12 + (h * h) / 4 + r * r;
  const lever = (h / 2) / inertia;
  const stiffness = ((TIPPING.gravity * r) / inertia) * cls.recovery * (o.stiffness ?? 1);
  const g = lever * cls.mass;
  return {
    accelGain: TIPPING.accelScale * g,
    landingGain: TIPPING.landingScale * g,
    takeoffGain: TIPPING.takeoffScale * g,
    hitGain: g,
    stiffness,
    damping: 2 * cls.dampingRatio * Math.sqrt(stiffness) * (o.damping ?? 1),
    maxTilt: (cls.airMaxTiltDeg * Math.PI) / 180,
    groundMaxTilt: (cls.maxTiltDeg * Math.PI) / 180,
    maxAngVel: cls.maxAngVel,
    // Topple: the centre of mass (height h/2) passes over the base edge.
    critical: Math.atan2(2 * r, h),
    hitTopple: o.hitTopple ?? false,
    bumpTopple: o.bumpTopple ?? 0,
  };
}

/**
 * Falling over, lying and rolling, from the collision cylinder (see PoseProfile).
 * The upright collider is the one formSpec() builds (taller than the prop, for
 * the camera pivot); lying, it is the prop's own cylinder on its side.
 */
function poseProfile(size: PropSize, r: number, h: number, box: PropCollision["box"], walkSpeed: number, rollable: boolean, o: PropSpec["roll"] = {}): PoseProfile {
  const uprightHalf = (h + PROP_RULES.eyeAboveTop + PROP_RULES.headroomAboveEye) / 2;
  const lyingOffY = r - uprightHalf;
  const R = Math.hypot(r, h / 2);
  const iEdge = (3 * r * r + h * h) / 12 + R * R;
  return {
    radius: r,
    box,
    length: h,
    uprightHalf,
    lyingOffY,
    lyingEye: lyingOffY + r - ROLLING.lyingEyeBelowTop,
    rollable,
    // Gravity's torque about the base edge over its moment of inertia (g·R/I), scaled.
    fallAccel: ((TIPPING.gravity * R) / iEdge) * ROLLING.fallAccelScale,
    maxRollSpeed: Math.min(walkSpeed * (o.speedFactor ?? ROLLING.speedFactor), ROLLING.speedCap),
    getUpTicks: rollable ? ROLLING.getUpTicks.rollable : ROLLING.getUpTicks.other,
    handoff: Math.min(ROLLING.riseHandoffMax, (TIPPING.bySize[size].maxTiltDeg * Math.PI) / 180 * 0.9),
    rollResistance: o.resistance ?? ROLLING.rollResistance,
    rollDamping: o.damping ?? ROLLING.rollDamping,
    rollTurnRate: o.turnRate ?? ROLLING.rollTurnRate,
    turnLoss: o.turnLoss ?? 0,
  };
}

/**
 * The prop catalogue. Order is stable (it is the type index used by the
 * client's batched mesh); add new types at the end.
 */
export const PROP_TYPES: readonly PropType[] = [
  // Farmhouse
  definePropType({ id: "chair", name: "Wooden chair", home: "farmhouse", kit: chair, size: "medium" }),
  definePropType({ id: "table", name: "Wooden table", home: "farmhouse", kit: () => table(0.9, 0.6, 0.74), size: "medium" }),
  definePropType({ id: "flower_pot", name: "Flower pot", home: "farmhouse", kit: flowerPot, size: "small", material: "ceramic" }),
  definePropType({ id: "table_lamp", name: "Table lamp", home: "farmhouse", kit: tableLamp, size: "small", material: "ceramic" }),
  definePropType({ id: "bucket", name: "Bucket", home: "farmhouse", kit: bucket, size: "small", rollable: true, material: "metal" }),
  // Barn
  // Square bales tumble end over end when struck (they can't roll).
  definePropType({ id: "hay_bale", name: "Hay bale", home: "barn", kit: smallHayBale, size: "large", material: "hay", tip: { hitTopple: true } }),
  // Wooden barrel: rolls and tumbles for real; a hit bowls it over.
  definePropType({
    id: "barrel", name: "Wooden barrel", home: "barn", kit: barrel, size: "medium", rollable: true,
    tip: { hitTopple: true }, roll: { resistance: 1.0, damping: 0.12 },
  }),
  definePropType({ id: "crate", name: "Wooden crate", home: "barn", kit: () => crate(0.7), size: "medium" }),
  definePropType({ id: "watering_can", name: "Watering can", home: "barn", kit: wateringCan, size: "small", material: "metal", behaviour: { water: true } }),
  definePropType({ id: "stool", name: "Wooden stool", home: "barn", kit: stool, size: "small" }),
  // Outdoor
  // Tractor tyre: rubber, rolls far and fast, and is hard to steer at speed.
  definePropType({
    id: "tire", name: "Tractor tyre", home: "outdoor", kit: tire, size: "large", rollable: true, material: "rubber",
    roll: { resistance: 0.55, damping: 0.06, turnRate: 1.3, turnLoss: 0.75, speedFactor: 1.7 },
  }),
  // Oil drum: wobbles, is knocked over by a hit, rings when it hits things, keeps rolling and slows gradually.
  definePropType({
    id: "drum", name: "Oil drum", home: "outdoor", kit: metalDrum, size: "medium", rollable: true, material: "metal",
    tip: { hitTopple: true, damping: 0.7 }, roll: { resistance: 0.6, damping: 0.08 },
  }),
  // Wheelbarrow: rides on its wheel, so it coasts and turns wide; it squeaks when moving.
  definePropType({
    id: "wheelbarrow", name: "Wheelbarrow", home: "outdoor", kit: wheelbarrow, size: "large", material: "metal",
    movement: { walkSpeed: 3.5, groundDecel: 6, groundAccel: 10, turnRate: 1.8 },
    parts: [{ id: "wheel", kit: wheelbarrowWheel, pivot: [0, 0.2, -0.55], axis: "x", motion: "wheel", rate: 1 / 0.2 }],
    behaviour: { moveSound: "squeak" },
  }),
  definePropType({ id: "sack", name: "Sack", home: "outdoor", kit: sack, size: "small", material: "cloth" }),
  definePropType({ id: "wooden_box", name: "Wooden box", home: "outdoor", kit: woodenBox, size: "small" }),
  // Milestone 8: fifteen more, for the stable, machine shed, orchard and pasture (and a few for the old areas).
  // Rocking chair: rocks gently at rest, swings on longer after a bump, then settles.
  definePropType({
    id: "rocking_chair", name: "Rocking chair", home: "farmhouse", kit: rockingChair, size: "medium",
    tip: { damping: 0.35, stiffness: 0.6 }, behaviour: { idleRock: { amp: 0.035, rate: 2.2 } },
  }),
  definePropType({ id: "oil_lantern", name: "Oil lantern", home: "farmhouse", kit: oilLantern, size: "small", material: "metal" }),
  definePropType({ id: "paint_can", name: "Paint can", home: "farmhouse", kit: paintCan, size: "small", rollable: true, material: "metal" }),
  definePropType({ id: "milk_can", name: "Milk churn", home: "barn", kit: milkCan, size: "small", rollable: true, material: "hollow" }),
  definePropType({
    id: "toolbox", name: "Toolbox", home: "barn", kit: toolbox, size: "small", material: "metal",
    parts: [{ id: "lid", kit: toolboxLid, pivot: [0, 0.24, 0.12], axis: "x", motion: "rattle", amp: 0.12 }],
    behaviour: { moveSound: "rattle" },
  }),
  definePropType({ id: "anvil", name: "Anvil", home: "barn", kit: anvil, size: "medium", material: "metal" }),
  definePropType({ id: "saw_horse", name: "Saw horse", home: "barn", kit: sawHorse, size: "medium" }),
  definePropType({ id: "keg", name: "Keg", home: "barn", kit: keg, size: "medium", rollable: true, tip: { hitTopple: true } }),
  definePropType({ id: "pumpkin", name: "Pumpkin", home: "outdoor", kit: pumpkin, size: "small", material: "hay" }),
  definePropType({ id: "apple_basket", name: "Apple basket", home: "outdoor", kit: appleBasket, size: "small" }),
  definePropType({ id: "gas_can", name: "Jerry can", home: "outdoor", kit: gasCan, size: "small", material: "hollow" }),
  definePropType({ id: "log_stump", name: "Log stump", home: "outdoor", kit: logStump, size: "medium", rollable: true }),
  definePropType({ id: "propane_tank", name: "Gas cylinder", home: "outdoor", kit: propaneTank, size: "medium", rollable: true, material: "hollow" }),
  // Farm bench: a human standing still on it sits down.
  definePropType({ id: "bench", name: "Wooden bench", home: "outdoor", kit: bench, size: "large", behaviour: { seat: 0.47 } }),
  definePropType({ id: "feed_trough", name: "Feed trough", home: "outdoor", kit: feedTrough, size: "large" }),
  // ---- Prop variety (new types: appended, so the earlier indices stay put) ----
  // Scarecrow: tall and slow; its arms sway in the wind (originals and copies alike).
  definePropType({
    id: "scarecrow", name: "Scarecrow", home: "outdoor", kit: scarecrow, size: "large", material: "cloth",
    parts: [{ id: "arms", kit: scarecrowArms, pivot: [0, 1.6, 0], axis: "z", motion: "sway", amp: 0.07, rate: 1.3 }],
  }),
  // Cupboard: doors open and close with E, for everyone to see.
  definePropType({
    id: "cupboard", name: "Small cupboard", home: "farmhouse", kit: cupboard, size: "medium",
    parts: [
      { id: "door_l", kit: cupboardDoor(-1), pivot: [-0.335, 0.56, -0.175], axis: "y", motion: "door", amp: -1.75 },
      { id: "door_r", kit: cupboardDoor(1), pivot: [0.335, 0.56, -0.175], axis: "y", motion: "door", amp: 1.75 },
    ],
    behaviour: { doors: true },
  }),
  // Rocking horse: rocks at rest, wobbles long on jumps and landings, settles back.
  definePropType({
    id: "rocking_horse", name: "Rocking horse", home: "farmhouse", kit: rockingHorse, size: "medium",
    tip: { damping: 0.3, stiffness: 0.55 }, behaviour: { idleRock: { amp: 0.05, rate: 2.6 } },
  }),
  // Stepladder: tall and narrow; a hit or running into a wall knocks it over, and lying down it blocks a passage.
  definePropType({
    id: "ladder", name: "Wooden ladder", home: "barn", kit: stepLadder, size: "medium",
    tip: { hitTopple: true, bumpTopple: 2.4 },
  }),
  // Grandfather clock: ticks and swings its pendulum (originals and copies alike).
  definePropType({
    id: "grandfather_clock", name: "Grandfather clock", home: "farmhouse", kit: grandfatherClock, size: "large",
    parts: [{ id: "pendulum", kit: clockPendulum, pivot: [0, 1.3, -0.15], axis: "z", motion: "pendulum", amp: 0.14, rate: Math.PI }],
    behaviour: { ambientSound: "tick" },
  }),
  // Birdhouse: birds burst out when it is disturbed (a brief distraction).
  definePropType({ id: "birdhouse", name: "Birdhouse", home: "outdoor", kit: birdhouse, size: "small", behaviour: { birds: true }, tip: { hitTopple: true } }),
  // Round hay bale: stands on end; knocked or tipped onto its side it rolls.
  definePropType({
    id: "round_bale", name: "Round hay bale", home: "outdoor", kit: roundBale, size: "large", rollable: true, material: "hay",
    tip: { hitTopple: true }, roll: { resistance: 1.8, damping: 0.2, turnRate: 1.1, turnLoss: 0.5 },
  }),
  // Dairy barn (appended: type indices are synced, so existing ones must not move).
  // Milking stool: rocks on its three short legs while idle, and after moving.
  definePropType({
    id: "milking_stool", name: "Milking stool", home: "barn", kit: milkingStool, size: "small",
    tip: { damping: 0.35, stiffness: 0.7 }, behaviour: { idleRock: { amp: 0.03, rate: 2.6 } },
  }),
  definePropType({ id: "milk_crate", name: "Milk crate", home: "barn", kit: milkCrate, size: "small", material: "metal", behaviour: { moveSound: "rattle" } }),
  definePropType({ id: "hose_coil", name: "Coiled hose", home: "barn", kit: hoseCoil, size: "small", rollable: true, material: "rubber" }),
  definePropType({ id: "wash_basin", name: "Wash basin", home: "barn", kit: washBasin, size: "small", material: "metal" }),
  definePropType({ id: "pallet", name: "Wooden pallet", home: "barn", kit: woodenPallet, size: "medium" }),
  // Big milk churn: wobbles for a long time when bumped (soft, lightly damped tip spring), and rolls.
  definePropType({
    id: "big_churn", name: "Big milk churn", home: "barn", kit: milkCan, scale: 1.6, size: "medium", rollable: true, material: "hollow",
    tip: { damping: 0.3, stiffness: 0.45 },
  }),
  definePropType({ id: "rubber_boot", name: "Rubber boot", home: "barn", kit: rubberBoot, size: "small", material: "rubber" }),
];

const BY_ID = new Map(PROP_TYPES.map((t, i) => [t.id, { type: t, index: i }]));

export function propType(id: string): PropType {
  const t = BY_ID.get(id)?.type;
  if (!t) throw new Error(`Unknown prop type "${id}"`);
  return t;
}

/** Stable index of a type in PROP_TYPES. */
export function propTypeIndex(id: string): number {
  const e = BY_ID.get(id);
  if (!e) throw new Error(`Unknown prop type "${id}"`);
  return e.index;
}
