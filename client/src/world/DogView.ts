import * as THREE from "three";
import { DOG, DogMode, type NetDog } from "@niddynight/shared";
import { bakeSkinned } from "../player/bakeSkinned.js";
import { fleshMaterial, skinnedModel, type Patches } from "../render/flesh.js";
import { burst, Leg, Legs, under, type FreeLeg, type LegShape } from "./gait.js";
import { AnimalTrack, type AnimalSnapshot } from "./AnimalTrack.js";

export type DogSound = "bark" | "growl" | "bite" | "sniff" | "whine" | "pant" | "pee";

/** A tricolour beagle: white, tan, darker ears, nose and pads, collar; and its black saddle, blots of a middle and a reach (across, up, along). */
const COAT = { white: 0xe4e0d8, tan: 0x96623a, ear: 0x6b3820, nose: 0x1a1617, collar: 0x8f2f2a, black: 0x1f1d20 };
const SADDLE: Patches["blots"] = [[0, 0.62, -0.03, 0.4, 0.15, 0.17], [0, 0.66, 0.13, 0.4, 0.12, 0.16], [0, 0.56, -0.08, 0.4, 0.13, 0.09]];
const saddled = (p: THREE.Vector3) => p.y > 0.4 && p.y < 0.7 && p.z > -0.27 && p.z < 0.36;

const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};

/**
 * Hip height, and how far the shoulders are in front of the hips. Joints and pivots must match
 * blender/scripts/models/dog.py, which models the body in the pose set in the constructor.
 */
const HIP = 0.46;
const SPINE = 0.56;
/** Forelegs fold forward at the wrist. Of the hind legs these are thigh and gaskin, with the stifle in front; what hangs from the hock is the foot, and its paw bends on its own. */
const FORE: LegShape = { upper: 0.3, lower: 0.095, ankle: 0.06, toe: 0.05, bend: -1, slack: 0.01 };
const HIND: LegShape = { upper: 0.185, lower: 0.19, ankle: 0.135, toe: 0.02, bend: -1, low: 0.035 };
const LEG = { x: 0.082, y: -0.01, hock: 0.075 };

const BITE_SECONDS = 0.42;
const BARK_SECONDS = 0.26;
/** Against a post: when (s) it goes, the drops in the air at once, how long each falls (s), and from where to where (right, up, back). */
const PEE_FROM = 0.5, PEE_TO = 2.8, DROPS = 16, FALL = 0.26;
const PEE = { from: new THREE.Vector3(-0.05, 0.33, 0.17), to: new THREE.Vector3(-0.42, 0.01, 0.2) };

/**
 * Where each part wants to be. `drop`: hips below standing height; `pitch`: nose up; `front`, `hind`: how far
 * (m) the paws are in front of the shoulders and hips; `wide`: the hind paws, further apart.
 */
interface Pose {
  drop: number; pitch: number; roll: number;
  front: number; hind: number; wide: number;
  neck: number; head: number; turn: number; tail: number;
}
const STAND: Pose = { drop: 0, pitch: 0, roll: 0, front: 0, hind: 0, wide: 0, neck: 0, head: 0, turn: 0, tail: 0 };
/** Haunches on the ground, forelegs straight. */
const SAT: Partial<Pose> = { drop: 0.29, pitch: 0.55, front: 0.02 };
const POSES: Partial<Record<number, Partial<Pose>>> = {
  [DogMode.Sniff]: { pitch: -0.2, front: 0.05, neck: -1.35, head: 0.2, tail: -0.05 },
  [DogMode.Pee]: { roll: 0.12, neck: 0.1 },
  [DogMode.Sit]: { ...SAT, neck: -0.2, head: -0.1, tail: 0.95 },
  [DogMode.Scratch]: { ...SAT, roll: 0.14, neck: -0.45, head: -0.2, turn: 0.55, tail: 0.95 },
  [DogMode.Lie]: { drop: 0.315, front: 0.4, neck: -0.35, head: -0.05, tail: 1.5 },
  [DogMode.Stretch]: { pitch: -0.36, front: 0.33, neck: 0.4, head: 0.25, tail: -0.2 },
  [DogMode.Alert]: { drop: 0.03, pitch: -0.04, front: 0.03, hind: -0.05, neck: -0.35, head: 0.2, tail: -0.15 },
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** When each paw comes forward: diagonal pairs at a trot, hind and front pairs at a run. */
const offsets = (run: number) => [0.25, 0.75 - 0.42 * run, -0.25 - 0.1 * run, 0.25 - 0.52 * run];

/**
 * The farm dog: a tricolour beagle, one skin on a skeleton of groups (blender/scripts/models/dog.py), one
 * draw call. Drawn in the past between server snapshots, as remote players are; every motion is code, chosen
 * by the synced mode, and the bark and bite counters set off one of each.
 */
export class DogView {
  readonly root = new THREE.Group();
  onSound: ((sound: DogSound, x: number, y: number, z: number) => void) | null = null;
  onStep: ((x: number, y: number, z: number, running: boolean) => void) | null = null;
  /** What it leaves on the ground (the stream itself is drawn here). */
  onPee: ((x: number, z: number) => void) | null = null;

  private readonly body = pivot(0, HIP, SPINE / 2);
  private readonly ribs = pivot(0, 0.09, -0.33);
  private readonly neck = pivot(0, 0.13, -0.62);
  private readonly head = pivot(0, 0.195, -0.09);
  private readonly jaw = pivot(0, -0.04, -0.06);
  private readonly ears = [pivot(-0.08, 0.055, 0.012), pivot(0.08, 0.055, 0.012)];
  /** How the hanging ears swing (rad, and how fast). */
  private flap = 0;
  private flapV = 0;
  private lift = 0;
  private readonly tail = [pivot(0, 0.145, 0.14), pivot(0, 0.115, 0.058), pivot(0, 0.12, 0.01)] as const;
  /** Hind paws, left and right: flat on the ground while the hock comes up. */
  private readonly paws = [pivot(0, -0.099, -0.012), pivot(0, -0.099, -0.012)];
  /** Front left, front right, hind left, hind right. */
  private readonly legs: Legs;
  private readonly skin: THREE.SkinnedMesh;
  private readonly stream = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.008, 0), new THREE.MeshLambertMaterial({ color: 0xd9c877 }), DROPS);

  readonly track = new AnimalTrack();
  private readonly at: AnimalSnapshot = { t: 0, x: 0, y: 0, z: 0, heading: 0, mode: 0 };
  private mode: number = DogMode.Lie;
  private readonly pose: Pose = { ...STAND };
  private time = 0;
  private modeTime = 0;
  private speed = 0;
  private gait = 0;
  private travelled = 0;
  private noiseIn = 1;
  private barks = -1;
  private bites = -1;
  private barkT = BARK_SECONDS;
  private biteT = BITE_SECONDS;
  /** How far it is into each of these, 0..1, so that nothing jumps when it does something else. */
  private readonly into = { sniff: 0, calm: 0, down: 0, sat: 0, cock: 0, scratch: 0, wag: 0 };

  constructor(scene: THREE.Scene) {
    const color = (hex: number) => new THREE.Color(hex), legs: Leg[] = [];
    // The trunk turns about the hips, so it can sit and bow.
    const bones: Record<string, THREE.Object3D> = {
      body: this.body, ribs: this.ribs, neck: this.neck, head: this.head, jaw: this.jaw, tail: this.tail[0], tail2: this.tail[1], tail3: this.tail[2],
      "ear.l": this.ears[0]!, "ear.r": this.ears[1]!, "hindpaw.l": this.paws[0]!, "hindpaw.r": this.paws[1]!,
    };
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const leg = new Leg(front ? FORE : HIND, side * LEG.x, LEG.y, front ? -SPINE : 0), name = front ? "fore" : "hind", s = side < 0 ? "l" : "r";
      if (!front) leg.foot.add(this.paws[side < 0 ? 0 : 1]!);
      legs.push(leg);
      Object.assign(bones, { [`${name}.${s}`]: leg.hip, [`${name}shin.${s}`]: leg.knee, [`${name}foot.${s}`]: leg.foot });
    }
    this.legs = new Legs(legs);
    this.head.add(this.jaw, ...this.ears);
    this.neck.add(this.head);
    this.tail[0].add(this.tail[1]);
    this.tail[1].add(this.tail[2]);
    this.body.add(this.ribs, this.neck, this.tail[0], ...legs.map((l) => l.hip));
    this.root.add(this.body);
    this.root.name = "dog-view";
    // The pose the skin was modelled in: standing square, looking ahead.
    this.legs.update({ dt: 0, root: this.root, body: this.body, rest: legs.map((l, i) => [l.hip.position.x, i < 2 ? -SPINE / 2 : SPINE / 2 + LEG.hock]), stride: null, free: [null, null, null, null], slack: 1 });
    this.root.updateMatrixWorld(true);
    const bounds = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.2), tan = color(COAT.tan), black = color(COAT.black);
    const tints = { fabric: color(COAT.white), hay: tan, tile: color(COAT.ear), soil: color(COAT.nose), siding: color(COAT.collar) };
    const skin = skinnedModel("dog", { bones, bounds, tints, material: fleshMaterial({ tint: new THREE.Color(black.r / tan.r, black.g / tan.g, black.b / tan.b), blots: SADDLE }), patched: saddled });
    if (skin) this.root.add(skin);
    this.skin = skin ?? this.plain(legs, bounds);
    this.root.position.set(DOG.bed.x, 0, DOG.bed.z);
    this.legs.reset();
    // After the bake, which would take it for a part of the body.
    this.stream.name = "dog-stream";
    this.stream.visible = false;
    this.stream.frustumCulled = false;
    this.root.add(this.stream);
    this.root.visible = false;
    scene.add(this.root);
  }

  /** Its bundle didn't load: a dog of plain blocks on the same bones. */
  private plain(legs: readonly Leg[], bounds: THREE.Sphere): THREE.SkinnedMesh {
    const box = (to: THREE.Object3D, hex: number, w: number, h: number, d: number, x = 0, y = 0, z = 0) => to.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), new THREE.MeshLambertMaterial({ color: hex })));
    box(this.body, COAT.black, 0.22, 0.2, 0.74, 0, 0.08, -SPINE / 2);
    box(this.body, COAT.white, 0.2, 0.1, 0.72, 0, -0.04, -SPINE / 2);
    box(this.neck, COAT.tan, 0.16, 0.24, 0.16, 0, 0.08, -0.03);
    box(this.head, COAT.tan, 0.17, 0.15, 0.2, 0, 0.03);
    box(this.head, COAT.white, 0.1, 0.08, 0.14, 0, -0.01, -0.16);
    box(this.head, COAT.nose, 0.05, 0.035, 0.03, 0, 0.012, -0.24);
    box(this.jaw, COAT.white, 0.07, 0.03, 0.14, 0, -0.01, -0.07);
    this.ears.forEach((e) => box(e, COAT.ear, 0.02, 0.18, 0.09, 0, -0.08));
    this.tail.forEach((t, i) => box(t, i ? COAT.white : COAT.ear, 0.05, 0.13, 0.05, 0, 0.06));
    legs.forEach((l, i) => {
      box(l.hip, i < 2 ? COAT.white : COAT.tan, 0.08, l.shape.upper, 0.09, 0, -l.shape.upper / 2);
      box(l.knee, COAT.white, 0.06, l.shape.lower, 0.06, 0, -l.shape.lower / 2);
      box(l.foot, COAT.white, 0.07, l.shape.ankle, 0.09, 0, -l.shape.ankle / 2, -0.02);
    });
    return bakeSkinned(this.root, new THREE.MeshLambertMaterial({ vertexColors: true }), bounds);
  }

  setCastShadow(on: boolean): void {
    this.skin.castShadow = on;
  }

  /** The server isn't telling us where it is (far from the hunter, behind walls). */
  setAbsent(): void {
    this.track.clear();
    this.stream.visible = false;
    this.barks = this.bites = -1;
    this.root.visible = false;
    this.legs.reset();
  }

  push(t: number, d: NetDog): void {
    this.track.push(t, d);
    // Counters, not events: the first value after it comes into view isn't a bark.
    if (this.barks >= 0 && d.barks !== this.barks) { this.barkT = 0; this.sound("bark"); }
    if (this.bites >= 0 && d.bites !== this.bites) { this.biteT = 0; this.sound("bite"); }
    this.barks = d.barks;
    this.bites = d.bites;
  }

  /** Places and poses it as it was at `renderTime` (server ms). */
  update(renderTime: number, dt: number): void {
    const a = this.at;
    if (!this.track.sample(renderTime, a)) return;
    const { x, z, mode } = a;
    const p = this.root.position;
    const moved = this.root.visible ? Math.hypot(x - p.x, z - p.z) : 0;
    this.root.visible = true;
    // Back at its kennel for a new round: that isn't a step.
    const stepped = moved < 1 ? moved : 0;
    if (moved >= 1) this.legs.reset();
    p.set(x, a.y, z);
    this.root.rotation.y = a.heading;
    if (mode !== this.mode) {
      // It gave up: a whine.
      if (this.mode !== DogMode.Walk && mode === DogMode.Return) this.sound("whine");
      this.mode = mode;
      this.modeTime = 0;
      this.noiseIn = mode === DogMode.Sniff || mode === DogMode.Pee ? 0.4 : mode === DogMode.Alert ? 0 : 1;
    }
    if (dt <= 0) return;
    this.time += dt;
    this.modeTime += dt;
    this.speed += (stepped / dt - this.speed) * Math.min(1, dt * 10);
    this.travelled += stepped;
    const running = this.speed > 3;
    if (this.travelled > (running ? 1.1 : 0.45)) { this.travelled = 0; this.onStep?.(p.x, p.y, p.z, running); }
    this.noises(dt);
    this.animate(dt, stepped);
    this.pee();
  }

  /** A thin stream in an arc: drops spaced evenly along it, each on its way down. */
  private pee(): void {
    const since = this.modeTime - PEE_FROM, on = this.mode === DogMode.Pee && since > 0 && this.modeTime < PEE_TO + FALL;
    this.stream.visible = on;
    if (!on) return;
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3(), turn = new THREE.Quaternion(), way = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < DROPS; i++) {
      const k = (since / FALL + i / DROPS) % 1, left = since - k * FALL;
      // Not before the first one left, nor after the last.
      const there = left >= 0 && left < PEE_TO - PEE_FROM;
      at.lerpVectors(PEE.from, PEE.to, k);
      at.y = PEE.from.y + (PEE.to.y - PEE.from.y) * (0.25 * k + 0.75 * k * k);
      way.subVectors(PEE.to, PEE.from).setY((PEE.to.y - PEE.from.y) * (0.25 + 1.5 * k)).normalize();
      const s = there ? 1 : 0;
      this.stream.setMatrixAt(i, m.compose(at, turn.setFromUnitVectors(up, way), size.set(s, s * 1.9, s)));
    }
    this.stream.instanceMatrix.needsUpdate = true;
  }

  private sound(s: DogSound): void {
    const p = this.root.position;
    this.onSound?.(s, p.x, p.y + 0.6, p.z);
  }

  private noises(dt: number): void {
    this.noiseIn -= dt;
    if (this.mode === DogMode.Pee && this.modeTime > PEE_FROM && this.modeTime < PEE_TO) {
      // From between the hind legs, to its left.
      const h = this.root.rotation.y, p = this.root.position;
      const at = (side: number, back: number) => [p.x - Math.cos(h) * side + Math.sin(h) * back, p.z + Math.sin(h) * side + Math.cos(h) * back] as const;
      if (this.modeTime - dt <= 1.2 && this.modeTime > 1.2) { const [x, z] = at(0.42, 0.2); this.onPee?.(x, z); }
    }
    if (this.noiseIn > 0) return;
    const again = { [DogMode.Sniff]: 1.9, [DogMode.Alert]: 1.5, [DogMode.Chase]: 2.4, [DogMode.Return]: 3.2, [DogMode.Pee]: 99 } as Record<number, number>;
    this.noiseIn = (again[this.mode] ?? 6) * (0.85 + Math.random() * 0.3);
    if (this.mode === DogMode.Sniff) this.sound("sniff");
    else if (this.mode === DogMode.Pee) this.sound("pee");
    else if (this.mode === DogMode.Alert || this.mode === DogMode.Chase) this.sound("growl");
    else if (this.mode === DogMode.Return || (this.mode === DogMode.Lie && this.modeTime < 8)) this.sound("pant");
  }

  private animate(dt: number, moved: number): void {
    const t = this.time, m = this.mode;
    const go = Math.min(1, this.speed / 1.1), run = clamp01((this.speed - 2.4) / 2);
    const want: Pose = { ...STAND, ...(go < 0.4 || m === DogMode.Sniff ? POSES[m] : undefined) };
    if (m === DogMode.Walk) { want.neck = -0.12; want.head = 0.05; }
    if (m === DogMode.Return) { want.neck = -0.45; want.head = 0.15; want.tail = 0.85; }
    if (m === DogMode.Chase) { want.neck = -0.45; want.head = 0.35; want.tail = 0.7; }
    // It lets itself down gently, and is up at once.
    const near = (k: number) => Math.min(1, dt * k), k = near(9), q = this.pose, resting = m === DogMode.Lie || m === DogMode.Sit || m === DogMode.Scratch;
    for (const key of Object.keys(q) as Array<keyof Pose>) q[key] += (want[key] - q[key]) * (resting ? near(4.5) : k);
    const into = this.into, lead = (key: keyof typeof into, to: number, rate: number) => (into[key] += (to - into[key]) * near(rate));
    const sniff = lead("sniff", m === DogMode.Sniff ? 1 : 0, 7), calm = lead("calm", m === DogMode.Sit || m === DogMode.Lie || m === DogMode.Walk ? 1 : 0, 4);
    const sat = lead("sat", (m === DogMode.Sit || m === DogMode.Scratch) && go < 0.4 ? clamp01(q.drop / 0.2) : 0, 14);
    const down = lead("down", m === DogMode.Lie && go < 0.4 && q.drop > 0.24 ? 1 : 0, m === DogMode.Lie ? 6 : 12);
    const cock = lead("cock", m === DogMode.Pee && go < 0.4 && this.modeTime > 0.15 && this.modeTime < 2.85 ? 1 : 0, 8), scratch = lead("scratch", m === DogMode.Scratch && go < 0.4 && q.drop > 0.2 ? 1 : 0, 7);

    // A trot moves diagonal legs together; a gallop front and hind pairs, with the back flexing.
    const stride = (0.55 + 0.45 * go) * (0.74 + 0.12 * clamp01((this.speed - 1.3) / 0.9) + 1.1 * run), ground = 0.5 - 0.08 * clamp01((this.speed - 1.3) / 0.9) - 0.22 * run;
    this.gait += moved / stride;
    const g = this.gait * Math.PI * 2;
    const bound = -run * Math.sin(g);
    const stillness = 1 - go;
    const breath = Math.sin(t * (m === DogMode.Lie ? 1.9 : 3.1)) * stillness;
    const bark = this.barkT < BARK_SECONDS ? Math.sin((this.barkT / BARK_SECONDS) * Math.PI) : 0;
    const bite = this.biteT < BITE_SECONDS ? this.biteT / BITE_SECONDS : 1;
    const lunge = bite < 1 ? Math.sin(Math.min(1, bite * 1.6) * Math.PI) : 0;
    this.barkT += dt;
    this.biteT += dt;

    // Scratching: bursts of a few seconds, and the whole dog shakes with it.
    const itch = scratch * burst(Math.sin(t * 2.2) + 1, 0.5), beat = Math.sin(t * 34);
    const pitch = q.pitch + bound * 0.13 + lunge * 0.16;
    // Moving it carries itself a little lower, so the legs reach.
    const carry = go * (1 - run) * (-0.03 + 0.012 * Math.cos(g * 2)) + run * (-0.045 + 0.045 * (1 - Math.cos(g)));
    this.body.position.set(0, HIP - Math.max(q.drop, 0.32 * down) + carry + breath * 0.004 + lunge * 0.05 + itch * beat * 0.004, SPINE / 2 - lunge * 0.34);
    // The hips swing from side to side as it trots, the shoulders the other way.
    const sway = Math.sin(g) * go * (1 - run);
    this.body.rotation.set(pitch, sway * 0.05, q.roll + Math.cos(g) * 0.025 * go * (1 - run) + itch * beat * 0.012);
    const free: Array<FreeLeg | null> = this.legs.all.map((_, i) => {
      // Lying: the forearms along the ground, the hind legs folded beside it, hocks down.
      if (down > 0.01) return i < 2 ? { weight: down, upper: 1.25, lower: 1.5, foot: 0, splay: 0 } : { weight: down, upper: 1.62, lower: -1.12, foot: 1.42, splay: i === 2 ? -0.32 : 0.32 };
      // One hind leg out: cocked against a post, or drumming at an ear.
      if (i === 2 && cock > 0.01) return { weight: cock, upper: 0.35, lower: -0.5, foot: -0.7, splay: -1.15 };
      if (i === 2 && scratch > 0.01) return { weight: scratch, upper: 1.9 + itch * beat * 0.16, lower: 2.45 + itch * beat * 0.62, foot: 1.8 + itch * beat * 0.9, splay: -0.42 };
      // Sitting: on its hocks, stifles up beside the belly.
      if (i > 1 && sat > 0.01) return { weight: sat, upper: 1.72, lower: -0.62, foot: 1.42, splay: i === 2 ? -0.3 : 0.3 };
      return null;
    });
    this.legs.update({
      dt, root: this.root, body: this.body, free, slack: 0.035,
      stride: moved > 0 && this.speed > 0.12 ? { turns: this.gait, ground, reach: (stride * ground) / 2, lift: 0.055 + 0.06 * run, offsets: offsets(run) } : null,
      // A bite throws the body forward over its feet.
      rest: this.legs.all.map((l, i) => { const p = under(l, this.body, i < 2 ? q.front : q.hind - (moved > 0 ? 0.045 : LEG.hock), i < 2 ? 0 : (i === 2 ? -1 : 1) * q.wide); p[1] += lunge * 0.34; return p; }),
    });

    // Head: sniffing about, looking round, panting; thrown up by a bark, forward by a bite.
    this.neck.rotation.x = q.neck - pitch * 0.7 + sniff * Math.sin(t * 9) * 0.04 + bark * 0.22 - lunge * 0.35;
    this.neck.rotation.y = -sway * 0.06 + q.turn + sniff * Math.sin(t * 1.3) * 0.5 + calm * Math.sin(t * 0.55) * Math.sin(t * 0.23) * 0.7;
    this.head.rotation.x = q.head + bark * 0.25 + lunge * 0.35 + breath * 0.02;
    this.head.rotation.z = calm * stillness * Math.max(0, Math.sin(t * 0.4) - 0.8) * 1.4;
    const panting = m === DogMode.Return || m === DogMode.Lie || m === DogMode.Sit ? 0.16 + 0.07 * Math.sin(t * 17) : 0;
    const snarl = m === DogMode.Alert || m === DogMode.Chase ? 0.14 + 0.03 * Math.sin(t * 40) : 0;
    const snap = bite < 1 ? (bite < 0.35 ? 0.75 : 0.75 * Math.max(0, 1 - (bite - 0.35) * 8)) : 0;
    this.jaw.rotation.x += (-Math.max(panting, snarl, bark * 0.6, snap) - this.jaw.rotation.x) * near(snap > 0 || bark > 0 ? 40 : 14);
    // Paws stay flat while the hock comes up; in the air they hang.
    this.paws.forEach((p, i) => {
      const l = this.legs.all[i + 2]!, tip = pitch + l.hip.rotation.x + l.knee.rotation.x + l.foot.rotation.x, off = Math.min(1, l.y * 14 + Math.max(cock * (i ? 0 : 1), scratch * (i ? 0 : 1)));
      p.rotation.x = -tip * (1 - off) - 0.45 * off;
    });
    // The chest fills with each breath, and at a run the back gathers and stretches.
    const heave = breath * 0.018 + (panting > 0 ? Math.sin(t * 17) * 0.006 : 0);
    this.ribs.scale.set(1 + heave, 1 + heave * 0.6, 1);
    this.ribs.position.y = 0.09 + 0.022 * run * Math.sin(g + 0.8);
    // The ears hang, and swing after every movement of the head; laid back at someone; shaken when it scratches.
    const lean = pitch + this.neck.rotation.x + this.head.rotation.x, h = Math.min(dt, 0.04);
    const hang = -lean * 0.85 + (m === DogMode.Alert || m === DogMode.Chase ? -0.45 : 0) - 0.35 * run;
    this.flapV += ((hang - this.flap) * 130 - this.flapV * 8) * h - (lean - this.lean) * 6;
    this.lean = lean;
    this.flap = Math.max(-1.1, Math.min(1.3, this.flap + this.flapV * h));
    const bounce = Math.abs(Math.sin(g)) * go;
    this.lift += ((bounce * (0.16 + 0.35 * run) + Math.min(0.5, Math.abs(this.flapV) * 0.05) + bark * 0.4) - this.lift) * near(12);
    this.ears.forEach((e, i) => {
      const twitch = burst(Math.sin(t * 0.7 + i * 2.3), 0.95) * Math.sin(t * 28) * 0.2, shake = itch * Math.sin(t * 34 + i) * 0.35;
      e.rotation.set(this.flap, 0, (i ? 1 : -1) * Math.max(0, this.lift + twitch + shake));
    });
    // Tail: carried up, wagging from the root with the tip behind it.
    const wag = lead("wag", m === DogMode.Alert ? 0.03 : m === DogMode.Chase ? 0.08 : m === DogMode.Return ? 0.15 : m === DogMode.Sniff ? 0.45 : 0.32, 6);
    const beatT = t * (m === DogMode.Sniff ? 12 : 8), low = clamp01(q.tail - 0.7) * down;
    this.tail[0].rotation.set(q.tail, 0, Math.sin(beatT) * wag);
    this.tail[1].rotation.set(q.tail * 0.1 + 0.15 * low + run * 0.12 * Math.sin(g * 2), 0, Math.sin(beatT - 0.7) * wag * 0.7);
    this.tail[2].rotation.set(-0.12 * q.tail + 0.2 * low + run * 0.16 * Math.sin(g * 2 - 0.8), 0, Math.sin(beatT - 1.4) * wag * 0.8);
  }
  private lean = 0;

  debug(): { visible: boolean; x: number; z: number; heading: number; mode: number; speed: number } {
    const p = this.root.position;
    return { visible: this.root.visible, x: p.x, z: p.z, heading: this.root.rotation.y, mode: this.mode, speed: this.speed };
  }

  dispose(): void {
    this.skin.geometry.dispose();
    this.stream.geometry.dispose();
    (this.stream.material as THREE.Material).dispose();
    this.stream.dispose();
    (this.skin.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}
