import { TIPPING, propMovement, type PropSize } from "../constants/props.js";
import { burstSkill } from "../constants/movement.js";
import type { MoveParams, TipProfile } from "../constants/movement.js";
import {
  anvil, appleBasket, barrel, bench, bucket, chair, crate, feedTrough, flowerPot, gasCan, keg, logStump, metalDrum, milkCan, oilLantern,
  paintCan, propaneTank, pumpkin, rockingChair, sack, sawHorse, smallHayBale, stool, table, tableLamp, tire, toolbox,
  wateringCan, wheelbarrow, woodenBox,
} from "../map/furniture.js";
import type { MapShape } from "../map/types.js";
import { axialBounds, scaleShape } from "./bounds.js";
import type { PropType } from "./types.js";

interface PropSpec {
  id: string;
  name: string;
  home: PropType["home"];
  kit: () => MapShape[];
  size: PropSize;
  scale?: number;
  movement?: Partial<MoveParams>;
  transformable?: boolean;
}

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
  const b = axialBounds(shapes);
  if (b.minY < -1e-6) throw new Error(`prop ${spec.id}: geometry extends below its base (${b.minY})`);
  const collision = { radius: roundUp(b.radius), height: roundUp(b.maxY) };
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
    movement: { ...move, tip: tipProfile(spec.size, collision.radius, collision.height), skill: burstSkill(move.walkSpeed) },
    rotation: { axis: "yaw" },
    transformable: spec.transformable ?? true,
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
function tipProfile(size: PropSize, r: number, h: number): TipProfile {
  const cls = TIPPING.bySize[size];
  const inertia = (3 * r * r + h * h) / 12 + (h * h) / 4 + r * r;
  const lever = (h / 2) / inertia;
  const stiffness = ((TIPPING.gravity * r) / inertia) * cls.recovery;
  const g = lever * cls.mass;
  return {
    accelGain: TIPPING.accelScale * g,
    landingGain: TIPPING.landingScale * g,
    takeoffGain: TIPPING.takeoffScale * g,
    hitGain: g,
    stiffness,
    damping: 2 * cls.dampingRatio * Math.sqrt(stiffness),
    maxTilt: (cls.maxTiltDeg * Math.PI) / 180,
    maxAngVel: cls.maxAngVel,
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
  definePropType({ id: "flower_pot", name: "Flower pot", home: "farmhouse", kit: flowerPot, size: "small" }),
  definePropType({ id: "table_lamp", name: "Table lamp", home: "farmhouse", kit: tableLamp, size: "small" }),
  definePropType({ id: "bucket", name: "Bucket", home: "farmhouse", kit: bucket, size: "small" }),
  // Barn
  definePropType({ id: "hay_bale", name: "Hay bale", home: "barn", kit: smallHayBale, size: "large" }),
  definePropType({ id: "barrel", name: "Wooden barrel", home: "barn", kit: barrel, size: "medium" }),
  definePropType({ id: "crate", name: "Wooden crate", home: "barn", kit: () => crate(0.7), size: "medium" }),
  definePropType({ id: "watering_can", name: "Watering can", home: "barn", kit: wateringCan, size: "small" }),
  definePropType({ id: "stool", name: "Wooden stool", home: "barn", kit: stool, size: "small" }),
  // Outdoor
  definePropType({ id: "tire", name: "Tractor tyre", home: "outdoor", kit: tire, size: "large" }),
  definePropType({ id: "drum", name: "Metal drum", home: "outdoor", kit: metalDrum, size: "medium" }),
  definePropType({ id: "wheelbarrow", name: "Wheelbarrow", home: "outdoor", kit: wheelbarrow, size: "large" }),
  definePropType({ id: "sack", name: "Sack", home: "outdoor", kit: sack, size: "small" }),
  definePropType({ id: "wooden_box", name: "Wooden box", home: "outdoor", kit: woodenBox, size: "small" }),
  // Milestone 8: fifteen more, for the stable, machine shed, orchard and pasture (and a few for the old areas).
  definePropType({ id: "rocking_chair", name: "Rocking chair", home: "farmhouse", kit: rockingChair, size: "medium" }),
  definePropType({ id: "oil_lantern", name: "Oil lantern", home: "farmhouse", kit: oilLantern, size: "small" }),
  definePropType({ id: "paint_can", name: "Paint can", home: "farmhouse", kit: paintCan, size: "small" }),
  definePropType({ id: "milk_can", name: "Milk churn", home: "barn", kit: milkCan, size: "small" }),
  definePropType({ id: "toolbox", name: "Toolbox", home: "barn", kit: toolbox, size: "small" }),
  definePropType({ id: "anvil", name: "Anvil", home: "barn", kit: anvil, size: "medium" }),
  definePropType({ id: "saw_horse", name: "Saw horse", home: "barn", kit: sawHorse, size: "medium" }),
  definePropType({ id: "keg", name: "Keg", home: "barn", kit: keg, size: "medium" }),
  definePropType({ id: "pumpkin", name: "Pumpkin", home: "outdoor", kit: pumpkin, size: "small" }),
  definePropType({ id: "apple_basket", name: "Apple basket", home: "outdoor", kit: appleBasket, size: "small" }),
  definePropType({ id: "gas_can", name: "Jerry can", home: "outdoor", kit: gasCan, size: "small" }),
  definePropType({ id: "log_stump", name: "Log stump", home: "outdoor", kit: logStump, size: "medium" }),
  definePropType({ id: "propane_tank", name: "Gas cylinder", home: "outdoor", kit: propaneTank, size: "medium" }),
  definePropType({ id: "bench", name: "Wooden bench", home: "outdoor", kit: bench, size: "large" }),
  definePropType({ id: "feed_trough", name: "Feed trough", home: "outdoor", kit: feedTrough, size: "large" }),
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
