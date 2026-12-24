import type RAPIER from "@dimforge/rapier3d-compat";
import {
  HUMAN_FORM,
  createFormCollider,
  createMoveState,
  createPhysicsWorld,
  moveParams,
  removePlayerCollider,
  setColliderForm,
  stepMovement,
  addPush,
  applyBlock,
  applyPush,
  blockPush,
  blockedByAnimals,
  capPush,
  pushBodyAt,
  FARM_MAP,
  PLAYER_CENTER_HEIGHT,
  PLAYER_SHAPE,
  PropColliders,
  DoorColliders,
  type FormSpec,
  type MapDefinition,
  type MoveInput,
  type MoveState,
  type PhysicsWorld,
  type PushBody,
  type Vec3,
} from "@niddynight/shared";

export interface Body {
  collider: RAPIER.Collider;
  state: MoveState;
  /** Human or the controlled prop: decides collider shape, movement tuning and camera height. */
  form: FormSpec;
  /** Server tick of the last form change (transform cooldown). */
  lastFormChange: number;
}

/**
 * Owns the room's Rapier world (static map + every prop's resting collider)
 * and each player's collider + movement state. Knows nothing about
 * networking: the room feeds it inputs and copies results into the schema.
 */
export class PlayerBodies {
  readonly phys: PhysicsWorld;
  readonly props: PropColliders;
  readonly doors: DoorColliders;
  private readonly bodies = new Map<string, Body>();

  constructor(readonly map: MapDefinition = FARM_MAP) {
    this.phys = createPhysicsWorld(map);
    this.props = new PropColliders(this.phys, map.props);
    this.doors = new DoorColliders(this.phys, map.interactives.doors);
  }

  /** A body with a given form at a collider-centre position (decoys: a prop copy nobody controls). */
  spawnForm(id: string, form: FormSpec, center: { x: number; y: number; z: number }, heading: number): Body {
    const state = createMoveState(Math.fround(center.x), Math.fround(center.y), Math.fround(center.z));
    state.heading = Math.fround(heading);
    const collider = createFormCollider(this.phys, form, state.x, state.y, state.z);
    const body: Body = { collider, state, form, lastFormChange: -Infinity };
    this.bodies.set(id, body);
    return body;
  }

  /** A human body at a feet position, or at the lobby spawn point with that index (SpawnSystem picks a free one for the room). */
  spawn(id: string, at: Vec3 | number): MoveState {
    const points = this.map.spawnPoints;
    const p = typeof at === "number" ? points[at % points.length] ?? [0, 0, 0] : at;
    const state = createMoveState(Math.fround(p[0]), Math.fround(p[1] + PLAYER_CENTER_HEIGHT), Math.fround(p[2]));
    const collider = createFormCollider(this.phys, HUMAN_FORM, state.x, state.y, state.z);
    this.bodies.set(id, { collider, state, form: HUMAN_FORM, lastFormChange: -Infinity });
    return state;
  }

  despawn(id: string): void {
    const body = this.bodies.get(id);
    if (!body) return;
    removePlayerCollider(this.phys, body.collider);
    this.bodies.delete(id);
  }

  get(id: string): Body | undefined {
    return this.bodies.get(id);
  }

  entries(): IterableIterator<[string, Body]> {
    return this.bodies.entries();
  }

  /** Switches the body's form (collider shape + movement) and moves it to `state`. */
  setForm(id: string, form: FormSpec, state: MoveState, tick: number): void {
    const body = this.bodies.get(id);
    if (!body) return;
    body.form = form;
    body.lastFormChange = tick;
    setColliderForm(body.collider, form);
    const { skillCd, jumpHeld, airJumped } = body.state;
    Object.assign(body.state, state);
    // The skill cooldown survives a form change (transforming must not reset it); a skill in progress ends.
    body.state.skillCd = skillCd;
    body.state.skillTicks = 0;
    // Nor does it give back a used air jump, or turn a held Jump into a fresh press.
    body.state.jumpHeld = jumpHeld;
    body.state.airJumped = airJumped;
    // A new form starts in its own pose (a human is never lying; a new copy stands upright).
    if (body.state.pose !== 0 && !(form.params.pose && state.pose)) body.state.pose = body.state.poseTicks = 0;
    body.collider.setTranslation({ x: state.x, y: state.y, z: state.z });
  }

  /** `downed`: the player is down (crawls); `carrying`: a hunter with someone on their shoulder (slower, no jump). See moveParams. */
  step(id: string, input: MoveInput, dt: number, downed = false, carrying = false): MoveState | undefined {
    const body = this.bodies.get(id);
    if (!body) return undefined;
    // A copy appears beside its original (PropSystem), and the original is as solid to it as to anyone.
    stepMovement(this.phys, body.collider, body.state, input, dt, moveParams(body.form, downed, carrying));
    return body.state;
  }

  /**
   * Soft separation (BALANCE.bodyPush) of the given bodies, after they have all
   * moved this tick: every overlapping pair is pushed apart. Returns the ids that
   * moved. The order of `ids` only breaks exact ties, so it is deterministic.
   */
  separate(ids: readonly string[]): string[] {
    const list: Body[] = [];
    const keep: string[] = [];
    for (const id of ids) {
      const b = this.bodies.get(id);
      if (b) { list.push(b); keep.push(id); }
    }
    if (list.length < 2) return [];
    while (this.scratch.length < list.length) this.scratch.push({ x: 0, z: 0, bottom: 0, top: 0, radius: 0 });
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!.state;
      pushBodyAt(list[i]!.form, s.x, s.y, s.z, this.scratch[i]!, s);
    }
    const moved: string[] = [];
    const acc = { x: 0, z: 0 };
    for (let i = 0; i < list.length; i++) {
      acc.x = acc.z = 0;
      for (let j = 0; j < list.length; j++) if (j !== i) addPush(this.scratch[i]!, this.scratch[j]!, acc, i < j ? 1 : -1);
      if (acc.x === 0 && acc.z === 0) continue;
      capPush(acc);
      const b = list[i]!;
      applyPush(this.phys, b.collider, b.state, acc.x, acc.z, b.form.params);
      moved.push(keep[i]!);
    }
    return moved;
  }
  private readonly scratch: PushBody[] = [];

  /** After `separate`: the animals are solid (blockedByAnimals says to whom). Returns the ids that were put back outside one. */
  blockByAnimals(ids: readonly string[], animals: readonly PushBody[]): string[] {
    const moved: string[] = [];
    for (const id of ids) {
      const b = this.bodies.get(id);
      if (!b || !blockedByAnimals(b.form, b.state)) continue;
      const s = b.state;
      if (!blockPush(pushBodyAt(b.form, s.x, s.y, s.z, this.blockBody, s), animals, animals.length, this.blockAcc)) continue;
      applyBlock(this.phys, b.collider, s, this.blockAcc.x, this.blockAcc.z, b.form.params);
      moved.push(id);
    }
    return moved;
  }
  private readonly blockBody: PushBody = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };
  private readonly blockAcc = { x: 0, z: 0 };

  /** Puts a body at one of the map's spawn points for a role (feet position given). */
  placeAt(id: string, feet: readonly [number, number, number], heading: number): void {
    const body = this.bodies.get(id);
    if (!body) return;
    const s = body.state;
    s.x = Math.fround(feet[0]);
    s.y = Math.fround(feet[1] - body.form.centerToBase + PLAYER_SHAPE.skin);
    s.z = Math.fround(feet[2]);
    s.vx = s.vy = s.vz = 0;
    s.tiltX = s.tiltZ = s.tiltVX = s.tiltVZ = 0;
    s.pose = s.poseTicks = 0;
    s.heading = Math.fround(heading);
    s.grounded = false;
    body.collider.setTranslation({ x: s.x, y: s.y, z: s.z });
  }

  dispose(): void {
    this.bodies.clear();
    this.phys.dispose();
  }
}
