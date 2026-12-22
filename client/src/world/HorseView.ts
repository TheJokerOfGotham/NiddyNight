import * as THREE from "three";
import { BALANCE, HORSES, HorseMode, type NetHorse } from "@niddynight/shared";
import { bakeSkinned } from "../player/bakeSkinned.js";
import { eyes, limb, neckBind, part } from "../player/figure.js";
import { burst, Leg, Legs, under, type FreeLeg, type LegShape, type Stride } from "./gait.js";
import { AnimalTrack, type AnimalSnapshot } from "./AnimalTrack.js";

export type HorseSound = "neigh" | "snort" | "hoof" | "graze" | "plop" | "buck";

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const HOOF = lambert(0x2a2422);
const SOCK = lambert(0xe6e1d8);
const EYE = 0x0c0a0a;
/** Coat, its shaded parts, mane and tail, muzzle. */
const COATS = {
  brown: { coat: lambert(0x8a3f1c), shade: lambert(0x642a12), hair: lambert(0x1d1917), muzzle: lambert(0x5b504b) },
  white: { coat: lambert(0xd9d6cf), shade: lambert(0xb5b1aa), hair: lambert(0x9a958e), muzzle: lambert(0x7a706c) },
};

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};
/** A box leaning about its own middle (rad, nose up positive). */
const tilted = (m: THREE.Mesh, x: number, y: number, z: number, rx: number) => {
  m.position.set(x, y, z);
  m.rotation.x = rx;
  return m;
};

/** Hip height, half a leg, and how far the shoulders are in front of the hips. */
const HIP = 1.12;
const BONE = 0.56;
const SPINE = 1.05;
/** The hocks point back; the knees of the forelegs fold forward. */
const FORE: LegShape = { upper: BONE, lower: 0.44, ankle: 0.12, toe: 0.08, bend: -1 };
const HIND: LegShape = { ...FORE, bend: 1 };

/** Where each part wants to be: how far (m) the hooves stand in front of shoulders and hips, one foreleg in front of the other; neck and head against the trunk; tail up, and its hair hanging down from there. */
interface Pose { drop: number; pitch: number; front: number; split: number; hind: number; neck: number; head: number; tail: number; curl: number }
const STAND: Pose = { drop: 0, pitch: 0, front: 0, split: 0, hind: 0, neck: -0.62, head: -0.1, tail: 0, curl: 0 };
const POSES: Partial<Record<number, Partial<Pose>>> = {
  [HorseMode.Graze]: { pitch: -0.05, front: 0.04, split: 0.16, neck: -2.5, head: 0.95 },
  [HorseMode.Walk]: { neck: -0.8, head: 0 },
  [HorseMode.Trot]: { neck: -0.55, head: -0.15, tail: 0.5 },
  [HorseMode.Look]: { neck: -0.42, head: -0.12, tail: 0.15 },
  [HorseMode.Rear]: { drop: 0.08, pitch: 0.95, hind: 0.06, neck: -0.75, head: 0.1, tail: 0.5 },
  [HorseMode.Buck]: { neck: -0.7, head: -0.1, tail: 0.7 },
  [HorseMode.Bolt]: { neck: -0.95, head: 0.3, tail: 1.1 },
  [HorseMode.Poop]: { pitch: 0.03, hind: -0.05, neck: -0.7, head: -0.05, tail: 1.45, curl: 0.55 },
};
const REAR_SECONDS = BALANCE.horse.rearTicks / 60;
/** One buck: up in front, then down on the forelegs with the hind legs lashing out (s). Starts once the rider is up. */
const BUCK_SECONDS = 0.62;
const BUCK_FROM = BALANCE.horse.mountTicks / 60 - 0.1;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** When each hoof comes forward: a four-beat walk, a trot in diagonal pairs, a gallop with the hind legs and then the forelegs. */
const offsets = (trot: number, run: number) => [0.25, 0.75 - 0.4 * run, -0.25 * trot - 0.1 * run, 0.5 - 0.25 * trot - 0.5 * run];
/** Seconds into HorseMode.Poop at which each lump drops. */
const DROPS = [0.9, 1.1, 1.3, 1.5, 1.7, 1.95, 2.2, 2.5];
/** Under the root of the tail, from the hips. */
const VENT = new THREE.Vector3(0, 0.22, 0.27);
/** Where the lumps of one pile come to lie: across, back, up (m), five round the bottom and three on top. */
const PILE: ReadonlyArray<readonly [number, number, number]> = [
  [0.012, 0.0, 0], [-0.088, 0.03, 0], [0.095, -0.025, 0], [0.03, 0.098, 0], [-0.045, -0.088, 0],
  [-0.03, 0.045, 0.062], [0.05, 0.012, 0.066], [0.0, -0.005, 0.122],
];

/** A lump: round, a little uneven, with a few straws in it. About its own middle, 5 cm in radius. */
function lumpGeometry(): THREE.BufferGeometry {
  const round = new THREE.IcosahedronGeometry(1, 1), p = round.getAttribute("position"), n = new THREE.Vector3();
  const dark = new THREE.Color(0x33240f), light = new THREE.Color(0x5d4722), straw = new THREE.Color(0x9a8145), c = new THREE.Color();
  const bump = (d: THREE.Vector3) => 0.5 * Math.sin(d.x * 3.1 + 1.1) * Math.sin(d.y * 2.7 + 0.4) + 0.5 * Math.sin(d.z * 4.3 + d.x * 2.2);
  const at: number[] = [], normal: number[] = [], color: number[] = [];
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(p, i).normalize();
    const b = bump(n), k = 0.05 * (1 + 0.1 * b);
    at.push(n.x * k * 1.12, n.y * k * 0.92, n.z * k);
    normal.push(n.x, n.y, n.z);
    // Darker underneath and in the hollows.
    c.copy(dark).lerp(light, clamp01(0.45 + 0.35 * b + 0.3 * n.y)).toArray(color, i * 3);
  }
  for (const [turn, lean] of [[0.4, 0.5], [2.6, 0.9], [4.5, 0.25]] as const) {
    const d = n.set(Math.cos(turn) * Math.cos(lean), Math.sin(lean), Math.sin(turn) * Math.cos(lean)), along = new THREE.Vector3(-Math.sin(turn), 0.25, Math.cos(turn)).normalize(), wide = new THREE.Vector3().crossVectors(d, along).normalize();
    const mid = d.clone().multiply(new THREE.Vector3(0.057, 0.047, 0.051));
    const corner = (a: number, w: number) => mid.clone().addScaledVector(along, a).addScaledVector(wide, w);
    const q = [corner(-0.017, -0.0022), corner(-0.017, 0.0022), corner(0.017, 0.0022), corner(0.017, -0.0022)];
    const out = new THREE.Vector3().subVectors(q[1]!, q[0]!).cross(new THREE.Vector3().subVectors(q[2]!, q[0]!)).dot(d) > 0;
    for (const i of out ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { at.push(...q[i]!.toArray()); normal.push(d.x, d.y, d.z); straw.toArray(color, color.length); }
  }
  round.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  return g;
}

interface Lump { from: THREE.Vector3; to: THREE.Vector3; age: number; fall: number; size: number; turn: THREE.Euler; landed: (() => void) | null }

/** What the horses leave behind: small piles that stay a while, then shrink away (one draw call, oldest reused). Only to look at. */
export class Droppings {
  readonly mesh: THREE.InstancedMesh;
  private static readonly LUMPS = 64;
  private static readonly SECONDS = 60;
  /** It comes out, swelling, before it falls (s). */
  private static readonly OUT = 0.22;
  private readonly lumps: Lump[] = Array.from({ length: Droppings.LUMPS }, () => ({ from: new THREE.Vector3(), to: new THREE.Vector3(), age: Droppings.SECONDS, fall: 1, size: 0, turn: new THREE.Euler(), landed: null }));
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(lumpGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), Droppings.LUMPS);
    this.mesh.name = "droppings";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  /**
   * Lump `n` of a pile, from the horse's `vent` onto the ground at `floor`. `heading`: the horse's; the pile lies
   * a little behind it. `landed`: called as it hits the ground.
   */
  drop(vent: THREE.Vector3, floor: number, heading: number, n: number, landed: () => void): void {
    const l = this.lumps[this.next]!;
    this.next = (this.next + 1) % Droppings.LUMPS;
    const [across, back, up] = PILE[n % PILE.length]!, s = Math.sin(heading), c = Math.cos(heading);
    l.size = 0.92 + ((n * 37) % 10) / 45;
    l.from.copy(vent);
    // Its flattened underside just in the ground.
    l.to.set(vent.x + across * c + (back + 0.1) * s, floor + 0.034 * l.size + up, vent.z - across * s + (back + 0.1) * c);
    l.fall = Math.sqrt((2 * Math.max(0.01, l.from.y - l.to.y)) / 9.8);
    l.turn.set(((n * 7) % 5) * 0.12 - 0.24, n * 2.4 + heading, ((n * 3) % 5) * 0.1 - 0.2);
    l.age = 0;
    l.landed = landed;
  }

  update(dt: number): void {
    let live = false;
    this.lumps.forEach((l, i) => {
      if (l.age >= Droppings.SECONDS) { this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0)); return; }
      live = true;
      l.age += dt;
      const fell = l.age - Droppings.OUT, k = clamp01(fell / l.fall), rest = fell - l.fall;
      this.p.lerpVectors(l.from, l.to, k);
      this.p.y = l.from.y + (l.to.y - l.from.y) * k * k;
      // It tumbles over once on the way, and is flattened by the ground: more at first, then springing back a little.
      const flat = rest < 0 ? 0 : 0.2 + 0.28 * Math.exp(-rest * 9) * Math.cos(rest * 24);
      const size = l.size * clamp01(0.35 + (0.65 * l.age) / Droppings.OUT) * clamp01((Droppings.SECONDS - l.age) / 4);
      if (rest >= 0) this.p.y -= (flat - 0.2) * 0.045 * l.size;
      if (rest >= 0 && size < l.size) this.p.y -= 0.03 * (1 - size / l.size);
      if (rest >= 0 && l.landed) { l.landed(); l.landed = null; }
      this.q.setFromEuler(this.e.set(l.turn.x + (k - 1) * 4, l.turn.y, l.turn.z));
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.set(size * (1 + flat * 0.45), size * (1 - flat), size * (1 + flat * 0.45))));
    });
    this.mesh.visible = live;
    if (live) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Lumps falling or on the ground (tests). */
  get count(): number {
    return this.lumps.filter((l) => l.age < Droppings.SECONDS).length;
  }
}

/**
 * One of the horses in the field: modelled parts (blender/scripts/models/animals.py) on pivots like the
 * people and the dog, one draw call plus its eyes; the brown one with a black mane, a white blaze and white socks, the other white and
 * grey. Drawn in the past between server snapshots; every motion is code, chosen by the synced mode.
 */
export class HorseView {
  readonly root = new THREE.Group();
  readonly track = new AnimalTrack();
  /** On its back, at a rider's hips; moves with the body. */
  readonly seat = new THREE.Object3D();
  /** Drawn bucking and rearing only a little: we are on it, with "Reduce motion" set. */
  calm = false;
  /** How far its body tips (rad, nose up positive). */
  pitch = 0;
  onSound: ((sound: HorseSound, x: number, y: number, z: number, strength: number) => void) | null = null;

  private readonly body: THREE.Group;
  private readonly neck: THREE.Group;
  private readonly head: THREE.Group;
  private readonly ears: THREE.Group[] = [];
  private readonly tail: THREE.Group;
  private readonly tailEnd: THREE.Group;
  /** Front left, front right, hind left, hind right. */
  private readonly legs: Legs;
  private readonly skin: THREE.SkinnedMesh;
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly at: AnimalSnapshot = { t: 0, x: 0, y: 0, z: 0, heading: 0, mode: 0 };
  private readonly pose: Pose = { ...STAND };
  private mode: number = HorseMode.Graze;
  private time: number;
  private modeTime = 0;
  private speed = 0;
  private gait = 0;
  private neighs = -1;
  private noiseIn = 3;
  private shake = 1;
  /** How hard it is bucking, 0..1. */
  private wild = 0;
  /** How far the forelegs are off the ground in a rear, 0..1; the same for grazing, standing about and resting a hind leg. */
  private aloft = 0;
  private grazing = 0;
  private idle = 0;
  private resting = 0;

  constructor(scene: THREE.Scene, index: number, private readonly droppings: Droppings) {
    const brown = HORSES.home[index]!.coat === "brown";
    const { coat, shade, hair, muzzle } = COATS[brown ? "brown" : "white"];
    this.time = index * 7.3; // the two never move in step
    const f = -SPINE; // the shoulders, from the hips
    const tints = { fabric: coat.color, hay: hair.color, soil: muzzle.color, tile: brown ? SOCK.color : coat.color, concrete: coat.color };
    const trunk = part("horse.trunk", () => [
      mesh(box(0.5, 0.5, 1.12, 0, 0.16, f / 2), coat), // barrel
      mesh(box(0.44, 0.14, 0.95, 0, -0.13, f / 2 + 0.02), shade), // belly
      mesh(box(0.54, 0.54, 0.42, 0, 0.17, 0.02), coat), // rump
      mesh(box(0.42, 0.1, 0.34, 0, 0.46, 0.0), coat),
      mesh(box(0.2, 0.32, 0.08, 0, 0.08, 0.25), shade),
      mesh(box(0.5, 0.56, 0.36, 0, 0.17, f + 0.02), coat), // shoulders
      mesh(box(0.22, 0.1, 0.34, 0, 0.47, f + 0.08), coat), // withers
      mesh(box(0.36, 0.4, 0.12, 0, 0.1, f - 0.2), shade), // chest
    ], { tints });
    const ear = (side: number) => {
      const e = pivot(side * 0.075, 0.13, 0.07, ...part("horse.ear", () => [mesh(box(0.06, 0.13, 0.05, 0, 0.06), coat), mesh(box(0.035, 0.08, 0.012, 0, 0.055, -0.028), shade)], { mirror: side < 0, tints }));
      this.ears.push(e);
      return e;
    };
    // Head: straight ahead at rest (-z), turned down by its own pitch.
    this.head = pivot(0, 0.8, 0, ...part("horse.head", () => [
      mesh(box(0.23, 0.27, 0.28, 0, 0, 0.0), coat), // skull and cheeks
      mesh(box(0.19, 0.2, 0.24, 0, 0.005, -0.25), coat),
      mesh(box(0.185, 0.17, 0.15, 0, -0.012, -0.42), muzzle),
      mesh(box(0.12, 0.05, 0.12, 0, -0.11, -0.38), muzzle), // chin
      ...(brown ? [mesh(box(0.075, 0.012, 0.36, 0, 0.11, -0.28), SOCK), mesh(box(0.1, 0.06, 0.02, 0, 0.05, -0.5), SOCK)] : []),
      mesh(box(0.1, 0.07, 0.2, 0, 0.15, 0.02), hair), mesh(box(0.09, 0.03, 0.12, 0, 0.145, -0.12), hair), // forelock
    ], { tints }), eyes([-1, 1].map((s) => [new THREE.IcosahedronGeometry(1).scale(0.016, 0.022, 0.028).translate(s * 0.106, 0.045, -0.07), EYE])), ear(-1), ear(1));
    this.head.scale.setScalar(1.12);
    this.body = pivot(0, HIP, SPINE / 2, ...trunk);
    this.neck = pivot(0, 0.28, f - 0.08);
    this.neck.add(this.head, ...part("horse.neck", () => [
      mesh(box(0.3, 0.42, 0.42, 0, 0.12, 0.02), coat), mesh(box(0.25, 0.36, 0.34, 0, 0.42, 0.01), coat), mesh(box(0.21, 0.26, 0.27, 0, 0.68, 0.0), coat),
      // Mane: uneven locks down the crest, falling to one side.
      ...[0.1, 0.27, 0.44, 0.6, 0.76].map((y, i) => mesh(box(0.1, 0.2, 0.11, 0.01, y, 0.24 - i * 0.022), hair)),
      ...[0.14, 0.33, 0.52, 0.69].map((y, i) => tilted(mesh(box(0.035, 0.26 - (i % 2) * 0.05, 0.2), hair), -0.16 + i * 0.012, y - 0.05, 0.12, 0.35)),
    ], { tints, bind: neckBind(this.neck, this.body, "up", 0.2) }));
    this.neck.rotation.x = -0.7; // as it is mostly held: where it joins the trunk without a crease
    // Tail: a short dock, then long hair that swings behind it.
    this.tailEnd = pivot(0, -0.3, 0.02);
    this.tail = pivot(0, 0.36, 0.24, this.tailEnd);
    this.tailEnd.add(...part("horse.tailend", () => [mesh(box(0.18, 0.42, 0.16, 0, -0.18), hair), mesh(box(0.14, 0.22, 0.12, 0.01, -0.47), hair), mesh(box(0.07, 0.14, 0.07, -0.02, -0.63), hair)],
      { tints, bind: limb(this.tailEnd, { bone: this.tail, r: 0.1 }) }));
    this.tail.add(...part("horse.tail", () => [mesh(box(0.11, 0.34, 0.11, 0, -0.15, 0.02), hair)], { tints, bind: limb(this.tail, null, { bone: this.tailEnd, at: -0.3, r: 0.1 }) }));
    const legs: Leg[] = [];
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const sock = brown && !(front && side < 0) ? SOCK : shade;
      const mirror = side < 0, name = front ? "horse.fore" : "horse.hind", white = brown && sock === SOCK;
      // The hind legs are never quite straight: the hocks stand a little behind.
      const leg = new Leg(front ? FORE : HIND, side * 0.17, front ? -0.012 : -0.02, front ? f + 0.02 : 0);
      leg.knee.add(...part(`${name}shin`, () => [mesh(box(0.13, 0.13, 0.14, 0, 0), coat), mesh(box(0.1, BONE - 0.14, 0.11, 0, -BONE / 2 + 0.04), brown ? shade : coat),
        mesh(box(0.115, 0.12, 0.125, 0, -BONE + 0.14), sock), mesh(box(0.14, 0.09, 0.17, 0, -BONE + 0.045, -0.015), HOOF)],
        { mirror, tints: { ...tints, concrete: white ? SOCK.color : brown ? shade.color : coat.color }, bind: leg.bindLower(0.05, 0.03) }));
      leg.hip.add(...part(`${name}leg`, () => front ? [mesh(box(0.17, BONE, 0.19, 0, -BONE / 2 + 0.03), coat)] : [mesh(box(0.19, 0.34, 0.32, 0, -0.1, 0), coat), mesh(box(0.16, 0.32, 0.2, 0, -0.38, 0.01), coat)],
        { mirror, tints, bind: limb(leg.hip, null, { bone: leg.knee, at: -BONE, r: 0.05 }) }));
      legs.push(leg);
    }
    this.legs = new Legs(legs);
    this.body.add(this.neck, this.tail, ...legs.map((l) => l.hip));
    this.root.add(this.body);
    this.root.name = `horse-view-${index}`;
    this.skin = bakeSkinned(this.root, this.material, new THREE.Sphere(new THREE.Vector3(0, 1.3, 0), 2.4));
    this.seat.position.set(0, 0.5, -SPINE / 2 + HORSES.seat * -1);
    this.body.add(this.seat);
    this.root.visible = false;
    scene.add(this.root);
  }

  setCastShadow(on: boolean): void {
    this.skin.castShadow = on;
  }

  /** The server isn't telling us where it is. */
  setAbsent(): void {
    this.track.clear();
    this.neighs = -1;
    this.root.visible = false;
    this.legs.reset();
  }

  push(t: number, h: NetHorse): void {
    this.track.push(t, h);
    if (this.neighs >= 0 && h.neighs !== this.neighs) this.sound("neigh");
    this.neighs = h.neighs;
  }

  update(renderTime: number, dt: number): void {
    const a = this.at, p = this.root.position;
    if (!this.track.sample(renderTime, a)) return;
    const jump = this.root.visible ? Math.hypot(a.x - p.x, a.z - p.z) : 0;
    const moved = jump < 1.5 ? jump : 0; // a new round puts it back: not a step
    if (jump >= 1.5) this.legs.reset();
    this.root.visible = true;
    p.set(a.x, a.y, a.z);
    this.root.rotation.y = a.heading;
    if (a.mode !== this.mode) {
      // Its head comes up with a snort.
      if (a.mode === HorseMode.Look || a.mode === HorseMode.Trot) this.sound("snort");
      this.mode = a.mode;
      this.modeTime = 0;
      this.noiseIn = a.mode === HorseMode.Graze ? 1.2 : 4 + Math.random() * 6;
    }
    if (dt <= 0) return;
    const before = this.modeTime;
    this.time += dt;
    this.modeTime += dt;
    this.speed += (moved / dt - this.speed) * Math.min(1, dt * 10);
    this.noiseIn -= dt;
    if (this.noiseIn <= 0) {
      const graze = this.mode === HorseMode.Graze;
      this.noiseIn = graze ? 1.7 + Math.random() * 1.6 : 9 + Math.random() * 12;
      if (graze) this.sound("graze");
      else if (this.mode === HorseMode.Stand || this.mode === HorseMode.Walk) { this.sound("snort"); this.shake = 0; }
    }
    if (this.mode === HorseMode.Poop) DROPS.forEach((t, n) => {
      if (before >= t || this.modeTime < t) return;
      this.body.updateWorldMatrix(true, false);
      const from = this.body.localToWorld(VENT.clone()), floor = p.y;
      this.droppings.drop(from, floor, a.heading, n, () => this.onSound?.("plop", from.x, floor, from.z, 1));
    });
    if (this.mode === HorseMode.Buck && this.modeTime > BUCK_FROM) {
      const beat = (t: number) => Math.floor(((t - BUCK_FROM) / BUCK_SECONDS) * 2);
      const n = beat(this.modeTime);
      if (n !== beat(before)) {
        this.sound("buck", n % 2 ? 1 : 0.7); // forelegs down, hind legs down
        if (n % 3 === 1) this.sound("snort");
      }
    }
    this.animate(dt, moved);
  }

  private sound(s: HorseSound, strength = 1): void {
    const p = this.root.position;
    this.onSound?.(s, p.x, p.y + (s === "hoof" || s === "graze" || s === "buck" ? 0.2 : 1.7), p.z, strength);
  }

  private animate(dt: number, moved: number): void {
    const t = this.time, m = this.mode;
    const go = Math.min(1, this.speed / 0.9);
    const trot = clamp01((this.speed - 1.6) / 1.2), run = clamp01((this.speed - 4.4) / 2);
    const want: Pose = { ...STAND, ...POSES[m] };
    const near = (k: number) => Math.min(1, dt * k), k = near(m === HorseMode.Rear || m === HorseMode.Bolt ? 10 : 4), q = this.pose;
    for (const key of Object.keys(q) as Array<keyof Pose>) q[key] += (want[key] - q[key]) * k;

    // Up, a moment at the top pawing the air, and down again in time with the server's rear.
    const up = m === HorseMode.Rear ? clamp01((REAR_SECONDS - this.modeTime) / 0.3) : 1;
    this.aloft += ((m === HorseMode.Rear ? up : 0) - this.aloft) * near(16);

    // One stride covers more ground the faster the gait: walk (four beats), trot (diagonal pairs), gallop.
    const riding = m === HorseMode.Buck || m === HorseMode.Rear, jog = trot - run, walk = 1 - trot;
    const stride = (0.6 + 0.4 * go) * (1.15 + 1.55 * trot + 2.5 * run), ground = 0.6 - 0.3 * trot - 0.14 * run;
    this.gait += moved / stride;
    const g = this.gait * Math.PI * 2, step = riding ? 0 : go;
    const breath = Math.sin(t * 1.5) * (1 - go);
    // Bucking: `b` swings from up in front (+1) to hind legs in the air (-1), harder as it gets going.
    this.wild += ((m === HorseMode.Buck && this.modeTime > BUCK_FROM ? (this.calm ? 0.2 : 1) : 0) - this.wild) * near(7);
    const bp = ((this.modeTime - BUCK_FROM) / BUCK_SECONDS) * Math.PI * 2;
    const b = Math.sin(bp) * this.wild, nose = Math.max(0, -b), heave = Math.max(0, b);
    const pitch = (q.pitch * (m === HorseMode.Rear ? up * (this.calm ? 0.35 : 1) : 1)) - step * (Math.sin(g) * 0.09 * run + Math.cos(g * 2) * 0.034 * walk) + heave * 0.42 - nose * 0.5;
    this.pitch = pitch;
    // Nose down, the hips go up by what the shoulders would sink; and it leaves the ground in between.
    const buckUp = Math.sin(nose * 0.5) * SPINE + Math.abs(Math.cos(bp)) * 0.16 * this.wild;
    // Moving it carries itself lower, so the legs reach. Walking, shoulders and hips rise in turn over the leg that
    // bears them; at a trot it sinks into each step; galloping it is highest between two bounds.
    const carry = step * (walk * (-0.04 + 0.018 * Math.cos(g * 2)) + jog * (-0.045 + 0.028 * Math.cos(g * 2)) + run * (-0.06 + 0.07 * (1 - Math.cos(g))));
    this.body.position.set(0, HIP - q.drop + buckUp + breath * 0.006 + carry, SPINE / 2);
    this.body.rotation.set(pitch, Math.sin(bp * 0.5) * 0.12 * this.wild, Math.sin(g) * 0.02 * walk * step + Math.sin(bp * 0.5 + 0.8) * 0.2 * this.wild);
    this.stand(dt, moved > 0 && !riding && this.speed > 0.15 ? { turns: this.gait, ground, reach: (stride * ground) / 2, lift: 0.075 + 0.075 * trot + 0.12 * run, offsets: offsets(trot, run) } : null, heave, nose, trot, run);

    // Head: nodding along, cropping grass, looking about, tossed now and then with a snort.
    this.shake += dt / 0.7;
    const toss = (this.shake < 1 ? Math.sin(this.shake * Math.PI * 5) * (1 - this.shake) : 0) + Math.sin(bp * 1.5) * 0.5 * this.wild;
    this.grazing += ((m === HorseMode.Graze ? 1 : 0) - this.grazing) * near(3);
    this.idle += ((m === HorseMode.Stand || m === HorseMode.Look ? 1 : 0) - this.idle) * near(3);
    const graze = this.grazing, idle = this.idle;
    this.neck.rotation.x = q.neck - pitch * (m === HorseMode.Rear ? 0.55 : 1 - 0.8 * this.wild) + Math.sin(g * 2) * 0.05 * walk * go - Math.sin(g) * 0.08 * run + graze * Math.sin(t * 0.8) * 0.06;
    this.neck.rotation.y = graze * Math.sin(t * 0.35) * 0.3 + idle * Math.sin(t * 0.43) * Math.sin(t * 0.19) * 0.6;
    this.head.rotation.x = q.head - graze * 0.08 * Math.max(0, Math.sin(t * 5.2)) + breath * 0.02;
    this.head.rotation.z = toss * 0.5;
    const back = m === HorseMode.Buck || m === HorseMode.Rear || m === HorseMode.Bolt ? 0.9 : 0;
    this.ears.forEach((e, i) => {
      const flick = burst(Math.sin(t * 0.9 + i * 2.1), 0.93) * Math.sin(t * 24) * 0.35;
      e.rotation.x += (back + flick - e.rotation.x) * Math.min(1, dt * 12);
      // Each ear turns to listen on its own.
      const listen = back > 0 ? 0 : Math.sin(t * 0.61 + i * 2.7) * Math.sin(t * 0.23 + i) * 0.7;
      e.rotation.y += (listen - e.rotation.y) * Math.min(1, dt * 5);
    });
    // Tail: hangs and swishes at flies; streams out at speed; lifted for obvious reasons.
    const swish = Math.sin(t * 2.6) * (0.16 + 0.4 * Math.max(0, Math.sin(t * 0.47)) ** 3);
    // Held still while it is lifted.
    const loose = (1 - run) * (1 - Math.min(1, q.curl * 2));
    this.tail.rotation.set(-0.12 - q.tail * 0.9 - pitch, 0, swish * loose);
    this.tailEnd.rotation.set(q.tail * 0.15 + q.curl + Math.sin(t * 2.6 - 0.9) * 0.08, 0, Math.sin(t * 2.6 - 0.9) * 0.3 * (0.4 + Math.max(0, Math.sin(t * 0.47))) * loose);
  }

  /** Its legs: stepping, planted, tucked up in front of a rear, lashing out in a buck, or one at rest. */
  private stand(dt: number, stride: Stride | null, heave: number, nose: number, trot: number, run: number): void {
    const q = this.pose, all = this.legs.all, paw = this.aloft;
    // Grazing, now one foreleg is in front and now the other.
    const split = q.split * (Math.sin(this.time * 0.17) > 0 ? 1 : -1);
    // Standing it rests one hind leg at a time.
    this.resting += ((this.mode === HorseMode.Stand && !stride && Math.sin(this.time * 0.21) > 0.25 ? 1 : 0) - this.resting) * Math.min(1, dt * (stride ? 10 : 2.5));
    const free: Array<FreeLeg | null> = all.map((_, i) => {
      const front = i < 2, right = i % 2;
      // Forelegs tucked while up in front; hind legs gathered, then kicked straight out behind.
      const kick = Math.min(1, this.wild * (this.calm ? 5 : 1.2)), beat = Math.sin(this.modeTime * 11 + right * 2.2) * 0.4;
      if (front && kick + paw > 0.01) {
        const k = paw / Math.max(paw + this.wild, 1e-6), mix = (a: number, b: number) => a + (b - a) * k;
        return { weight: Math.min(1, Math.max(kick, paw * 1.3)), upper: mix(heave * 0.9, 1.35 + beat), lower: mix(-heave * 0.7, -0.5 + beat * 1.3), foot: mix(-heave * 0.9, -1 + beat * 1.3), splay: 0 };
      }
      if (!front && kick > 0.01) return { weight: kick, upper: -0.13 - nose * 1.15 + heave * 0.25, lower: 0.13 - nose * 1.5 - heave * 0.2, foot: -nose * 1.6, splay: 0 };
      if (!front && right && this.resting > 0.01) return { weight: this.resting, upper: 0.32, lower: -0.3, foot: -0.28, splay: 0 };
      return null;
    });
    this.legs.update({
      dt, root: this.root, body: this.body, stride, free, slack: 0.07,
      rest: all.map((l, i) => under(l, this.body, i < 2 ? q.front + (i % 2 ? -split : split) : q.hind)),
    });
    // A hoof lands.
    for (const l of all) if (l.landed) this.sound("hoof", 0.45 + 0.35 * trot + 0.3 * run);
  }

  debug(): { visible: boolean; x: number; z: number; heading: number; mode: number; speed: number } {
    const p = this.root.position;
    return { visible: this.root.visible, x: p.x, z: p.z, heading: this.root.rotation.y, mode: this.mode, speed: this.speed };
  }
}
