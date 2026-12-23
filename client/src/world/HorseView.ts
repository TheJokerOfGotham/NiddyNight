import * as THREE from "three";
import { BALANCE, HORSES, HorseMode, type NetHorse } from "@niddynight/shared";
import { bakeSkinned } from "../player/bakeSkinned.js";
import { fleshMaterial, skinnedModel } from "../render/flesh.js";
import { burst, Leg, Legs, under, type FreeLeg, type LegShape, type Stride } from "./gait.js";
import { AnimalTrack, type AnimalSnapshot } from "./AnimalTrack.js";

export type HorseSound = "neigh" | "snort" | "hoof" | "graze" | "plop" | "buck";

/** Coat and its dark points, mane and tail, muzzle, blaze, socks (and the one leg without); saddle blanket and its stripes. */
const COATS = {
  brown: { coat: 0x5e3a24, points: 0x241a16, hair: 0x1a1512, muzzle: 0x3a2e2a, blaze: 0xe6e1d8, sock: 0xe0dace, bare: 0x241a16, blanket: 0x7d2a20, stripe: 0xd8c8a4 },
  white: { coat: 0xd6d2ca, points: 0xa39d95, hair: 0xb8b1a5, muzzle: 0x6c605c, blaze: 0xd6d2ca, sock: 0xa39d95, bare: 0xa39d95, blanket: 0x2c4a5c, stripe: 0xd8c8a4 },
};

const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};
/**
 * Hip height, and how far the shoulders are in front of the hips. The legs' joints and every pivot must match
 * blender/scripts/models/horse.py, which models the body in the pose set in the constructor.
 */
const HIP = 1.12;
const SPINE = 1.05;
/** The hocks point back; the knees of the forelegs fold forward. */
const FORE: LegShape = { upper: 0.608, lower: 0.34, ankle: 0.165, toe: 0.12, bend: -1, slack: 0.01 };
const HIND: LegShape = { upper: 0.55, lower: 0.42, ankle: 0.165, toe: 0.12, bend: 1 };
const LEGS = { x: 0.165, fore: { y: -0.012, z: -1.03, foot: -0.505 }, hind: { y: -0.02, z: 0, foot: 0.625 } };
const NECK = -0.62, HEAD = -0.1;

/** Where each part wants to be: how far (m) the hooves stand in front of shoulders and hips, one foreleg in front of the other; neck against the trunk, its upper half against that, and the head; tail up, and its hair hanging down from there. */
interface Pose { drop: number; pitch: number; front: number; split: number; hind: number; neck: number; bend: number; head: number; tail: number; curl: number }
const STAND: Pose = { drop: 0, pitch: 0, front: 0, split: 0, hind: 0, neck: -0.5, bend: -0.16, head: -0.1, tail: 0, curl: 0 };
const POSES: Partial<Record<number, Partial<Pose>>> = {
  [HorseMode.Graze]: { pitch: -0.07, front: 0.04, split: 0.2, neck: -2.35, bend: -0.45, head: 1.3 },
  [HorseMode.Walk]: { neck: -0.75, bend: -0.1, head: 0 },
  [HorseMode.Trot]: { neck: -0.4, bend: -0.2, head: -0.15, tail: 0.5 },
  [HorseMode.Look]: { neck: -0.3, bend: -0.14, head: -0.1, tail: 0.15 },
  [HorseMode.Rear]: { drop: 0.08, pitch: 0.95, hind: 0.06, neck: -0.55, bend: -0.25, head: 0.1, tail: 0.5 },
  [HorseMode.Buck]: { neck: -0.6, bend: -0.2, head: -0.2, tail: 0.7 },
  [HorseMode.Bolt]: { neck: -0.95, bend: 0.05, head: 0.35, tail: 1.1 },
  [HorseMode.Poop]: { pitch: 0.03, hind: -0.05, neck: -0.65, head: -0.05, tail: 1.45, curl: 0.55 },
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

/** The two reins: a flat strap from each side of the bit, along the neck, to one hand (or lying over the saddle horn). */
class Reins {
  private static readonly STEPS = 9;
  readonly mesh: THREE.Mesh;
  private readonly at = new THREE.BufferAttribute(new Float32Array(2 * (Reins.STEPS + 1) * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly to = new THREE.Vector3();

  constructor(private readonly root: THREE.Object3D, private readonly bits: readonly THREE.Object3D[], private readonly sides: readonly THREE.Object3D[]) {
    const g = new THREE.BufferGeometry(), index: number[] = [], ring = Reins.STEPS + 1;
    for (let s = 0; s < 2; s++) for (let i = 0; i < Reins.STEPS; i++) for (let c = 0; c < 4; c++) {
      const o = (s * ring + i) * 4, a = o + c, b = o + ((c + 1) % 4);
      index.push(a, b, b + 4, a, b + 4, a + 4);
    }
    const normal = new Float32Array(this.at.count * 3);
    for (let i = 0; i < this.at.count; i++) normal.set([[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]][i % 4]!, i * 3);
    g.setAttribute("position", this.at);
    g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x3a2415 }));
    this.mesh.frustumCulled = false;
    root.add(this.mesh);
  }

  /** `hand`: where they are held (world). */
  update(hand: THREE.Vector3): void {
    const { a, b, p, to } = this;
    this.root.worldToLocal(to.copy(hand));
    for (let s = 0; s < 2; s++) {
      this.root.worldToLocal(this.bits[s]!.getWorldPosition(a));
      this.root.worldToLocal(this.sides[s]!.getWorldPosition(b));
      // A curve through all three.
      b.multiplyScalar(2).addScaledVector(a, -0.5).addScaledVector(to, -0.5);
      for (let i = 0; i <= Reins.STEPS; i++) {
        const t = i / Reins.STEPS, u = 1 - t, o = (s * (Reins.STEPS + 1) + i) * 4;
        p.set(0, 0, 0).addScaledVector(a, u * u).addScaledVector(b, 2 * u * t).addScaledVector(to, t * t);
        this.at.setXYZ(o, p.x + 0.004, p.y, p.z); this.at.setXYZ(o + 1, p.x, p.y + 0.009, p.z);
        this.at.setXYZ(o + 2, p.x - 0.004, p.y, p.z); this.at.setXYZ(o + 3, p.x, p.y - 0.009, p.z);
      }
    }
    this.at.needsUpdate = true;
  }
}

/**
 * One of the horses in the field: one skin on a skeleton of groups (blender/scripts/models/horse.py) with
 * saddle and bridle, and its reins; the brown one with black points, a white blaze and socks, the other
 * white and grey. Drawn in the past between server snapshots; every motion is code, chosen by the synced mode.
 */
export class HorseView {
  readonly root = new THREE.Group();
  readonly track = new AnimalTrack();
  /** In the saddle, at a rider's hips; moves with the back. */
  readonly seat = pivot(0, 0.32, -0.08);
  /** Where a rider's boots stand (left, right) and where the reins are held. */
  readonly treads = [pivot(-0.056, -0.5, 0), pivot(0.056, -0.5, 0)] as const;
  readonly grip = pivot(-0.04, 0.47, -0.33);
  /** Drawn bucking and rearing only a little: we are on it, with "Reduce motion" set. */
  calm = false;
  /** How far its body tips (rad, nose up positive). */
  pitch = 0;
  /** How far a rider is off the saddle just now (m): the back drops away faster than they fall. */
  hop = 0;
  onSound: ((sound: HorseSound, x: number, y: number, z: number, strength: number) => void) | null = null;

  private readonly body = pivot(0, HIP, SPINE / 2);
  private readonly back = pivot(0, 0.23, -SPINE / 2);
  private readonly neck = pivot(0, 0.28, -1.13);
  private readonly neck2 = pivot(0, 0.42, 0);
  private readonly head = pivot(0, 0.38, 0);
  private readonly jaw = pivot(0, -0.065, -0.065);
  private readonly ears = [pivot(-0.065, 0.127, 0.054), pivot(0.065, 0.127, 0.054)];
  private readonly tail = [pivot(0, 0.35, 0.24), pivot(0, -0.27, 0.065), pivot(0, -0.3, 0.03)] as const;
  private readonly stirrups = [pivot(-0.262, 0.08, -0.2), pivot(0.262, 0.08, -0.2)] as const;
  private readonly horn = pivot(0, 0.375, -0.33);
  private readonly reins: Reins;
  /** Front left, front right, hind left, hind right. */
  private readonly legs: Legs;
  private readonly skin: THREE.SkinnedMesh;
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
  /** The saddle's height and how fast it rises; the rider's own speed. */
  private saddleY = 0;
  private riderV = 0;
  private swingX = 0;
  private swingV = 0;

  constructor(scene: THREE.Scene, index: number, private readonly droppings: Droppings) {
    const c = COATS[HORSES.home[index]!.coat === "brown" ? "brown" : "white"], color = (hex: number) => new THREE.Color(hex);
    this.time = index * 7.3; // the two never move in step
    const legs: Leg[] = [], bones: Record<string, THREE.Object3D> = {
      body: this.body, back: this.back, neck: this.neck, neck2: this.neck2, head: this.head, jaw: this.jaw, tail: this.tail[0], tail2: this.tail[1], tail3: this.tail[2],
      "ear.l": this.ears[0]!, "ear.r": this.ears[1]!, "stirrup.l": this.stirrups[0], "stirrup.r": this.stirrups[1],
    };
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const at = front ? LEGS.fore : LEGS.hind, leg = new Leg(front ? FORE : HIND, side * LEGS.x, at.y, at.z), name = front ? "fore" : "hind", s = side < 0 ? "l" : "r";
      legs.push(leg);
      Object.assign(bones, { [`${name}.${s}`]: leg.hip, [`${name}shin.${s}`]: leg.knee, [`${name}foot.${s}`]: leg.foot });
    }
    this.legs = new Legs(legs);
    const bits = [pivot(-0.06, -0.054, -0.416), pivot(0.06, -0.054, -0.416)], sides = [pivot(-0.15, 0.2, -0.02), pivot(0.17, 0.2, -0.02)];
    this.stirrups.forEach((s, i) => s.add(this.treads[i]!));
    this.back.add(this.seat, this.grip, this.horn, ...this.stirrups);
    this.tail[0].add(this.tail[1]);
    this.tail[1].add(this.tail[2]);
    this.head.add(this.jaw, ...this.ears, ...bits);
    this.neck2.add(this.head);
    this.neck.add(this.neck2, ...sides);
    this.body.add(this.back, this.neck, this.tail[0], ...legs.map((l) => l.hip));
    this.root.add(this.body);
    this.root.name = `horse-view-${index}`;
    // The pose the skin was modelled in: standing square.
    this.legs.update({ dt: 0, root: this.root, body: this.body, rest: legs.map((l, i) => [l.hip.position.x, i < 2 ? LEGS.fore.foot : LEGS.hind.foot]), stride: null, free: [null, null, null, null], slack: 1 });
    this.neck.rotation.x = NECK;
    this.head.rotation.x = HEAD;
    this.root.updateMatrixWorld(true);
    const bounds = new THREE.Sphere(new THREE.Vector3(0, 1.3, 0), 2.4);
    const tints = { fabric: color(c.coat), grass: color(c.points), hay: color(c.hair), soil: color(c.muzzle), tile: color(c.blaze), concrete: color(c.sock), stone: color(c.bare), shingles: color(c.blanket), siding: color(c.stripe) };
    const skin = skinnedModel("horse", { bones, bounds, tints, material: fleshMaterial() });
    if (skin) this.root.add(skin);
    this.skin = skin ?? this.plain(c, legs, bounds);
    this.reins = new Reins(this.root, bits, sides);
    this.legs.reset();
    this.root.visible = false;
    scene.add(this.root);
  }

  /** Its bundle didn't load: a horse of plain blocks on the same bones. */
  private plain(c: (typeof COATS)["brown"], legs: readonly Leg[], bounds: THREE.Sphere): THREE.SkinnedMesh {
    const box = (to: THREE.Object3D, hex: number, w: number, h: number, d: number, x = 0, y = 0, z = 0) => to.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), new THREE.MeshLambertMaterial({ color: hex })));
    box(this.body, c.coat, 0.48, 0.56, 1.5, 0, 0.14, -SPINE / 2);
    box(this.back, c.blanket, 0.54, 0.1, 0.6, 0, 0.18, -0.12);
    box(this.neck, c.coat, 0.22, 0.6, 0.34, 0, 0.16);
    box(this.neck2, c.coat, 0.17, 0.42, 0.25, 0, 0.2);
    box(this.neck2, c.hair, 0.06, 0.5, 0.08, 0, 0.14, 0.13);
    box(this.head, c.coat, 0.19, 0.24, 0.3, 0, 0, -0.04);
    box(this.head, c.muzzle, 0.14, 0.15, 0.34, 0, -0.02, -0.33);
    this.ears.forEach((e) => box(e, c.points, 0.05, 0.14, 0.04, 0, 0.06));
    this.tail.forEach((t, i) => box(t, c.hair, 0.1, 0.32, 0.1, 0, i === 2 ? -0.18 : -0.15));
    legs.forEach((l, i) => {
      box(l.hip, c.coat, i < 2 ? 0.14 : 0.18, l.shape.upper, i < 2 ? 0.17 : 0.24, 0, -l.shape.upper / 2 + 0.04);
      box(l.knee, i ? c.sock : c.bare, 0.09, l.shape.lower + 0.08, 0.1, 0, -l.shape.lower / 2);
      box(l.foot, 0x2b2422, 0.12, 0.13, 0.15, 0, -0.1, -0.05);
    });
    return bakeSkinned(this.root, new THREE.MeshLambertMaterial({ vertexColors: true }), bounds);
  }

  /** Someone holds the reins: their hand (world), for this frame. */
  held(hand: THREE.Vector3): void {
    this.reins.update(hand);
  }

  setCastShadow(on: boolean): void {
    this.skin.castShadow = on;
    this.reins.mesh.castShadow = on;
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

    // The back arches and hollows; the stirrups hang from it and swing on.
    const flex = 0.07 * run * step * Math.sin(g + 0.6) + 0.12 * (heave - nose) + 0.012 * breath;
    this.back.rotation.set(flex, 0, 0);
    const swell = 1 + breath * 0.006;
    this.back.scale.set(swell, 1, 1);
    const hang = Math.min(dt, 0.04);
    this.swingV += ((-(pitch + flex) + 0.5 * b - this.swingX) * 150 - this.swingV * 11) * hang;
    this.swingX += this.swingV * hang;
    this.stirrups.forEach((s, i) => s.rotation.set(Math.max(-0.75, Math.min(0.75, this.swingX)), 0, (i ? 1 : -1) * (0.04 + 0.22 * Math.abs(b))));
    // Someone in the saddle is thrown up by it and comes down again by their own weight.
    const saddle = this.body.position.y + Math.sin(pitch) * (SPINE / 2 + 0.08) + Math.cos(pitch) * 0.55, rise = (saddle - this.saddleY) / dt;
    this.saddleY = saddle;
    this.riderV = Math.max(this.riderV - 9.8 * dt, -4);
    this.hop = Math.min(0.11, this.hop + (this.riderV - rise) * dt);
    if (this.hop <= 0 || this.hop >= 0.11) { this.riderV = Math.min(rise, 2.2); this.hop = Math.max(0, this.hop); }

    // Head: nodding along, cropping grass, looking about, tossed now and then with a snort.
    this.shake += dt / 0.7;
    const toss = (this.shake < 1 ? Math.sin(this.shake * Math.PI * 5) * (1 - this.shake) : 0) + Math.sin(bp * 1.5) * 0.5 * this.wild;
    this.grazing += ((m === HorseMode.Graze ? 1 : 0) - this.grazing) * near(3);
    this.idle += ((m === HorseMode.Stand || m === HorseMode.Look ? 1 : 0) - this.idle) * near(3);
    const graze = this.grazing, idle = this.idle;
    const nod = Math.sin(g * 2) * 0.05 * walk * go - Math.sin(g) * 0.08 * run + Math.cos(g * 2) * 0.015 * jog;
    const level = pitch * (m === HorseMode.Rear ? 0.55 : 1 - 0.8 * this.wild), aside = graze * Math.sin(t * 0.35) * 0.3 + idle * Math.sin(t * 0.43) * Math.sin(t * 0.19) * 0.6;
    this.neck.rotation.set(q.neck - level * 0.7 + nod * 0.6 + graze * Math.sin(t * 0.8) * 0.05 - 0.18 * nose, aside * 0.55, 0);
    this.neck2.rotation.set(q.bend - level * 0.3 + nod * 0.5 - 0.22 * nose + 0.12 * heave, aside * 0.45, 0);
    this.neck.position.z = -1.13 - 0.06 * graze;
    // Cropping: a tug at each mouthful, then it chews.
    this.head.rotation.x = q.head - graze * 0.08 * Math.max(0, Math.sin(t * 5.2)) + breath * 0.02 - nod * 0.4 + 0.25 * nose;
    this.head.rotation.y = aside * 0.3;
    const open = m === HorseMode.Buck || m === HorseMode.Rear ? 0.16 + 0.1 * Math.sin(t * 7) : 0;
    this.jaw.rotation.set(-graze * 0.09 * (1 + Math.sin(t * 5.2)) - open - 0.1 * Math.max(0, toss), graze * 0.08 * Math.cos(t * 5.2), 0);
    this.head.rotation.z = toss * 0.5;
    const back = m === HorseMode.Buck || m === HorseMode.Rear || m === HorseMode.Bolt ? 0.9 : 0;
    this.ears.forEach((e, i) => {
      const flick = burst(Math.sin(t * 0.9 + i * 2.1), 0.93) * Math.sin(t * 24) * 0.35;
      e.rotation.x += (back + flick - e.rotation.x) * Math.min(1, dt * 12);
      // Each ear turns to listen on its own.
      const listen = back > 0 ? 0 : Math.sin(t * 0.61 + i * 2.7) * Math.sin(t * 0.23 + i) * 0.7;
      e.rotation.y += (listen - e.rotation.y) * Math.min(1, dt * 5);
    });
    // Tail: hangs and swishes at flies, its end after its root; streams out at speed; lifted for obvious reasons.
    const flies = 0.16 + 0.4 * Math.max(0, Math.sin(t * 0.47)) ** 3, wave = (lag: number) => Math.sin(t * 2.6 - lag) + 0.5 * this.wild * Math.sin(bp * 0.5 - lag);
    // Held still while it is lifted.
    const loose = (1 - 0.8 * run) * (1 - Math.min(1, q.curl * 2)) * flies;
    this.tail[0].rotation.set(-0.05 - q.tail * 0.85 - pitch, 0, wave(0) * loose);
    this.tail[1].rotation.set(q.tail * 0.12 + q.curl + (run * 0.1 + 0.15 * this.wild) * Math.sin(g * 2 + bp - 0.9), 0, wave(0.8) * loose * 1.1);
    this.tail[2].rotation.set(q.tail * 0.16 + q.curl * 0.6 + (run * 0.14 + 0.2 * this.wild) * Math.sin(g * 2 + bp - 1.8), 0, wave(1.6) * loose * 1.4);
    this.horn.getWorldPosition(this.hornAt);
    this.reins.update(this.hornAt);
  }
  private readonly hornAt = new THREE.Vector3();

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
      rest: all.map((l, i) => under(l, this.body, i < 2 ? q.front + (i % 2 ? -split : split) : q.hind - (stride ? 0.06 : LEGS.hind.foot - SPINE / 2))),
    });
    // A hoof lands.
    for (const l of all) if (l.landed) this.sound("hoof", 0.45 + 0.35 * trot + 0.3 * run);
  }

  debug(): { visible: boolean; x: number; z: number; heading: number; mode: number; speed: number } {
    const p = this.root.position;
    return { visible: this.root.visible, x: p.x, z: p.z, heading: this.root.rotation.y, mode: this.mode, speed: this.speed };
  }
}
