import { block, box, cylinder, skinned } from "../builders.js";
import { C } from "../furniture.js";
import { rect } from "../geometry.js";
import type { EscapeSite, MapShape, ObjectiveSite, PrisonSite, RoundSites, Vec3 } from "../types.js";
import { CELLAR, HOUSE } from "./layout.js";
import { FARM_SITE_POSITIONS } from "./sitePositions.js";

/**
 * Round sites (Milestone 8): seven machines (five must be repaired), four
 * prisons, and two escape doors in the perimeter fence.
 *
 * Each machine has a stand point (survivors must be within range of it,
 * horizontally, at its floor level) and a panel point the player's eye must
 * see. A prison has a lock (stand + point) and slots where captives are held.
 * All geometry here is ordinary static map shapes (solid, rendered and
 * collided like everything else); state lamps and gate leaves are drawn by
 * the client.
 */
const F = HOUSE.floorY, CF = CELLAR.floorY;

type Dir = "+x" | "-x" | "+z" | "-z";
/** Marks shapes that already stand in the map as drawn by a model whose origin is at `pos`, turned by `yaw`. */
export const skinnedAt = (model: string, pos: Vec3, yaw: number, shapes: MapShape[]): MapShape[] =>
  skinned(model, shapes).map((s) => (s.skin ? { ...s, skin: { ...s.skin, pos, yaw } } : s));
/** The yaw that turns a model's front (-Z) towards `d`. */
const facing = (d: Dir): number => (d === "-z" ? 0 : d === "+z" ? Math.PI : d === "+x" ? -Math.PI / 2 : Math.PI / 2);
const unit = (d: Dir): [number, number] => (d === "+x" ? [1, 0] : d === "-x" ? [-1, 0] : d === "+z" ? [0, 1] : [0, -1]);

/**
 * A free-standing machine on a skid at (x, z), its control panel facing `face`
 * (the side survivors stand on). Returns the site and its shapes.
 */
export function machine(id: string, name: string, task: string, x: number, y: number, z: number, face: Dir, body = 0x4a5a46): { site: ObjectiveSite; shapes: MapShape[] } {
  const [dx, dz] = unit(face);
  const along = dx !== 0 ? "z" : "x";
  const w = 1.1, d = 0.8;
  const sx = along === "x" ? w : d, sz = along === "x" ? d : w;
  const shapes: MapShape[] = [
    box(x, y + 0.06, z, sx + 0.3, 0.12, sz + 0.3, C.plankDark), // skid
    box(x, y + 0.6, z, sx, 0.96, sz, body), // housing
    box(x - dx * 0.05, y + 1.16, z - dz * 0.05, sx * 0.6, 0.16, sz * 0.6, C.metal), // engine head
    cylinder(x - dx * 0.25 + (along === "x" ? 0.35 : 0), y + 1.45, z - dz * 0.25 + (along === "z" ? 0.35 : 0), 0.05, 0.5, C.dark, { segments: 6 }), // exhaust
    box(x + dx * (d / 2 + 0.015), y + 0.72, z + dz * (d / 2 + 0.015), along === "x" ? 0.5 : 0.03, 0.34, along === "x" ? 0.03 : 0.5, C.dark, { collide: false }), // panel
  ];
  const site: ObjectiveSite = {
    id,
    name,
    task,
    stand: [x + dx * 1.05, y, z + dz * 1.05],
    point: [x + dx * (d / 2 + 0.03), y + 0.72, z + dz * (d / 2 + 0.03)],
    lamp: [x + dx * (d / 2 - 0.1), y + 1.18, z + dz * (d / 2 - 0.1)],
  };
  return { site, shapes: skinnedAt(`station_${id}`, [x, y, z], facing(face), shapes) };
}

/**
 * A 3 × 3 m cage of bars with a roof, its lock box on the `lockSide` face.
 * Five slots (four corners and the centre).
 */
export function prison(id: string, name: string, cx: number, cz: number, lockSide: Dir): { site: PrisonSite; shapes: MapShape[] } {
  const out: MapShape[] = [];
  const x0 = cx - 1.5, x1 = cx + 1.5, z0 = cz - 1.5, z1 = cz + 1.5, H = 2.4, bar = 0.07;
  const drawn = { collide: false } as const;
  const bars = (ax: "x" | "z", at: number, from: number, to: number) => {
    const n = Math.round((to - from) / 0.4);
    for (let i = 0; i <= n; i++) {
      const u = from + ((to - from) * i) / n;
      out.push(ax === "x" ? box(u, H / 2, at, bar, H, bar, C.hoop, drawn) : box(at, H / 2, u, bar, H, bar, C.hoop, drawn));
    }
  };
  bars("x", z0, x0, x1);
  bars("x", z1, x0, x1);
  bars("z", x0, z0 + 0.4, z1 - 0.4);
  bars("z", x1, z0 + 0.4, z1 - 0.4);
  out.push(block(x0 - 0.05, H, z0 - 0.05, x1 + 0.05, H + 0.1, z1 + 0.05, C.plankDark, drawn)); // roof
  // The whole cage collides as ONE box (bars and roof are only drawn): no catching on single bars.
  out.push(block(x0 - 0.05, 0, z0 - 0.05, x1 + 0.05, H + 0.1, z1 + 0.05, C.plankDark, { visible: false }));
  out.push(block(x0 - 0.05, 0, z0 - 0.05, x1 + 0.05, 0.08, z1 + 0.05, C.plankDark, { collide: false })); // floor boards
  const [dx, dz] = unit(lockSide);
  const lx = cx + dx * 1.55, lz = cz + dz * 1.55;
  out.push(box(lx, 1.1, lz, dx !== 0 ? 0.1 : 0.3, 0.3, dx !== 0 ? 0.3 : 0.1, C.metal)); // lock box (rescue here)
  const site: PrisonSite = {
    id,
    name,
    area: rect(x0 + 0.08, x1 - 0.08, z0 + 0.08, z1 - 0.08),
    lock: { stand: [cx + dx * 2.3, 0, cz + dz * 2.3], point: [cx + dx * 1.62, 1.1, cz + dz * 1.62] },
    slots: [[cx - 0.7, 0, cz - 0.7], [cx + 0.7, 0, cz - 0.7], [cx - 0.7, 0, cz + 0.7], [cx + 0.7, 0, cz + 0.7], [cx, 0, cz]],
    release: [cx + dx * 2.9, 0, cz + dz * 2.9],
    lamp: [cx + dx * 1.62, 1.45, cz + dz * 1.62],
  };
  return { site, shapes: skinnedAt("prison_cage", [cx, 0, cz], facing(lockSide), out) };
}

/**
 * A double gate in the perimeter fence at (x, z). `axis` is the fence line's
 * direction; `outward` the side the gate opens to (out of the farm). The
 * escape zone is the 4 m strip just inside the gate.
 */
export function escapeGate(id: string, name: string, x: number, z: number, axis: "x" | "z", outward: 1 | -1): { site: EscapeSite; shapes: MapShape[] } {
  const half = 2.3, leaf = 2.15;
  const shapes: MapShape[] = [];
  const zoneDepth = 2.4;
  if (axis === "z") {
    shapes.push(box(x, 1.1, z - half, 0.3, 2.2, 0.3, C.plankDark), box(x, 1.1, z + half, 0.3, 2.2, 0.3, C.plankDark));
    shapes.push(box(x, 2.3, z, 0.12, 0.25, 2 * half + 0.3, C.plankDark, { collide: false }));
  } else {
    shapes.push(box(x - half, 1.1, z, 0.3, 2.2, 0.3, C.plankDark), box(x + half, 1.1, z, 0.3, 2.2, 0.3, C.plankDark));
    shapes.push(box(x, 2.3, z, 2 * half + 0.3, 0.25, 0.12, C.plankDark, { collide: false }));
  }
  const inward = -outward;
  // The switch: a panel with a red handle on the inside face of the first post, stood at from inside the farm.
  const lever: EscapeSite["lever"] = axis === "z"
    ? { stand: [x + inward * 0.9, 0, z - half - 0.6], point: [x + inward * 0.2, 1.15, z - half] }
    : { stand: [x - half - 0.6, 0, z + inward * 0.9], point: [x - half, 1.15, z + inward * 0.2] };
  if (axis === "z") {
    shapes.push(box(x + inward * 0.17, 1.15, z - half, 0.04, 0.36, 0.26, C.metal, { collide: false }));
    shapes.push(box(x + inward * 0.21, 1.15, z - half + 0.06, 0.06, 0.2, 0.05, 0xb3261e, { collide: false }));
  } else {
    shapes.push(box(x - half, 1.15, z + inward * 0.17, 0.26, 0.36, 0.04, C.metal, { collide: false }));
    shapes.push(box(x - half + 0.06, 1.15, z + inward * 0.21, 0.05, 0.2, 0.06, 0xb3261e, { collide: false }));
  }
  const zone = axis === "z"
    ? rect(Math.min(x, x + inward * zoneDepth), Math.max(x, x + inward * zoneDepth), z - 2, z + 2)
    : rect(x - 2, x + 2, Math.min(z, z + inward * zoneDepth), Math.max(z, z + inward * zoneDepth));
  const site: EscapeSite = {
    id,
    name,
    zone,
    hinges: axis === "z" ? [[x, 0, z - leaf], [x, 0, z + leaf]] : [[x - leaf, 0, z], [x + leaf, 0, z]],
    axis,
    leafLength: leaf,
    openSide: outward,
    lamp: axis === "z" ? [x, 2.35, z - half] : [x - half, 2.35, z],
    lever,
  };
  // The model has its switch post on one side only: a gate built the other way round keeps its shapes.
  const modelled = (axis === "x") === (outward === -1);
  return { site, shapes: modelled ? skinnedAt("gate_frame", [x, 0, z], axis === "x" ? Math.PI : Math.PI / 2, shapes) : shapes };
}

// --- The farm's sites ---------------------------------------------------------

/** The four Milestone 5 stations keep their bespoke geometry. */
const LEGACY_MACHINES: ObjectiveSite[] = [
  { id: "fuse_box", name: "Fuse box", task: "Restore the farmhouse power", stand: [-8.9, F, 9.2], point: [-8.27, F + 1.3, 9.2], lamp: [-8.27, F + 1.72, 9.2] },
  { id: "generator", name: "Generator", task: "Repair the barn generator", stand: [23.3, 0, -11.2], point: [24.08, 0.55, -11.2], lamp: [24.6, 0.95, -11.2] },
  { id: "auger", name: "Auger controls", task: "Restart the grain auger", stand: [24.4, 0, -33.4], point: [24.4, 1.0, -34.03], lamp: [24.4, 1.42, -34.2] },
  { id: "pump", name: "Pump valve", task: "Drain the flooded cellar", stand: [-27.8, CF, -5.0], point: [-27.25, CF + 1.2, -5.0], lamp: [-27.08, CF + 1.75, -5.0] },
];

function legacyMachineShapes(): MapShape[] {
  const out: MapShape[] = [];
  // Kitchen fuse box on the east wall.
  out.push(...skinnedAt("station_fuse_box", [-8.2, F, 9.2], facing("-x"), [box(-8.2, F + 1.3, 9.2, 0.14, 0.6, 0.45, C.metal), box(-8.29, F + 1.18, 9.2, 0.04, 0.18, 0.06, C.dark, { collide: false })]));
  // Barn generator: engine block, exhaust, fuel tank.
  out.push(...skinnedAt("station_generator", [24.6, 0, -11.2], facing("-x"), [box(24.6, 0.4, -11.2, 1.0, 0.8, 0.7, 0x3d5a3a), cylinder(24.85, 1.05, -11.0, 0.05, 0.5, C.dark, { segments: 6 }), box(24.6, 0.86, -11.35, 0.6, 0.12, 0.3, C.rust)]));
  // Silo yard auger control panel on a post.
  out.push(...skinnedAt("station_auger", [24.4, 0, -34.2], facing("+z"), [box(24.4, 0.65, -34.2, 0.5, 1.3, 0.3, C.metal), box(24.4, 1.0, -34.06, 0.36, 0.3, 0.02, C.dark, { collide: false })]));
  // Cellar pump: pipe up the wall and a valve wheel.
  out.push(...skinnedAt("station_cellar_pump", [-27, CF, -5], facing("-x"), [block(-27.12, CF, -5.48, -27.0, CF + 2.3, -5.36, C.rust), cylinder(-27.17, CF + 1.2, -5.0, 0.22, 0.06, C.rust, { segments: 10, rot: [0, 0, Math.PI / 2] })]));
  return out;
}

const P = FARM_SITE_POSITIONS;
const newMachines = P.machines.map((m) => machine(m.id, m.name, m.task, m.x, 0, m.z, m.face, m.color));
const prisons = P.prisons.map((p) => prison(p.id, p.name, p.x, p.z, p.lock));
const escapes = P.escapes.map((e) => escapeGate(e.id, e.name, e.x, e.z, e.axis, e.outward));

export const ROUND_SITES: RoundSites = {
  objectives: [...LEGACY_MACHINES, ...newMachines.map((m) => m.site)],
  prisons: prisons.map((p) => p.site),
  escapes: escapes.map((e) => e.site),
};

/** Static geometry of the sites (solid, part of the merged map mesh). */
export function buildRoundSites(): MapShape[] {
  return [
    ...legacyMachineShapes(),
    ...newMachines.flatMap((m) => m.shapes),
    ...prisons.flatMap((p) => p.shapes),
    ...escapes.flatMap((e) => e.shapes),
  ];
}

/** Fence gaps for the escape doors: [axis, fixed coordinate, from, to]. */
export function escapeFenceGaps(): Array<{ axis: "x" | "z"; at: number; from: number; to: number }> {
  return P.escapes.map((e) => (e.axis === "z" ? { axis: "z" as const, at: e.x, from: e.z - 2.45, to: e.z + 2.45 } : { axis: "x" as const, at: e.z, from: e.x - 2.45, to: e.x + 2.45 }));
}

export type { Vec3 };
