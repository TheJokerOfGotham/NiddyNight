import * as THREE from "three";
import { COWS, CowMode, type CowCoat, type NetCow } from "@niddynight/shared";
import { bakeSkinned } from "../player/bakeSkinned.js";
import { eyes, neckBind, part, patched } from "../player/figure.js";
import { burst, Leg, Legs, type FreeLeg, type LegShape } from "./gait.js";

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};
const PINK = lambert(0xd99a92), TEAT = lambert(0xc47f78), NOSTRIL = lambert(0x6d3f3c), HORN = lambert(0xd8cbb0), HOOF = lambert(0x2a2422), HAY = lambert(0xb09a4e);
const EYE = 0x0c0a0a;

interface Coat { base: THREE.MeshLambertMaterial; patch: THREE.MeshLambertMaterial | null; head: THREE.MeshLambertMaterial; blaze: THREE.MeshLambertMaterial | null; muzzle: THREE.MeshLambertMaterial; sock: THREE.MeshLambertMaterial; tuft: THREE.MeshLambertMaterial }
const WHITE = lambert(0xe4dfd5), BLACK = lambert(0x1d1b1e), BROWN = lambert(0x74401f), DARK = lambert(0x4d2a15), CREAM = lambert(0xd3b98c), TAN = lambert(0xb3925f), RUST = lambert(0x8d4724);
const COATS: Record<CowCoat, Coat> = {
  holstein: { base: WHITE, patch: BLACK, head: BLACK, blaze: WHITE, muzzle: PINK, sock: WHITE, tuft: BLACK },
  brown: { base: BROWN, patch: null, head: DARK, blaze: null, muzzle: PINK, sock: DARK, tuft: DARK },
  black: { base: BLACK, patch: null, head: BLACK, blaze: null, muzzle: lambert(0x4a3d40), sock: BLACK, tuft: BLACK },
  cream: { base: CREAM, patch: null, head: CREAM, blaze: null, muzzle: PINK, sock: TAN, tuft: TAN },
  brownWhite: { base: WHITE, patch: RUST, head: RUST, blaze: WHITE, muzzle: PINK, sock: WHITE, tuft: RUST },
};
/** The same on the modelled body: rounded blots, each a middle and its reach (across, up, along), with a wavering edge. */
const BLOTS: Record<"holstein" | "brownWhite", Array<[number, number, number, number, number, number]>> = {
  holstein: [[-0.26, 1.28, -0.42, 0.42, 0.34, 0.27], [0.34, 1.08, -0.4, 0.2, 0.3, 0.2], [0.05, 1.42, 0.42, 0.46, 0.3, 0.26], [-0.36, 0.98, 0.12, 0.16, 0.2, 0.19], [0.36, 1.12, 0.8, 0.2, 0.3, 0.2], [0.36, 0.92, 0.08, 0.13, 0.15, 0.14], [-0.34, 1.12, 0.74, 0.18, 0.24, 0.17]],
  brownWhite: [[0.02, 1.36, -0.16, 0.6, 0.44, 0.5], [0.22, 1.25, 0.74, 0.32, 0.36, 0.22], [-0.3, 1.1, 0.68, 0.22, 0.32, 0.17], [-0.36, 0.9, -0.2, 0.16, 0.2, 0.3]],
};
const blots = (coat: "holstein" | "brownWhite") => (p: THREE.Vector3): number => {
  // Never on the udder.
  if (p.y < 0.7 && p.z > 0.2) return 1;
  const waver = 0.09 * Math.sin(p.z * 13 + p.y * 8) + 0.05 * Math.sin(p.y * 17 - p.z * 9);
  return Math.min(...BLOTS[coat].map(([x, y, z, a, b, c]) => Math.hypot((p.x - x) / a, (p.y - y) / b, (p.z - z) / c))) - 1 + waver;
};
/** Patches of the plain shapes: which side (-1, 1; 0: over the back), along the body, up, and size along and up. */
const PATCHES: Record<"holstein" | "brownWhite", Array<[number, number, number, number, number]>> = {
  holstein: [[0, -0.42, 0, 0.34, 0], [0, 0.42, 0, 0.42, 0], [-1, -0.42, 1.2, 0.42, 0.3], [1, -0.4, 1.16, 0.36, 0.38], [-1, 0.1, 1.02, 0.3, 0.3], [1, 0.44, 1.17, 0.5, 0.36], [-1, 0.55, 1.2, 0.4, 0.3], [1, 0.03, 0.96, 0.22, 0.2]],
  brownWhite: [[0, -0.15, 0, 0.7, 0], [0, 0.66, 0, 0.3, 0], [-1, -0.2, 1.14, 0.75, 0.42], [1, -0.24, 1.18, 0.62, 0.34], [1, 0.6, 1.14, 0.36, 0.42], [-1, 0.64, 1.1, 0.3, 0.3]],
};

/** Hip height and half a leg; the body sinks this far to lie down. */
const HIP = 0.7;
const BONE = 0.35;
const LIE = 0.59;
const FORE: LegShape = { upper: BONE, lower: 0.26, ankle: 0.09, toe: 0.07, bend: -1 };
const HIND: LegShape = { ...FORE, bend: 1 };
const MOO_SECONDS = 1.7;

interface Pose { neck: number; head: number }
const POSES: Record<number, Pose> = {
  [CowMode.Stand]: { neck: 0.3, head: -0.75 },
  [CowMode.Chew]: { neck: 0.2, head: -0.6 },
  [CowMode.Eat]: { neck: -0.82, head: 0 },
  [CowMode.Lie]: { neck: 0.4, head: -0.8 },
  [CowMode.Restless]: { neck: 0.7, head: -0.75 },
};

/**
 * One of the dairy barn's cows: modelled parts on pivots like the people and the other animals, one draw call
 * plus its eyes. It never leaves its stall, so it is always drawn; out of earshot, where the server
 * says nothing about it, it just stands and chews.
 */
export class CowView {
  readonly root = new THREE.Group();
  onMoo: ((x: number, y: number, z: number) => void) | null = null;
  mode: number = CowMode.Stand;
  private readonly body: THREE.Group;
  private readonly neck: THREE.Group;
  private readonly head: THREE.Group;
  private readonly jaw: THREE.Group;
  private readonly ears: THREE.Group[] = [];
  private readonly tail: THREE.Group;
  private readonly tailEnd: THREE.Group;
  private readonly legs: Legs;
  private readonly places: Array<[number, number]>;
  private readonly hay: THREE.Mesh;
  private readonly skin: THREE.SkinnedMesh;
  private readonly pose: Pose = { ...POSES[CowMode.Stand]! };
  private time: number;
  private moos = -1;
  private mooT = MOO_SECONDS;
  private uneasy = 0;
  private hayK = 0;
  private eating = 0;
  private chewing = 0;
  private resting = 0;
  private lying = 0;

  constructor(scene: THREE.Scene, index: number) {
    const def = COWS[index]!, c = COATS[def.coat];
    this.time = index * 11.7; // no two in step
    const tints = { fabric: c.base.color, hay: c.tuft.color, soil: c.muzzle.color, tile: (c.blaze ?? c.head).color, concrete: c.sock.color, bark: c.head.color };
    const ratio = new THREE.Color();
    if (c.patch) { const a = c.patch.color, b = c.base.color; ratio.setRGB(a.r / b.r, a.g / b.g, a.b / b.b); }
    const plainTrunk = () => {
    const trunk = [
      mesh(box(0.7, 0.56, 1.4, 0, 1.06, 0.1), c.base), // barrel
      mesh(box(0.5, 0.2, 1.2, 0, 0.74, 0.06), c.base), // belly, narrower
      mesh(box(0.6, 0.06, 1.46, 0, 1.36, 0.12), c.base), // a flat, bony back
      mesh(box(0.66, 0.5, 0.14, 0, 1.08, 0.86), c.base),
      mesh(box(0.5, 0.56, 0.2, 0, 1.0, -0.64), c.base), // chest
    ];
    if (c.patch) for (const [side, z, y, d, h] of PATCHES[def.coat as "holstein" | "brownWhite"]) {
      trunk.push(side === 0 ? mesh(box(0.715, 0.2, d, 0, 1.3, z), c.patch) : mesh(box(0.02, h, d, side * 0.352, y, z), c.patch));
      if (side === 0) trunk.push(mesh(box(0.62, 0.03, d, 0, 1.385, z), c.patch));
    }
    // Udder and teats, behind the belly and as wide as its edge.
    trunk.push(mesh(box(0.53, 0.2, 0.38, 0, 0.61, 0.5), PINK), mesh(box(0.44, 0.07, 0.3, 0, 0.5, 0.5), PINK));
    for (const x of [-0.17, 0.17]) for (const z of [0.415, 0.585]) trunk.push(mesh(box(0.045, 0.11, 0.045, x * 1.2, 0.44, z), TEAT));
    return trunk;
    };
    const trunk = part("cow.trunk", plainTrunk, { tints, finish: c.patch ? patched(blots(def.coat as "holstein" | "brownWhite"), ratio) : undefined });

    const ear = (side: number) => {
      const e = pivot(side * 0.115, 0.08, 0.03, ...part("cow.ear", () => [mesh(box(0.17, 0.09, 0.04, side * 0.085), c.head), mesh(box(0.12, 0.05, 0.012, side * 0.085, -0.005, -0.024), PINK)], { mirror: side < 0, tints }));
      this.ears.push(e);
      return e;
    };
    this.jaw = pivot(0, -0.07, -0.1, ...part("cow.jaw", () => [mesh(box(0.13, 0.04, 0.26, 0, -0.02, -0.12), c.muzzle)], { tints }));
    this.head = pivot(0, 0, -0.26, ...part("cow.head", () => [
      mesh(box(0.23, 0.24, 0.2, 0, 0.02, -0.02), c.head), mesh(box(0.18, 0.18, 0.18, 0, 0.0, -0.19), c.head),
      mesh(box(0.195, 0.14, 0.1, 0, -0.01, -0.31), c.muzzle),
      mesh(box(0.03, 0.03, 0.01, -0.05, 0.015, -0.362), NOSTRIL), mesh(box(0.03, 0.03, 0.01, 0.05, 0.015, -0.362), NOSTRIL),
      ...(c.blaze ? [mesh(box(0.08, 0.012, 0.26, 0, 0.1, -0.16), c.blaze), mesh(box(0.1, 0.13, 0.012, 0, 0.08, -0.122), c.blaze)] : []),
      ...[-1, 1].flatMap((s) => [mesh(box(0.1, 0.045, 0.045, s * 0.13, 0.145, 0.04), HORN), mesh(box(0.035, 0.09, 0.035, s * 0.175, 0.2, 0.035), HORN)]),
      mesh(box(0.13, 0.05, 0.09, 0, 0.155, 0), c.head), // poll
    ], { tints }), eyes([-1, 1].map((s) => [new THREE.IcosahedronGeometry(1).scale(0.016, 0.022, 0.026).translate(s * 0.112, 0.044, -0.073), EYE])), this.jaw, ear(-1), ear(1));
    this.body = pivot(0, 0, 0, ...trunk);
    this.neck = pivot(0, 1.14, -0.62, this.head);
    this.neck.add(...part("cow.neck", () => [mesh(box(0.28, 0.42, 0.3, 0, -0.03, 0), c.head === c.base || c.patch ? c.head : c.base), mesh(box(0.23, 0.3, 0.26, 0, -0.01, -0.18), c.head)], { tints, bind: neckBind(this.neck, this.body, "ahead", 0.12) }));
    this.tailEnd = pivot(0, -0.36, 0, ...part("cow.tailend", () => [mesh(box(0.035, 0.3, 0.035, 0, -0.14), c.base), mesh(box(0.075, 0.19, 0.075, 0, -0.36), c.tuft), mesh(box(0.04, 0.08, 0.04, 0, -0.48), c.tuft)], { tints }));
    this.tail = pivot(0, 1.34, 0.94, ...part("cow.tail", () => [mesh(box(0.045, 0.37, 0.045, 0, -0.18), c.base)], { tints }), this.tailEnd);
    const legs: Leg[] = [];
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const mirror = side < 0, name = front ? "cow.fore" : "cow.hind";
      const leg = new Leg(front ? FORE : HIND, side * 0.22, front ? HIP - 0.008 : HIP - 0.012, front ? -0.55 : 0.8);
      leg.knee.add(...part(`${name}shin`, () => [mesh(box(0.13, 0.11, 0.14), c.base), mesh(box(0.1, BONE - 0.06, 0.11, 0, -BONE / 2 + 0.02), c.sock), mesh(box(0.135, 0.085, 0.16, 0, -BONE + 0.0425, -0.015), HOOF)], { mirror, tints, bind: leg.bindLower(null, 0.015) }));
      leg.hip.add(...part(`${name}leg`, () => [mesh(box(0.16, BONE + 0.12, front ? 0.18 : 0.22, 0, -BONE / 2 + 0.06), c.base)], { mirror, tints }));
      legs.push(leg);
    }
    this.legs = new Legs(legs);
    this.places = legs.map((l) => [l.hip.position.x, l.hip.position.z]);
    this.body.add(this.neck, this.tail, ...legs.map((l) => l.hip));
    this.root.add(this.body);
    this.root.name = `cow-view-${index}`;
    this.skin = bakeSkinned(this.root, new THREE.MeshLambertMaterial({ vertexColors: true }), new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2));
    // What is left of the hay in front of it.
    this.hay = part("cow.hay", () => [mesh(box(0.6, 0.12, 0.26), HAY)])[0] as THREE.Mesh;
    this.hay.geometry.translate(def.heading === 0 ? 0.15 : -0.15, 0.6, -1.26);
    this.hay.visible = false;
    this.root.add(this.hay);
    this.root.position.set(def.x, 0, def.z);
    this.root.rotation.y = def.heading;
    scene.add(this.root);
  }

  setCastShadow(on: boolean): void {
    this.skin.castShadow = on;
  }

  /** What the server says (null: we are out of earshot). */
  set(c: NetCow | null): void {
    if (!c) {
      this.moos = -1;
      if (this.mode !== CowMode.Lie) this.mode = CowMode.Chew;
      return;
    }
    this.mode = c.mode;
    if (this.moos >= 0 && c.moos !== this.moos) {
      this.mooT = 0;
      const p = this.root.position;
      this.onMoo?.(p.x, 1.3, p.z);
    }
    this.moos = c.moos;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const t = this.time, m = this.mode, want = POSES[m] ?? POSES[CowMode.Stand]!, q = this.pose;
    const k = Math.min(1, dt * (m === CowMode.Restless ? 6 : 2));
    q.neck += (want.neck - q.neck) * k;
    q.head += (want.head - q.head) * k;
    this.uneasy += ((m === CowMode.Restless ? 1 : 0) - this.uneasy) * Math.min(1, dt * 4);
    this.mooT += dt;
    const low = this.mooT < MOO_SECONDS ? Math.sin(Math.PI * Math.min(1, this.mooT / MOO_SECONDS)) ** 0.6 : 0;
    const near = (r: number) => Math.min(1, dt * r);
    this.eating += ((m === CowMode.Eat ? 1 : 0) - this.eating) * near(3);
    this.chewing += ((m === CowMode.Chew || m === CowMode.Lie ? 1 : 0) - this.chewing) * near(3);
    // Down it folds its legs first and then sinks onto them; up again the same way back.
    this.lying = Math.min(1, Math.max(0, this.lying + (m === CowMode.Lie ? dt / 1.7 : -dt / 1.2)));
    const fold = this.lying * this.lying * (3 - 2 * this.lying), lie = fold ** 2.6;
    const u = this.uneasy, eat = this.eating, chew = this.chewing;
    const breath = Math.sin(t * 1.4);

    // Weight from one side to the other: slowly at rest, shuffling when uneasy.
    const sway = Math.sin(t * 0.4) * 0.012 * (1 - lie) + Math.sin(t * 5) * 0.03 * u;
    this.body.position.set(sway, -LIE * lie + breath * 0.005, 0);
    this.body.rotation.z = -sway * 0.7;
    this.resting += ((m !== CowMode.Restless && m !== CowMode.Lie && Math.sin(t * 0.17) > 0.6 ? 1 : 0) - this.resting) * near(2);
    const free: Array<FreeLeg | null> = this.legs.all.map((l, i) => {
      const front = i < 2, right = i % 2, side = right ? 1 : -1;
      // Lying: every leg folded under, the hind ones out beside the belly.
      l.hip.position.z = this.places[i]![1] + (front ? 0.16 * lie : 0);
      if (fold > 0.01) return { weight: fold, upper: front ? 1.5 : 1.38, lower: front ? -1.45 : -1.5, foot: front ? -1.5 : -1.3, splay: side * (front ? 0.12 : 0.3) };
      const step = u * Math.max(0, Math.sin(t * 5 + right * Math.PI + (front ? 0 : 1.3)));
      if (step > 0.01) return { weight: Math.min(1, step * 3), upper: 0.5 * step, lower: -0.55 * step, foot: -0.5 * step, splay: 0 };
      return !front && right && this.resting > 0.01 ? { weight: this.resting, upper: 0.35, lower: -0.4, foot: -0.28, splay: 0 } : null;
    });
    this.legs.update({ dt, root: this.root, body: this.body, rest: this.places, stride: null, free, slack: 0.06 });

    this.neck.position.z = -0.62 - 0.1 * eat; // it stretches to reach the trough
    this.neck.rotation.x = q.neck + 0.3 * low + eat * Math.sin(t * 0.9) * 0.06 + breath * 0.01;
    this.neck.rotation.y = eat * Math.sin(t * 0.5) * 0.14 + (1 - eat) * Math.sin(t * 0.31) * Math.sin(t * 0.13) * 0.45 * (1 - u) + u * Math.sin(t * 1.9) * 0.55;
    this.head.rotation.x = q.head + 0.45 * low + eat * Math.max(0, Math.sin(t * 4.4)) * 0.1;
    this.head.rotation.z = Math.sin(t * 0.7) * 0.05;
    // Cud: the jaw goes round and round; a moo opens it.
    this.jaw.rotation.set(-0.55 * low - (chew + eat) * 0.07 * (1 + Math.sin(t * 6.2)), (chew + eat) * 0.14 * Math.cos(t * 6.2), 0);
    this.ears.forEach((e, i) => {
      const flick = burst(Math.sin(t * 0.8 + i * 1.9), 0.9) * Math.sin(t * 26) * 0.35;
      e.rotation.z = (i ? -1 : 1) * (0.22 + flick - 0.35 * u);
    });
    const lash = (1 - 0.7 * lie) * (0.2 + 0.5 * Math.max(0, Math.sin(t * 0.39)) ** 4 + 0.5 * u), beat = t * (2 + 2.5 * u);
    this.tail.rotation.set(-0.06 - 0.26 * lie, 0, Math.sin(t * 2.2) * 0.6 * lash + Math.sin(beat) * 0.25 * u);
    this.tailEnd.rotation.set(-0.6 * lie, 0, Math.sin(t * 2.2 - 0.9) * 0.9 * lash);

    this.hayK += (eat - this.hayK) * Math.min(1, dt * (eat ? 5 : 0.8));
    this.hay.visible = this.hayK > 0.05;
    this.hay.scale.set(1, this.hayK, 1);
    this.hay.position.y = 0.55 * (1 - this.hayK); // it grows from the trough's floor
  }

  debug(): { x: number; z: number; mode: number; moos: number } {
    return { x: this.root.position.x, z: this.root.position.z, mode: this.mode, moos: this.moos };
  }
}
