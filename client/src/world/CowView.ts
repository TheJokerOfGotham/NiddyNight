import * as THREE from "three";
import { COWS, CowMode, type CowCoat, type NetCow } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { bakeSkinned } from "../player/bakeSkinned.js";
import { fleshMaterial, skinnedModel, type Patches } from "../render/flesh.js";
import { burst, Leg, Legs, type FreeLeg, type LegShape } from "./gait.js";

const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};

/** Colours: body, head, nose, muzzle, socks, tuft of the tail and poll; of a patched one its patches and blaze. */
interface Coat { base: number; head: number; nose: number; muzzle: number; sock: number; tuft: number; blaze?: number; patch?: number }
const COATS: Record<CowCoat, Coat> = {
  holstein: { base: 0xe2ddd2, patch: 0x211d1f, head: 0x211d1f, blaze: 0xe2ddd2, nose: 0xd09a90, muzzle: 0xdcd4c8, sock: 0xd9d2c5, tuft: 0x2a2526 },
  brown: { base: 0x6e4a32, head: 0x5a3b28, nose: 0x2e2422, muzzle: 0xb7a58d, sock: 0x4a3122, tuft: 0x33221a },
  black: { base: 0x262326, head: 0x1f1c1f, nose: 0x2b2526, muzzle: 0x3d3536, sock: 0x1f1c1f, tuft: 0x1a181a },
  cream: { base: 0xc9b088, head: 0xbfa379, nose: 0xc98f88, muzzle: 0xdccbab, sock: 0xb3966a, tuft: 0xd8c39c },
  brownWhite: { base: 0xe2ddd2, patch: 0x7a4327, head: 0x7a4327, blaze: 0xe2ddd2, nose: 0xcf9a92, muzzle: 0xdcd4c8, sock: 0xd9d2c5, tuft: 0xd6cdbd },
};
/** Rounded blots, each a middle and its reach (across, up, along). */
const BLOTS: Partial<Record<CowCoat, Patches["blots"]>> = {
  holstein: [[-0.3, 1.0, -0.42, 0.2, 0.3, 0.19], [-0.2, 1.16, -0.64, 0.2, 0.3, 0.13], [-0.12, 1.42, 0.08, 0.3, 0.2, 0.3], [-0.36, 1.12, 0.24, 0.2, 0.26, 0.16], [-0.24, 1.12, 0.66, 0.2, 0.22, 0.12],
    [0.32, 1.12, -0.36, 0.2, 0.36, 0.25], [0.1, 1.42, 0.5, 0.2, 0.16, 0.18], [0.36, 1.0, 0.12, 0.16, 0.18, 0.15], [0.28, 1.08, 0.58, 0.18, 0.28, 0.16], [0.2, 1.18, -0.66, 0.16, 0.26, 0.13]],
  brownWhite: [[0.02, 1.34, -0.16, 0.6, 0.46, 0.4], [0.22, 1.2, 0.62, 0.32, 0.4, 0.2], [-0.3, 1.05, 0.58, 0.24, 0.38, 0.17], [-0.36, 0.92, -0.22, 0.16, 0.24, 0.28], [0, 1.2, -0.72, 0.4, 0.42, 0.22]],
};
/** The head has a colour of its own, the udder is bare, and legs from the knee down stay pale. */
const patched = (p: THREE.Vector3) => p.z + 0.4 * (1.35 - p.y) > -0.86 && p.y > 0.42 && !(p.y < 0.78 && Math.abs(p.z - 0.48) < 0.24 && Math.abs(p.x) < 0.22);

/**
 * The legs (elbow or stifle to ground); joints and pivots must match blender/scripts/models/cow.py,
 * which models the body in the pose they stand in.
 */
const FORE: LegShape = { upper: 0.417, lower: 0.273, ankle: 0.11, toe: 0.07, bend: -1, slack: 0.012 };
const HIND: LegShape = { upper: 0.42, lower: 0.4, ankle: 0.11, toe: 0.07, bend: 1 };
const HIPS = { x: 0.185, fore: { y: 0.8, z: -0.45, foot: -0.45 }, hind: { y: 0.86, z: 0.55, foot: 0.72 } };
/** Lying, the trunk is this far down: brisket and belly on the straw. */
const LIE = 0.54;
const DOWN_SECONDS = 3.4;
const UP_SECONDS = 2.6;
const MOO_SECONDS = 1.9;

interface Pose { neck: number; head: number }
const POSES: Record<number, Pose> = {
  [CowMode.Stand]: { neck: 0.62, head: -1.3 },
  [CowMode.Chew]: { neck: 0.5, head: -1.1 },
  [CowMode.Eat]: { neck: -0.58, head: -0.2 },
  [CowMode.Lie]: { neck: 0.62, head: -1.25 },
  [CowMode.Restless]: { neck: 0.86, head: -1.36 },
};
/** Neck and head as modelled. */
const MODELLED: Pose = { neck: 0.62, head: -1.34 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

/**
 * One of the dairy barn's cows: one skin on a skeleton of groups, one draw call. It never leaves its
 * stall, so it is always drawn; out of earshot, where the server says nothing about it, it just
 * stands and chews.
 */
export class CowView {
  readonly root = new THREE.Group();
  onMoo: ((x: number, y: number, z: number) => void) | null = null;
  mode: number = CowMode.Stand;
  private readonly body = pivot(0, 0, 0);
  private readonly ribs = pivot(0, 1.02, -0.1);
  private readonly udder = pivot(0, 0.74, 0.46);
  private readonly neck = pivot(0, 1.14, -0.55);
  private readonly head = pivot(0, 0, -0.36);
  private readonly jaw = pivot(0, -0.07, -0.1);
  private readonly ears = [pivot(-0.112, 0.07, -0.03), pivot(0.112, 0.07, -0.03)];
  private readonly tail = [pivot(0, 1.37, 0.85), pivot(0, -0.3, 0.02), pivot(0, -0.28, 0)] as const;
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
  /** Where it looks, and turns to over a while. */
  private look = 0;
  private stray = 0;

  constructor(scene: THREE.Scene, index: number) {
    const def = COWS[index]!, c = COATS[def.coat], color = (hex: number) => new THREE.Color(hex);
    this.time = index * 11.7; // no two in step
    const legs: Leg[] = [], bones: Record<string, THREE.Object3D> = { body: this.body, ribs: this.ribs, udder: this.udder, neck: this.neck, head: this.head, jaw: this.jaw, "ear.l": this.ears[0]!, "ear.r": this.ears[1]!, tail: this.tail[0], tail2: this.tail[1], tail3: this.tail[2] };
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const at = front ? HIPS.fore : HIPS.hind, leg = new Leg(front ? FORE : HIND, side * HIPS.x, at.y, at.z), name = front ? "fore" : "hind", s = side < 0 ? "l" : "r";
      legs.push(leg);
      Object.assign(bones, { [`${name}.${s}`]: leg.hip, [`${name}shin.${s}`]: leg.knee, [`${name}foot.${s}`]: leg.foot });
    }
    this.legs = new Legs(legs);
    this.places = legs.map((l, i) => [l.hip.position.x, i < 2 ? HIPS.fore.foot : HIPS.hind.foot]);
    this.tail[0].add(this.tail[1]);
    this.tail[1].add(this.tail[2]);
    this.head.add(this.jaw, ...this.ears);
    this.neck.add(this.head);
    this.body.add(this.ribs, this.udder, this.neck, this.tail[0], ...legs.map((l) => l.hip));
    this.root.add(this.body);
    this.root.name = `cow-view-${index}`;
    // The pose the skin was modelled in: standing square.
    this.legs.update({ dt: 0, root: this.root, body: this.body, rest: this.places, stride: null, free: [null, null, null, null], slack: 1 });
    this.neck.rotation.x = MODELLED.neck;
    this.head.rotation.x = MODELLED.head;
    this.root.updateMatrixWorld(true);
    let patches: Patches | undefined;
    if (c.patch !== undefined) { const a = color(c.patch), b = color(c.base); patches = { tint: new THREE.Color(a.r / b.r, a.g / b.g, a.b / b.b), blots: BLOTS[def.coat]! }; }
    const bounds = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2), tints = { fabric: color(c.base), bark: color(c.head), hay: color(c.tuft), soil: color(c.nose), grass: color(c.muzzle), tile: color(c.blaze ?? c.head), concrete: color(c.sock) };
    const skin = skinnedModel("cow", { bones, bounds, tints, material: fleshMaterial(patches), patched: patches && patched });
    if (skin) this.root.add(skin);
    this.skin = skin ?? this.plain(c, legs, bounds);
    // What is left of the hay in front of it.
    this.hay = new THREE.Mesh(modelGeometry("cow.hay")?.clone() ?? new THREE.BoxGeometry(0.6, 0.12, 0.26), new THREE.MeshLambertMaterial(modelGeometry("cow.hay") ? { vertexColors: true } : { color: 0xb09a4e }));
    this.hay.geometry.translate(def.heading === 0 ? 0.15 : -0.15, 0.6, -1.26);
    this.hay.visible = false;
    this.root.add(this.hay);
    this.root.position.set(def.x, 0, def.z);
    this.root.rotation.y = def.heading;
    this.legs.reset();
    scene.add(this.root);
  }

  /** Its bundle didn't load: a cow of plain blocks on the same bones. */
  private plain(c: Coat, legs: readonly Leg[], bounds: THREE.Sphere): THREE.SkinnedMesh {
    const box = (to: THREE.Object3D, hex: number, w: number, h: number, d: number, x = 0, y = 0, z = 0) => to.add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(x, y, z), new THREE.MeshLambertMaterial({ color: hex })));
    box(this.body, c.base, 0.62, 0.68, 1.5, 0, 1.02, 0.12);
    box(this.udder, 0xc98f86, 0.36, 0.26, 0.36, 0, -0.1);
    box(this.neck, c.head, 0.26, 0.36, 0.36, 0, 0, -0.1);
    box(this.head, c.head, 0.2, 0.22, 0.3, 0, 0.03, -0.12);
    box(this.head, c.muzzle, 0.17, 0.13, 0.12, 0, -0.01, -0.33);
    this.ears.forEach((e, i) => box(e, c.head, 0.15, 0.08, 0.03, i ? 0.08 : -0.08));
    box(this.tail[0], c.base, 0.04, 0.3, 0.04, 0, -0.15);
    box(this.tail[1], c.base, 0.035, 0.28, 0.035, 0, -0.14);
    box(this.tail[2], c.tuft, 0.07, 0.32, 0.07, 0, -0.2);
    for (const l of legs) {
      box(l.hip, c.base, 0.13, l.shape.upper + 0.1, 0.16, 0, -l.shape.upper / 2 + 0.05);
      box(l.knee, c.sock, 0.08, l.shape.lower + 0.06, 0.09, 0, -l.shape.lower / 2);
      box(l.foot, 0x2b2422, 0.11, 0.1, 0.13, 0, -0.06, -0.02);
    }
    return bakeSkinned(this.root, new THREE.MeshLambertMaterial({ vertexColors: true }), bounds);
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
    const near = (r: number) => Math.min(1, dt * r);
    q.neck += (want.neck - q.neck) * near(m === CowMode.Restless ? 6 : 1.8);
    q.head += (want.head - q.head) * near(m === CowMode.Restless ? 6 : 1.8);
    this.uneasy += ((m === CowMode.Restless ? 1 : 0) - this.uneasy) * near(4);
    this.eating += ((m === CowMode.Eat ? 1 : 0) - this.eating) * near(2.5);
    this.chewing += ((m === CowMode.Chew || m === CowMode.Lie ? 1 : 0) - this.chewing) * near(2.5);
    this.mooT += dt;
    // A moo swells, holds and dies away.
    const moo = this.mooT < MOO_SECONDS ? ease(this.mooT / 0.35) * ease((MOO_SECONDS - this.mooT) / 0.6) : 0;
    const u = this.uneasy, eat = this.eating, chew = this.chewing;

    // Down it goes on its knees first, then the hindquarters follow; up again the hindquarters come first.
    this.lying = clamp01(this.lying + (m === CowMode.Lie ? dt / DOWN_SECONDS : -dt / UP_SECONDS));
    const L = this.lying, fore = ease(L / 0.5), hind = ease((L - 0.36) / 0.56), rest = ease((L - 0.8) / 0.2);
    const foreDrop = LIE * (0.72 * fore + 0.28 * ease((L - 0.45) / 0.5)), hindDrop = LIE * hind, still = 1 - Math.max(fore, hind);

    // Breath: the barrel fills, faster when uneasy and with a sigh now and then.
    const pace = 1.5 + 2.2 * u, breath = Math.sin(t * pace) + 0.5 * burst(Math.sin(t * 0.11), 0.93), swell = 1 + breath * (0.012 + 0.008 * u) - moo * 0.03;
    this.ribs.scale.set(swell, 1 + (swell - 1) * 0.5, 1);
    // Weight from one side to the other: slowly at rest, shuffling when uneasy.
    const sway = (Math.sin(t * 0.43) * 0.014 + Math.sin(t * 0.171) * 0.01) * still + Math.sin(t * 4.6) * 0.022 * u * still;
    this.body.rotation.x = Math.atan2(hindDrop - foreDrop, HIPS.hind.z - HIPS.fore.z);
    this.body.position.set(sway, 0, 0);
    // The trunk turns about its middle: each end as low as its legs let it.
    this.body.position.y = -(foreDrop * HIPS.hind.z - hindDrop * HIPS.fore.z) / (HIPS.hind.z - HIPS.fore.z);
    this.body.rotation.z = -sway * 0.9 + 0.09 * rest;
    this.udder.rotation.z = -this.body.rotation.z * 0.8 + Math.sin(t * 4.6 - 0.8) * 0.05 * u;
    this.udder.rotation.x = -this.body.rotation.x * 0.7;
    this.udder.position.y = 0.74 + 0.1 * hind;
    this.udder.scale.set(1 + 0.12 * hind, 1 - 0.55 * hind, 1); // it spreads on the straw

    this.resting += ((m !== CowMode.Restless && L === 0 && Math.sin(t * 0.17) > 0.5 ? 1 : 0) - this.resting) * near(1.6);
    const free: Array<FreeLeg | null> = this.legs.all.map((l, i) => {
      const front = i < 2, right = i % 2 === 1, side = right ? 1 : -1;
      const k = front ? fore : hind, home = front ? HIPS.fore : HIPS.hind;
      // Lying: the forelegs tucked under the brisket, the hind ones forward along the belly, the upper one further out.
      l.hip.position.z = home.z - (front ? 0.02 : 0.28) * k;
      l.hip.position.x = this.places[i]![0] + side * (front ? 0 : right ? 0.03 : 0.0) * k;
      if (k > 0.01) return front
        ? { weight: Math.min(1, k * 1.3), upper: 1.12 * k, lower: -1.56 * k, foot: -1.75 * k, splay: side * 0.1 * k }
        : { weight: Math.min(1, k * 1.3), upper: -1.12 * k, lower: 1.42 * k, foot: 1.1 * k, splay: side * (right ? 0.42 : 0.2) * k };
      const step = u * Math.max(0, Math.sin(t * 4.6 + (right ? Math.PI : 0) + (front ? 0 : 1.3))) ** 1.5;
      if (step > 0.01) return { weight: Math.min(1, step * 3), upper: (front ? 0.5 : -0.05) * step + (front ? 0 : 0.21), lower: (front ? -0.75 : 0.35) * step - (front ? 0 : 0.14), foot: -0.6 * step, splay: 0 };
      // One hind foot resting on its tip.
      return !front && right && this.resting > 0.01 ? { weight: this.resting * 0.98, upper: 0.42, lower: -0.32, foot: -0.75, splay: 0.03 } : null;
    });
    this.legs.update({ dt, root: this.root, body: this.body, rest: this.places, stride: null, free, slack: 0.06 });

    // It looks about, holding still in between; at the trough it works from side to side.
    this.stray -= dt;
    if (this.stray <= 0) {
      this.stray = (u > 0.5 ? 0.7 : 3) + Math.random() * (u > 0.5 ? 0.9 : 5);
      this.look = (Math.random() - 0.5) * (u > 0.5 ? 1.3 : 0.9) * (Math.random() < 0.35 && u < 0.5 ? 0.2 : 1);
    }
    const graze = eat * Math.sin(t * 0.55) * 0.16, to = this.look * (1 - eat) * (1 - moo * 0.7);
    this.neck.rotation.y += (to * 0.6 + graze - this.neck.rotation.y) * near(u > 0.5 ? 5 : 1.5);
    this.head.rotation.y += (to * 0.5 + graze * 0.4 - this.head.rotation.y) * near(u > 0.5 ? 7 : 2);
    // Mouthfuls: a tug and a lift of the nose, then it chews over the trough.
    const bite = eat * Math.max(0, Math.sin(t * 2.1)) ** 3, lean = -this.body.rotation.x;
    this.neck.position.z = -0.55 - 0.1 * eat;
    this.neck.rotation.x = q.neck + lean * 0.8 + 0.22 * moo + bite * 0.07 + breath * 0.008;
    this.head.rotation.x = q.head + 0.62 * moo - bite * 0.16 + (chew + eat) * 0.012 * Math.sin(t * 5.6);
    this.head.rotation.z = Math.sin(t * 0.37) * 0.05 * (1 - u) + graze * 0.5;
    // Cud: the jaw goes down, across and up again, always to the same side; a pause to swallow.
    const cud = (chew * ease(Math.sin(t * 0.21) * 4 + 3) + eat * 0.8) * (1 - moo), round = t * 5.6;
    this.jaw.rotation.set(-0.34 * moo - cud * 0.085 * (1 + Math.sin(round)), cud * 0.12 * Math.cos(round), 0);
    this.jaw.position.x = cud * 0.011 * Math.cos(round);
    this.ears.forEach((e, i) => {
      const s = i ? 1 : -1, flick = burst(Math.sin(t * 0.83 + i * 1.9), 0.92) * Math.sin(t * 24) * 0.4;
      // Loose at rest, swivelling to what it hears; back when uneasy.
      e.rotation.set(0, s * (0.25 * Math.sin(t * 0.29 + i) + 0.55 * u + flick * 0.5), s * (-0.16 + flick + 0.22 * u - 0.12 * eat + 0.12 * moo));
    });
    // A tail swings from its root and the tuft comes after; at rest it hangs, and swats a fly now and then.
    const swat = Math.max(0, Math.sin(t * 0.39)) ** 6, lash = (1 - 0.85 * rest) * (0.07 + 0.55 * swat + 0.5 * u), beat = t * (2.3 + 1.6 * u);
    // Lying, it hangs over the rump and curls round on the straw.
    const wave = (lag: number) => Math.sin(beat - lag);
    this.tail[0].rotation.set(0.05 + 0.12 * u - this.body.rotation.x + 0.1 * hind, 0, wave(0) * 0.42 * lash - 0.12 * hind);
    this.tail[1].rotation.set(-0.02 - 0.12 * hind, 0, wave(0.7) * 0.55 * lash - 0.35 * hind);
    this.tail[2].rotation.set(0, 0, wave(1.5) * 0.85 * lash - 1.0 * hind);

    this.hayK += (eat - this.hayK) * Math.min(1, dt * (eat ? 5 : 0.8));
    this.hay.visible = this.hayK > 0.05;
    this.hay.scale.set(1, this.hayK, 1);
    this.hay.position.y = 0.55 * (1 - this.hayK); // it grows from the trough's floor
  }

  debug(): { x: number; z: number; mode: number; moos: number } {
    return { x: this.root.position.x, z: this.root.position.z, mode: this.mode, moos: this.moos };
  }
}
