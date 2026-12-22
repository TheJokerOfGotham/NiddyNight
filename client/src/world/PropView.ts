import * as THREE from "three";
import { BALANCE, MAX_PLAYERS, PROP_FLAG, PROP_TYPES, ROLLING, poseReach, propType, type MapDefinition, type PropPose, type PropType } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { buildShapesGeometry } from "./staticGeometry.js";

/** One drawn prop (an original or a copy): its body instance plus one instance per animated part. */
export interface PropEntry {
  /** Original id ("p<id>") or copy key. */
  key: string;
  type: PropType;
  instance: number;
  parts: number[];
  /** Pose matrix (position, yaw, tilt) before any idle rocking. */
  readonly rest: THREE.Matrix4;
  /** Final body matrix (rest × idle rock): the parts hang off this. */
  readonly base: THREE.Matrix4;
  flags: number;
  /** Door opening 0..1 per part (eased towards the synced door flag). */
  readonly open: Float32Array;
  /** Current angle per part (debug/tests). */
  readonly angle: Float32Array;
  /** Rattle excitation 0..1 (movement, landings, hits); decays. */
  rattle: number;
  /** Height a rolling copy is drawn at: its body's, without the hair's breadth the controller hops now and then. */
  rollY: number;
  /** Signed distance rolled along the prop's front (wheel parts). */
  wheel: number;
  /** Stable per-prop phase so identical props never animate in lockstep. */
  phase: number;
  tilt: number;
  tiltX: number;
  tiltZ: number;
  yaw: number;
  lastX: number;
  lastY: number;
  lastZ: number;
  visible: boolean;
  /** Has ambient or part animation (idle rock, swinging/moving parts). */
  animated: boolean;
  /** Pose changed since its matrices were last written (animated entries). */
  dirty: boolean;
  /** Sound/effect bookkeeping (PropFx): last sampled position, vertical speed, distances, phase sign. */
  fx: { x: number; y: number; z: number; vy: number; tilt: number; tiltRate: number; lying: boolean; moved: number; water: number; rollAt: number; sign: number; init: boolean };
}
type Entry = PropEntry;

/** Ambient / part animation only this close to the camera (m); farther props hold still. */
const ANIM_RANGE = 35;

/** Hash of a string/number key to a phase in [0, 2π). */
function phaseOf(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

/** Beyond this lean a falling body is drawn as it rolls (no upright prop leans so far, not even in the air). */
const ROLL_LOOK_FROM = 0.9;
/** Rollable props that don't stand on their round end: the keg lies along its own Z on a cradle, `axis` above its base. */
const LYING_KEGS: Record<string, { axis: number }> = { keg: { axis: 0.4 } };

/**
 * How a rollable prop looks while it lies and rolls. Physics rolls every one as a smooth cylinder round
 * its upright axis; what sticks out of that (a tap, a nozzle, churn handles, a cradle) would dig
 * into the ground on every turn, so it is pressed flat against the body while it rolls.
 */
interface RollLook {
  geometry: THREE.BufferGeometry;
  /** As thick as it looks: its reach towards the ground, typically, so that it rolls on the ground and not above it. */
  radius: number;
  /** Turns a keg off its cradle, so that it rolls round its staves. */
  axis: number | null;
  /** The model's points, to rest the falling body on whatever is lowest. */
  points: Float32Array;
}

/** How far a keg has come off its cradle at this lean: not at all while it only wobbles. */
function tumble(tilt: number): number {
  const k = Math.min(1, Math.max(0, (tilt - 0.6) / (ROLLING.lieRampFrom - 0.6)));
  return k * k * (3 - 2 * k);
}

/** Model space to the rolling cylinder's (round Y, base at 0) for a keg `k` of the way over. */
function offCradle(out: THREE.Matrix4, axis: number, height: number, k: number): THREE.Matrix4 {
  const a = (Math.PI / 2) * k, c = Math.cos(a), s = Math.sin(a);
  // T(0, axis + (height / 2 - axis) k, 0) · Rx(a) · T(0, -axis, 0)
  return out.set(1, 0, 0, 0, 0, c, -s, axis * (1 - c) + (height / 2 - axis) * k, 0, s, c, -axis * s, 0, 0, 0, 1);
}

/** The same triangles in the same order, each distinct corner stored (and transformed by the GPU) once. */
function indexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index) return g;
  const names = Object.keys(g.attributes), attrs = names.map((n) => g.attributes[n] as THREE.BufferAttribute);
  const seen = new Map<string, number>(), corners: number[] = [], index: number[] = [];
  for (let v = 0; v < attrs[0]!.count; v++) {
    let key = "";
    for (const a of attrs) for (let k = 0; k < a.itemSize; k++) key += `${a.getComponent(v, k)},`;
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = corners.length));
      corners.push(v);
    }
    index.push(at);
  }
  const out = new THREE.BufferGeometry();
  attrs.forEach((a, i) => {
    const data = new Float32Array(corners.length * a.itemSize);
    corners.forEach((v, j) => { for (let k = 0; k < a.itemSize; k++) data[j * a.itemSize + k] = a.getComponent(v, k); });
    out.setAttribute(names[i]!, new THREE.BufferAttribute(data, a.itemSize));
  });
  return out.setIndex(index);
}

function rollLook(t: PropType, model: THREE.BufferGeometry): RollLook {
  const axis = LYING_KEGS[t.id]?.axis ?? null, geometry = model.clone(), p = geometry.attributes.position as THREE.BufferAttribute;
  const points = Float32Array.from(p.array);
  const turn = axis === null ? null : offCradle(new THREE.Matrix4(), axis, t.collision.height, 1);
  if (turn) geometry.applyMatrix4(turn);
  const reach = Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    let r = 0;
    for (let v = 0; v < p.count; v++) r = Math.max(r, p.getX(v) * c + p.getZ(v) * s);
    return r;
  }).sort((a, b) => a - b);
  // A cradle or a nozzle reaches out over part of the turn only: the lower quartile is the round body.
  const radius = Math.min(reach[18]!, t.movement.pose!.radius), most = radius + 0.004;
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), z = p.getZ(v), r = Math.hypot(x, z);
    if (r > most) p.setXYZ(v, (x * most) / r, p.getY(v), (z * most) / r);
  }
  if (turn) geometry.applyMatrix4(turn.invert());
  return { geometry, radius, axis, points };
}

/**
 * Every prop drawn by ONE BatchedMesh (one draw call): the map's original
 * props, plus one temporary copy per transformed player.
 *
 * Each prop type's geometry is uploaded once (and once per animated part).
 * Originals are batch instances that never move. A transformed player is shown
 * as an extra instance of the same geometry and material (so it looks exactly
 * like the original), added when they transform and deleted when they switch
 * props or return to normal.
 *
 * Ambient animation (idle rocking, pendulums, swaying arms) is a pure function
 * of time and a hashed per-prop phase, applied identically to originals and
 * copies: it never needs the network and can never tell a player from a prop.
 * Interactive part motion (doors) follows the synced prop flags; wheels and
 * rattling lids follow the prop's own visible motion.
 */
export class PropView {
  readonly mesh: THREE.BatchedMesh;
  private readonly originals: Entry[] = [];
  private readonly poses: PropPose[] = [];
  private readonly geometryOf = new Map<string, number>();
  private readonly partGeometry = new Map<string, number[]>();
  /** Rollable types: how they look lying down, and that geometry's id. */
  private readonly rolling = new Map<string, RollLook & { id: number }>();
  /** Copies keyed by player session id / entity key. */
  private readonly copies = new Map<string, Entry>();
  /** Original benches (seatAt). */
  private readonly seats: Entry[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qTilt = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private static readonly ONE = new THREE.Vector3(1, 1, 1);
  private static readonly UP = new THREE.Vector3(0, 1, 0);
  private static readonly X = new THREE.Vector3(1, 0, 0);
  private static readonly AXES = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

  constructor(private readonly map: MapDefinition, material: THREE.Material) {
    let vertices = 0, indices = 0;
    // Every geometry of the batch, models and shapes in code alike: a batch is indexed or it isn't.
    const batched = (source: THREE.BufferGeometry) => {
      const g = indexed(source);
      vertices += g.attributes.position!.count;
      indices += g.index!.count;
      return g;
    };
    const geometries: THREE.BufferGeometry[] = [];
    const partGeometries: THREE.BufferGeometry[][] = [];
    const looks = new Map<string, RollLook>();
    let maxParts = 0;
    for (const t of PROP_TYPES) {
      // One geometry per type for originals, copies and decoys alike, whichever source it comes from.
      const g = batched(modelGeometry(t.id) ?? buildShapesGeometry(t.shapes));
      geometries.push(g);
      if (t.movement.pose?.rollable) {
        const look = rollLook(t, g);
        looks.set(t.id, look);
        vertices += look.points.length / 3;
        indices += g.index!.count;
      }
      const parts = t.parts.map((part) => batched(modelGeometry(`${t.id}.${part.id}`) ?? buildShapesGeometry(part.shapes)));
      partGeometries.push(parts);
      maxParts = Math.max(maxParts, t.parts.length);
    }
    let originalParts = 0;
    for (const inst of map.props) originalParts += propType(inst.type).parts.length;

    // Originals (+ their parts) + one copy per player and decoy (+ parts).
    const movers = MAX_PLAYERS + BALANCE.abilities.decoy.maxActiveTotal;
    this.mesh = new THREE.BatchedMesh(map.props.length + originalParts + movers * (1 + maxParts), Math.max(3, vertices), Math.max(3, indices), material);
    this.mesh.name = "props";
    PROP_TYPES.forEach((t, i) => {
      this.geometryOf.set(t.id, this.mesh.addGeometry(geometries[i]!));
      this.partGeometry.set(t.id, partGeometries[i]!.map((g) => this.mesh.addGeometry(g)));
    });
    for (const [id, look] of looks) this.rolling.set(id, { ...look, id: this.mesh.addGeometry(look.geometry) });
    for (const inst of map.props) {
      const e = this.createEntry(propType(inst.type), `p${inst.id}`, inst.pos[0], inst.pos[1], inst.pos[2]);
      this.originals[inst.id] = e;
      if (e.type.behaviour.seat > 0) this.seats.push(e);
    }

    // Copies move, so the static moon shadow map must not contain props (it would
    // leave a shadow behind). Originals and copies are lit the same.
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    // Copies move anywhere; the batch's own bounds would go stale. Per-instance culling stays on.
    this.mesh.frustumCulled = false;
    this.reset();
  }

  private createEntry(type: PropType, key: string, x: number, y: number, z: number): Entry {
    const parts = this.partGeometry.get(type.id)!.map((g) => this.mesh.addInstance(g));
    return {
      key,
      type,
      instance: this.mesh.addInstance(this.geometryOf.get(type.id)!),
      parts,
      rest: new THREE.Matrix4(),
      base: new THREE.Matrix4(),
      flags: 0,
      open: new Float32Array(parts.length),
      angle: new Float32Array(parts.length),
      rattle: 0,
      rollY: y,
      wheel: 0,
      phase: phaseOf(key),
      tilt: 0,
      tiltX: 0,
      tiltZ: 0,
      yaw: 0,
      lastX: x,
      lastY: y,
      lastZ: z,
      visible: true,
      animated: type.behaviour.idleRock !== null || type.parts.length > 0,
      dirty: true,
      fx: { x, y, z, vy: 0, tilt: 0, tiltRate: 0, lying: false, moved: 0, water: 0, rollAt: 0, sign: 0, init: false },
    };
  }

  private deleteEntry(e: Entry): void {
    this.mesh.deleteInstance(e.instance);
    for (const i of e.parts) this.mesh.deleteInstance(i);
  }

  /** Originals at their map-definition poses, no copies (lobby backdrop). */
  reset(): void {
    for (const inst of this.map.props) {
      const e = this.originals[inst.id]!;
      e.flags = 0;
      e.open.fill(0);
      e.rattle = 0;
      this.poses[inst.id] = undefined as unknown as PropPose;
      this.setPose(inst.id, inst.pos[0], inst.pos[1], inst.pos[2], inst.yaw, 0);
    }
    for (const key of [...this.copies.keys()]) this.removeCopy(key);
  }

  /** An original prop's pose (base centre + yaw) and state flags. Cheap no-op if unchanged. */
  setPose(id: number, x: number, y: number, z: number, yaw: number, flags = 0): void {
    const e = this.originals[id]!;
    e.flags = flags;
    const last = this.poses[id];
    if (last && last.x === x && last.y === y && last.z === z && last.yaw === yaw) return;
    this.poses[id] = { x, y, z, yaw };
    this.q.setFromAxisAngle(PropView.UP, yaw);
    e.rest.compose(this.p.set(x, y, z), this.q, PropView.ONE);
    this.track(e, x, y, z, yaw);
    this.place(e);
  }

  pose(id: number): PropPose | undefined {
    return this.poses[id];
  }

  /**
   * Shows `key`'s copy of a prop type at a base pose (centre of the base, yaw),
   * tipped by (tiltX, tiltZ): rotations about the world X and Z axes. The tip
   * pivots at the base centre and the copy is lifted by its reach to that side·sin(tilt), so it
   * rocks on its lower base edge instead of sinking into the floor.
   */
  setCopy(key: string, type: string, x: number, y: number, z: number, yaw: number, tiltX: number, tiltZ: number, flags = 0): void {
    let c = this.copies.get(key);
    if (c && c.type.id !== type) {
      this.removeCopy(key);
      c = undefined;
    }
    if (!c) {
      c = this.createEntry(propType(type), key, x, y, z);
      this.copies.set(key, c);
    }
    c.flags = flags;
    const tilt = Math.hypot(tiltX, tiltZ);
    // A landing or a hard tip shakes loose parts.
    if (Math.abs(tilt - c.tilt) > 0.02 || y < c.lastY - 0.05) c.rattle = Math.min(1, c.rattle + Math.abs(tilt - c.tilt) * 2 + Math.max(0, c.lastY - y) * 2);
    c.tilt = tilt;
    c.tiltX = tiltX;
    c.tiltZ = tiltZ;
    c.yaw = yaw;
    this.q.setFromAxisAngle(PropView.UP, yaw);
    if (tilt > 1e-6) {
      this.qTilt.setFromAxisAngle(this.axis.set(tiltX / tilt, 0, tiltZ / tilt), tilt);
      this.q.premultiply(this.qTilt);
    }
    const { height } = c.type.collision;
    const look = this.rolling.get(type);
    c.rollY = look && tilt > ROLL_LOOK_FROM ? Math.min(y + 0.015, Math.max(y - 0.015, c.rollY + (y - c.rollY) * 0.1)) : y;
    if (look) this.showRolling(c, look, tilt);
    // It rests on the edge it tips over, as its collider does (pose.ts); one that rolls, on what is lowest of it.
    const lift = tilt <= 1e-6 ? 0 : look ? this.rollLift(look, height, tilt) : poseReach(c.type.movement.pose!, yaw, -tiltZ / tilt, tiltX / tilt) * Math.sin(tilt);
    // Lying on its side (see ROLLING.lieRampFrom): the body's anchor is the middle of
    // the fallen prop, so its base sits half a length back along the lean.
    const back = tilt > ROLLING.lieRampFrom ? (height / 2) * Math.min(1, (tilt - ROLLING.lieRampFrom) / (ROLLING.lieTilt - ROLLING.lieRampFrom)) / tilt : 0;
    c.rest.compose(this.p.set(x + tiltZ * back, c.rollY + lift, z - tiltX * back), this.q, PropView.ONE);
    if (look && look.axis !== null && tilt > 0) c.rest.multiply(offCradle(this.m, look.axis, height, tumble(tilt)));
    this.track(c, x, y, z, yaw);
    if (!c.animated) this.place(c);
    else c.dirty = true;
  }

  /** Lying (or nearly), a rollable body is drawn without what sticks out of the cylinder it rolls as. */
  private showRolling(c: Entry, look: RollLook & { id: number }, tilt: number): void {
    const id = tilt > ROLL_LOOK_FROM ? look.id : this.geometryOf.get(c.type.id)!;
    if (this.mesh.getGeometryIdAt(c.instance) !== id) this.mesh.setGeometryIdAt(c.instance, id);
  }

  /** How high to hold a leaning rollable body (rotation in `q`) for its lowest point to touch the ground. */
  private rollLift(look: RollLook, height: number, tilt: number): number {
    const lying = Math.min(1, Math.max(0, (tilt - ROLL_LOOK_FROM) / (ROLLING.lieRampFrom - ROLL_LOOK_FROM)));
    const rolling = look.radius * Math.sin(tilt);
    if (lying === 1) return rolling;
    this.m.makeRotationFromQuaternion(this.q);
    if (look.axis !== null) this.m.multiply(offCradle(this.m2, look.axis, height, tumble(tilt)));
    const e = this.m.elements, p = look.points;
    let low = Infinity;
    for (let i = 0; i < p.length; i += 3) low = Math.min(low, e[1]! * p[i]! + e[5]! * p[i + 1]! + e[9]! * p[i + 2]! + e[13]!);
    return -low + (rolling + low) * lying;
  }

  /** Wheel roll and lid rattle from the prop's own visible motion. */
  private track(e: Entry, x: number, y: number, z: number, yaw: number): void {
    const dx = x - e.lastX;
    const dz = z - e.lastZ;
    const d = Math.hypot(dx, dz);
    if (d > 0 && d < 2) {
      // Front faces local -Z: world (-sin yaw, -cos yaw).
      e.wheel += dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
      e.rattle = Math.min(1, e.rattle + d * 0.6);
    }
    e.lastX = x;
    e.lastY = y;
    e.lastZ = z;
  }

  /** Writes an entry's body and part matrices from its rest pose (no animation). */
  private place(e: Entry): void {
    e.base.copy(e.rest);
    this.mesh.setMatrixAt(e.instance, e.base);
    for (let i = 0; i < e.parts.length; i++) this.placePart(e, i, e.angle[i]!);
  }

  private placePart(e: Entry, i: number, angle: number): void {
    const part = e.type.parts[i]!;
    const [px, py, pz] = part.pivot;
    e.angle[i] = angle;
    // base · T(pivot) · R(axis, angle) · T(-pivot)
    this.m.makeTranslation(px, py, pz);
    this.m2.makeRotationAxis(PropView.AXES[part.axis], angle);
    this.m.multiply(this.m2);
    this.m2.makeTranslation(-px, -py, -pz);
    this.m.multiply(this.m2);
    this.m.premultiply(e.base);
    this.mesh.setMatrixAt(e.parts[i]!, this.m);
  }

  /** Shakes a prop's loose parts (a hit or an impact near it). */
  jolt(e: PropEntry, amount: number): void {
    e.rattle = Math.min(1, e.rattle + amount);
  }

  /**
   * Per-frame ambient and part animation of visible props within ANIM_RANGE of
   * the camera (`cx`, `cz`); farther ones hold their pose (they are small specks
   * in the fog by then). Matrices are only rewritten when something moved.
   * `time` in seconds, `dt` the frame time. No allocations.
   */
  animate(time: number, dt: number, cx: number, cz: number): void {
    for (const e of this.originals) if (e) this.animateEntry(e, time, dt, cx, cz);
    for (const e of this.copies.values()) this.animateEntry(e, time, dt, cx, cz);
  }

  private animateEntry(e: Entry, time: number, dt: number, cx: number, cz: number): void {
    if (!e.animated) return;
    const decay = Math.exp(-dt * 3);
    const dx = e.lastX - cx, dz = e.lastZ - cz;
    if (!e.visible || dx * dx + dz * dz > ANIM_RANGE * ANIM_RANGE) {
      // Out of sight or far away: slow state settles, the pose follows the prop if it moved.
      e.rattle *= decay;
      for (let i = 0; i < e.open.length; i++) e.open[i] = (e.flags & PROP_FLAG.doorsOpen) !== 0 ? 1 : 0;
      if (e.dirty) {
        e.dirty = false;
        this.place(e);
      }
      return;
    }
    const rock = e.type.behaviour.idleRock;
    let moved = e.dirty;
    e.dirty = false;
    if (rock && e.tilt < 0.3) {
      // Rockers: a slow see-saw about the local X axis, fading as the prop tips.
      this.m.makeRotationAxis(PropView.X, rock.amp * Math.sin(time * rock.rate + e.phase) * (1 - e.tilt / 0.3));
      e.base.multiplyMatrices(e.rest, this.m);
      moved = true;
    } else if (moved) e.base.copy(e.rest);
    if (moved) this.mesh.setMatrixAt(e.instance, e.base);
    const parts = e.type.parts;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      let angle = 0;
      switch (part.motion) {
        case "sway":
          angle = part.amp * (Math.sin(time * part.rate + e.phase) + 0.35 * Math.sin(time * part.rate * 2.3 + e.phase * 1.7));
          break;
        case "pendulum":
          angle = part.amp * Math.sin(time * part.rate + e.phase);
          break;
        case "door": {
          const target = (e.flags & PROP_FLAG.doorsOpen) !== 0 ? 1 : 0;
          const step = dt * 3;
          const o = e.open[i]!;
          e.open[i] = o < target ? Math.min(target, o + step) : Math.max(target, o - step);
          const t = e.open[i]!;
          angle = part.amp * t * t * (3 - 2 * t);
          break;
        }
        case "rattle":
          angle = e.rattle > 0.002 ? part.amp * e.rattle * Math.max(0, Math.sin(time * 41 + e.phase)) : 0;
          break;
        case "wheel":
          angle = -e.wheel * part.rate;
          break;
      }
      if (moved || Math.abs(angle - e.angle[i]!) > 1e-5) this.placePart(e, i, angle);
    }
    e.rattle *= decay;
  }

  removeCopy(key: string): void {
    const c = this.copies.get(key);
    if (!c) return;
    this.deleteEntry(c);
    this.copies.delete(key);
  }

  /** Removes every copy whose key is not in `keep`. */
  pruneCopies(keep: Set<string>): void {
    for (const key of this.copies.keys()) if (!keep.has(key)) this.removeCopy(key);
  }

  /** Test/debug: the copies currently shown. */
  copyList(): Array<{ key: string; type: string; geometry: number; x: number; y: number; z: number; yaw: number; tiltX: number; tiltZ: number; flags: number }> {
    return [...this.copies].map(([key, c]) => ({ key, type: c.type.id, geometry: this.mesh.getGeometryIdAt(c.instance), x: c.lastX, y: c.lastY, z: c.lastZ, yaw: c.yaw, tiltX: c.tiltX, tiltZ: c.tiltZ, flags: c.flags }));
  }

  /** Test/debug: animated part angles and door opening, per original id or copy key. */
  partState(): Array<{ key: string; type: string; flags: number; visible: boolean; parts: Array<{ id: string; motion: string; angle: number; open: number }> }> {
    const out: Array<{ key: string; type: string; flags: number; visible: boolean; parts: Array<{ id: string; motion: string; angle: number; open: number }> }> = [];
    const add = (key: string, e: Entry): void => {
      if (e.parts.length === 0 && !e.type.behaviour.idleRock) return;
      out.push({ key, type: e.type.id, flags: e.flags, visible: e.visible, parts: e.type.parts.map((p, i) => ({ id: p.id, motion: p.motion, angle: e.angle[i]!, open: e.open[i]! })) });
    };
    this.originals.forEach((e, id) => e && add(String(id), e));
    for (const [key, e] of this.copies) add(key, e);
    return out;
  }

  /** Originals, by prop id (PropFx: ambient sounds). */
  get originalEntries(): readonly PropEntry[] {
    return this.originals;
  }

  /** Current copies, by key (PropFx: movement sounds and effects). */
  get copyEntries(): ReadonlyMap<string, PropEntry> {
    return this.copies;
  }

  /** The prop (original or copy) nearest a point within `reach` of its collision cylinder, or null. */
  nearestAt(x: number, y: number, z: number, reach: number): PropEntry | null {
    let best: PropEntry | null = null;
    let bestD = reach;
    const test = (e: PropEntry): void => {
      const { radius, height } = e.type.collision;
      if (y < e.lastY - reach || y > e.lastY + Math.max(height, radius * 2) + reach) return;
      const d = Math.hypot(x - e.lastX, z - e.lastZ) - radius;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    };
    for (const e of this.originals) if (e) test(e);
    for (const e of this.copies.values()) test(e);
    return best;
  }

  /**
   * Whether feet at (x, feetY, z) are standing still on the seat of an upright
   * bench (original or copy): the character sits down (client-side pose only).
   */
  seatAt(x: number, feetY: number, z: number): boolean {
    for (const e of this.seats) if (this.onSeat(e, x, feetY, z)) return true;
    for (const e of this.copies.values()) if (e.type.behaviour.seat > 0 && this.onSeat(e, x, feetY, z)) return true;
    return false;
  }

  private onSeat(e: PropEntry, x: number, feetY: number, z: number): boolean {
    if (e.tilt > 0.15) return false;
    const top = e.lastY + e.type.behaviour.seat;
    if (Math.abs(feetY - top) > 0.15) return false;
    return Math.hypot(x - e.lastX, z - e.lastZ) < e.type.collision.radius * 0.85;
  }

  /** Geometry used by an original prop (tests: a copy must use the same one). */
  geometryOfOriginal(id: number): number {
    return this.mesh.getGeometryIdAt(this.originals[id]!.instance);
  }

  /**
   * Milestone 8 distance culling. Every prop, original or copy, is shown iff
   * its horizontal distance from the camera is within its size class's limit.
   * Same rule for all instances: culling can never tell a copy from an original.
   * A prop's parts are shown with it. Returns how many props are drawn.
   */
  updateCulling(cx: number, cz: number, limit: { small: number; medium: number; large: number } | null): number {
    let shown = 0;
    const apply = (e: Entry, x: number, z: number): void => {
      let visible = true;
      if (limit) {
        const d = limit[e.type.size];
        const dx = x - cx;
        const dz = z - cz;
        visible = dx * dx + dz * dz <= d * d;
      }
      e.visible = visible;
      if (this.mesh.getVisibleAt(e.instance) !== visible) {
        this.mesh.setVisibleAt(e.instance, visible);
        for (const i of e.parts) this.mesh.setVisibleAt(i, visible);
      }
      if (visible) shown++;
    };
    for (const inst of this.map.props) {
      const pose = this.poses[inst.id]!;
      apply(this.originals[inst.id]!, pose.x, pose.z);
    }
    for (const c of this.copies.values()) apply(c, c.lastX, c.lastZ);
    this.shown = shown;
    return shown;
  }

  /** Props drawn after the last culling pass. */
  shown = 0;

  /** Props in the batch (originals + copies; their animated part instances not counted). */
  get instanceCount(): number {
    let parts = 0;
    for (const e of this.originals) if (e) parts += e.parts.length;
    for (const e of this.copies.values()) parts += e.parts.length;
    return this.mesh.instanceCount - parts;
  }
}
