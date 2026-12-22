import * as THREE from "three";
import { DOG, DogMode, type NetDog } from "@niddynight/shared";
import { bakeSkinned } from "../player/bakeSkinned.js";
import { eyes, neckBind, part } from "../player/figure.js";
import { burst, Leg, Legs, under, type FreeLeg, type LegShape } from "./gait.js";
import { AnimalTrack, type AnimalSnapshot } from "./AnimalTrack.js";

export type DogSound = "bark" | "growl" | "bite" | "sniff" | "whine" | "pant" | "pee";

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const BLACK = lambert(0x24262b);
const SOOT = lambert(0x3b3e45);
const GREY = lambert(0x70757e);
const PALE = lambert(0xc3c7cd);
const WHITE = lambert(0xe9ebee);
const NOSE = lambert(0x0e0e10);
const TONGUE = lambert(0xb5575f);
const COLLAR = lambert(0x8f2f2a);
/** Unlit, so they catch what light there is: pale blue husky eyes. */
const EYE = 0x9fd4f2, PUPIL = 0x0a0c10;

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};

/** Hip height, upper and lower leg length, and how far the shoulders are in front of the hips. */
const HIP = 0.46;
const BONE = 0.23;
const SPINE = 0.56;
/** Every leg folds forward at its middle joint; the paws lie flat. */
const LEG: LegShape = { upper: BONE, lower: 0.18, ankle: 0.05, toe: 0.05, bend: -1 };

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
const SAT: Partial<Pose> = { drop: 0.29, pitch: 0.55, front: 0.02, hind: 0.13, wide: 0.035 };
const POSES: Partial<Record<number, Partial<Pose>>> = {
  [DogMode.Sniff]: { pitch: -0.2, front: 0.04, neck: -1.5, head: 0.35 },
  [DogMode.Pee]: { roll: 0.12, neck: 0.1 },
  [DogMode.Sit]: { ...SAT, neck: -0.25, head: -0.1, tail: 0.85 },
  [DogMode.Scratch]: { ...SAT, roll: 0.14, neck: -0.5, head: -0.2, turn: 0.55, tail: 0.85 },
  [DogMode.Lie]: { drop: 0.325, front: 0.4, hind: 0.05, wide: 0.03, neck: -0.35, head: -0.05, tail: 0.7 },
  [DogMode.Stretch]: { pitch: -0.36, front: 0.33, neck: 0.4, head: 0.25, tail: -0.3 },
  [DogMode.Alert]: { drop: 0.035, pitch: -0.04, front: 0.03, hind: -0.05, neck: -0.35, head: 0.2, tail: -0.4 },
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** When each paw comes forward: diagonal pairs at a trot, hind and front pairs at a run. */
const offsets = (run: number) => [0.25, 0.75 - 0.42 * run, -0.25 - 0.1 * run, 0.25 - 0.52 * run];

/**
 * The farm dog: a husky (black back and mask, pale belly and legs, blue eyes, curled tail
 * with a white tip) of modelled parts on pivots like the people are, in one draw call plus its eyes. Drawn in
 * the past between server snapshots, as remote players are; every motion is code, chosen by the
 * synced mode, and the bark and bite counters set off one of each.
 */
export class DogView {
  readonly root = new THREE.Group();
  onSound: ((sound: DogSound, x: number, y: number, z: number) => void) | null = null;
  onStep: ((x: number, y: number, z: number, running: boolean) => void) | null = null;
  /** What it leaves on the ground (the stream itself is drawn here). `puddle` is always true. */
  onPee: ((x: number, y: number, z: number, puddle: boolean) => void) | null = null;

  private readonly body: THREE.Group;
  private readonly neck: THREE.Group;
  private readonly head: THREE.Group;
  private readonly jaw: THREE.Group;
  private readonly ears: THREE.Group[] = [];
  private readonly tail: THREE.Group;
  private readonly tailTip: THREE.Group;
  /** Front left, front right, hind left, hind right. */
  private readonly legs: Legs;
  private readonly skin: THREE.SkinnedMesh;
  private readonly stream = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.008, 0), new THREE.MeshLambertMaterial({ color: 0xd9c877 }), DROPS);
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });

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
  private readonly into = { sniff: 0, calm: 0, down: 0, cock: 0, scratch: 0, wag: 0 };

  constructor(scene: THREE.Scene) {
    // The trunk turns about the hips, so it can sit and bow. Everything below is placed from there.
    const f = -SPINE; // the shoulders
    const trunk = part("dog.trunk", () => [
      mesh(box(0.3, 0.2, 0.78, 0, 0.1, f / 2), BLACK),
      mesh(box(0.27, 0.12, 0.76, 0, -0.05, f / 2), PALE),
      mesh(box(0.31, 0.05, 0.6, 0, 0.0, f / 2 + 0.06), SOOT), // where the black fades out
      mesh(box(0.35, 0.28, 0.3, 0, 0.07, f + 0.01), BLACK), // ruff
      mesh(box(0.28, 0.24, 0.05, 0, 0.0, f - 0.16), PALE), // chest
      mesh(box(0.33, 0.24, 0.22, 0, 0.04, 0.02), BLACK), // haunches
    ]);
    // Head (the face is -z): black skull, pale cheeks and brows, dark bridge on a pale muzzle.
    this.jaw = pivot(0, -0.045, -0.13, ...part("dog.jaw", () => [mesh(box(0.11, 0.035, 0.17, 0, -0.015, -0.085), PALE), mesh(box(0.07, 0.015, 0.14, 0, 0.008, -0.085), TONGUE)]));
    const ear = (side: number) => {
      const e = pivot(side * 0.085, 0.13, 0.02, ...part("dog.ear", () => [
        mesh(box(0.085, 0.07, 0.05, 0, 0.03), BLACK), mesh(box(0.055, 0.06, 0.05, 0, 0.09), BLACK), mesh(box(0.05, 0.08, 0.01, 0, 0.045, -0.028), GREY)], { mirror: side < 0 }));
      this.ears.push(e);
      return e;
    };
    // Almond eyes, slanting up and out, each with a dark pupil.
    const eye = (side: number): Array<[THREE.BufferGeometry, number]> => [[0.032, 0.022, 0.012, 0, EYE], [0.011, 0.02, 0.012, -0.004, PUPIL]]
      .map(([w, h, d, z, color]) => [new THREE.OctahedronGeometry(1, 1).scale(w!, h!, d!).rotateZ(side * 0.3).rotateY(-side * 0.45).translate(side * 0.066, 0.058, -0.124 + z!), color!]);
    this.head = pivot(0, 0.2, -0.1, ...part("dog.head", () => [
      mesh(box(0.27, 0.16, 0.25, 0, 0.07, 0), BLACK),
      mesh(box(0.275, 0.1, 0.2, 0, -0.03, -0.01), PALE),
      mesh(box(0.06, 0.035, 0.012, -0.07, 0.09, -0.128), WHITE), mesh(box(0.06, 0.035, 0.012, 0.07, 0.09, -0.128), WHITE),
      mesh(box(0.13, 0.05, 0.18, 0, 0.015, -0.2), SOOT), mesh(box(0.135, 0.045, 0.175, 0, -0.025, -0.2), PALE),
      mesh(box(0.06, 0.04, 0.02, 0, 0.025, -0.297), NOSE),
    ]), eyes([...eye(-1), ...eye(1)]), ear(-1), ear(1), this.jaw);
    this.body = pivot(0, HIP, SPINE / 2, ...trunk);
    this.neck = pivot(0, 0.13, f - 0.06, this.head);
    this.neck.add(...part("dog.neck", () => [
      mesh(box(0.22, 0.24, 0.2, 0, 0.08, -0.03), BLACK), mesh(box(0.18, 0.2, 0.06, 0, 0.05, -0.13), PALE), mesh(box(0.24, 0.045, 0.23, 0, 0.05, -0.035), COLLAR)],
      { bind: neckBind(this.neck, this.body, "up", 0.07) }));
    // Tail: up from the rump, curling forward over the back to a white tip.
    this.tailTip = pivot(0, 0.2, 0);
    this.tail = pivot(0, 0.17, 0.12, this.tailTip);
    // Both halves bend together where they meet.
    this.tailTip.add(...part("dog.tailtip", () => [mesh(box(0.1, 0.1, 0.17, 0, 0.03, -0.06), BLACK), mesh(box(0.085, 0.085, 0.1, 0, 0.01, -0.17), WHITE)], { bind: neckBind(this.tailTip, this.tail, "up", 0.05) }));
    this.tail.add(...part("dog.tail", () => [mesh(box(0.1, 0.22, 0.1, 0, 0.1), BLACK), mesh(box(0.06, 0.18, 0.02, 0, 0.1, -0.055), PALE)],
      { bind: (p, add) => { const k = clamp01(0.5 + (p.y - 0.2) / 0.1); if (k > 0) add(this.tailTip, k); add(this.tail, 1 - k); } }));
    const legs: Leg[] = [];
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const mirror = side < 0, leg = new Leg(LEG, side * 0.1, front ? -0.005 : -0.012, front ? f : 0);
      leg.knee.add(...part("dog.shin", () => [mesh(box(0.08, BONE, 0.085, 0, -BONE / 2), WHITE), mesh(box(0.095, 0.05, 0.13, 0, -BONE + 0.025, -0.02), PALE)], { mirror, bind: leg.bindLower(null, 0.015) }));
      leg.hip.add(...part(front ? "dog.foreleg" : "dog.hindleg", () => [mesh(front ? box(0.1, BONE, 0.11, 0, -BONE / 2) : box(0.11, BONE + 0.04, 0.16, 0, -BONE / 2 + 0.03, 0), front ? PALE : GREY)], { mirror }));
      legs.push(leg);
    }
    this.legs = new Legs(legs);
    this.body.add(this.neck, this.tail, ...legs.map((l) => l.hip));
    this.root.add(this.body);
    this.root.name = "dog-view";
    this.root.position.set(DOG.bed.x, 0, DOG.bed.z);
    this.skin = bakeSkinned(this.root, this.material, new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.2));
    // After the bake, which would take it for a part of the body.
    this.stream.name = "dog-stream";
    this.stream.visible = false;
    this.stream.frustumCulled = false;
    this.root.add(this.stream);
    this.root.visible = false;
    scene.add(this.root);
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
      if (this.modeTime - dt <= 1.2 && this.modeTime > 1.2) { const [x, z] = at(0.42, 0.2); this.onPee?.(x, p.y, z, true); }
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
    if (m === DogMode.Return) { want.neck = -0.45; want.head = 0.15; want.tail = -0.5; }
    if (m === DogMode.Chase) { want.neck = -0.45; want.head = 0.35; want.tail = -0.9; }
    // It lets itself down gently, and is up at once.
    const near = (k: number) => Math.min(1, dt * k), k = near(9), q = this.pose, resting = m === DogMode.Lie || m === DogMode.Sit || m === DogMode.Scratch;
    for (const key of Object.keys(q) as Array<keyof Pose>) q[key] += (want[key] - q[key]) * (resting ? near(4.5) : k);
    const into = this.into, lead = (key: keyof typeof into, to: number, rate: number) => (into[key] += (to - into[key]) * near(rate));
    const sniff = lead("sniff", m === DogMode.Sniff ? 1 : 0, 7), calm = lead("calm", m === DogMode.Sit || m === DogMode.Lie || m === DogMode.Walk ? 1 : 0, 4);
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
      // Lying: the forearms along the ground, the hind legs folded beside it.
      if (down > 0.01) return i < 2 ? { weight: down, upper: 1.25, lower: 1.5, foot: 0, splay: 0 } : { weight: down, upper: 1.36, lower: -1.38, foot: 0, splay: i === 2 ? -0.25 : 0.25 };
      // One hind leg out: cocked against a post, or drumming at an ear.
      if (i === 2 && cock > 0.01) return { weight: cock, upper: 0.35, lower: -0.5, foot: -0.7, splay: -1.15 };
      if (i === 2 && scratch > 0.01) return { weight: scratch, upper: 1.9 + itch * beat * 0.16, lower: 2.45 + itch * beat * 0.62, foot: 1.8 + itch * beat * 0.9, splay: -0.42 };
      return null;
    });
    this.legs.update({
      dt, root: this.root, body: this.body, free, slack: 0.035,
      stride: moved > 0 && this.speed > 0.12 ? { turns: this.gait, ground, reach: (stride * ground) / 2, lift: 0.055 + 0.06 * run, offsets: offsets(run) } : null,
      // A bite throws the body forward over its feet.
      rest: this.legs.all.map((l, i) => { const p = under(l, this.body, i < 2 ? q.front : q.hind, i < 2 ? 0 : (i === 2 ? -1 : 1) * q.wide); p[1] += lunge * 0.34; return p; }),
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
    const back = m === DogMode.Alert || m === DogMode.Chase ? 0.7 : 0;
    this.ears.forEach((e, i) => {
      // Flat back at someone; otherwise up, bobbing with the trot, with a twitch now and then.
      const twitch = burst(Math.sin(t * 0.7 + i * 2.3), 0.95) * Math.sin(t * 28) * 0.3;
      e.rotation.x += (back + twitch + Math.abs(Math.sin(g)) * 0.12 * go * (1 - run) - e.rotation.x) * k;
      e.rotation.z += ((i ? -1 : 1) * back * 0.35 - e.rotation.z) * k;
    });
    const wag = lead("wag", m === DogMode.Alert || m === DogMode.Chase ? 0 : m === DogMode.Return ? 0.15 : 0.35, 6);
    this.tail.rotation.set(-q.tail * -0.9, 0, Math.sin(t * 8) * wag);
    this.tailTip.rotation.set(Math.max(0, -q.tail) * 0.8, 0, Math.sin(t * 8 - 0.9) * wag * 0.7);
  }

  debug(): { visible: boolean; x: number; z: number; heading: number; mode: number; speed: number } {
    const p = this.root.position;
    return { visible: this.root.visible, x: p.x, z: p.z, heading: this.root.rotation.y, mode: this.mode, speed: this.speed };
  }

  dispose(): void {
    this.skin.geometry.dispose();
    this.stream.geometry.dispose();
    (this.stream.material as THREE.Material).dispose();
    this.stream.dispose();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
