import * as THREE from "three";
import { limb } from "../player/figure.js";
import type { Binder } from "../player/bakeSkinned.js";

/**
 * Legs of the farm's animals. A foot on the ground is held where it stands in the world and the leg
 * bends to reach it, so feet don't slide, sink or float whatever the body does; walking, a foot is
 * let go when its part of the stride comes, and standing, it takes a step when the body has moved
 * away from it. Poses with the feet off the ground (lying, rearing, kicking) give the angles themselves.
 */

/** Hip to knee, knee to ankle and ankle to sole; from the ankle to the tip of the foot; which way the middle joint points (1: behind, like a hock). */
export interface LegShape { upper: number; lower: number; ankle: number; toe: number; bend: 1 | -1; /** How much of its length a stretched leg keeps back (0.03): less for a straight one. */ slack?: number; /** The ankle comes this near the ground when the foot is folded flat (a hock); otherwise `ankle`. */ low?: number }

/** Leg angles against the ground (rad; positive swings the foot forward), taken instead of standing as far as `weight` (0..1). `splay`: out to its right. */
export interface FreeLeg { weight: number; upper: number; lower: number; foot: number; splay: number }

/** One stride: how far it goes (turns), the part of it a foot stands, how far (m) in front of its place that foot comes down, and how high it is lifted. */
export interface Stride { turns: number; ground: number; reach: number; lift: number; /** Each leg's place in it (turns; 0: in the middle of its way forward). */ offsets: readonly number[] }

interface Flight { x: number; z: number; y: number; roll: number; from: number; k: number; lift: number; striding: boolean }

const smooth = (k: number) => k * k * (3 - 2 * k);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Seconds of one step on the spot. */
const STEP = 0.3;
/** The heel comes up this far (rad) before the foot leaves the ground. */
const ROLL = 0.65;

const v = new THREE.Vector3(), q = new THREE.Quaternion();

export class Leg {
  readonly hip = new THREE.Group();
  readonly knee = new THREE.Group();
  readonly foot = new THREE.Group();
  /** It came down just now, walking. */
  landed = false;
  /** Where the sole is in the world, over the ground, and how far the heel is up (rad). */
  x = 0;
  z = 0;
  y = 0;
  roll = 0;
  flight: Flight | null = null;

  constructor(readonly shape: LegShape, x: number, y: number, z: number) {
    this.hip.position.set(x, y, z);
    this.knee.position.y = -shape.upper;
    this.foot.position.y = -shape.lower;
    this.hip.add(this.knee);
    this.knee.add(this.foot);
  }

  /** For the model of the lower leg, which includes the foot. `r`, `ankle`: how far each bend spreads (m). */
  bindLower(r: number | null, ankle: number): Binder {
    return limb(this.knee, r === null ? null : { bone: this.hip, r }, { bone: this.foot, at: -this.shape.lower, r: ankle });
  }
}

export interface Stand {
  dt: number;
  /** The animal's place and heading. */
  root: THREE.Object3D;
  /** Its body, already posed: a child of the root that the legs hang from. */
  body: THREE.Object3D;
  /** Where each sole belongs, against the root: right, back. */
  rest: ReadonlyArray<readonly [number, number]>;
  stride: Stride | null;
  free: ReadonlyArray<FreeLeg | null>;
  /** It steps when a foot is this far (m) from its place. */
  slack: number;
}

export class Legs {
  private known = false;

  constructor(readonly all: readonly Leg[]) {}

  /** It was put somewhere else: the feet go along. */
  reset(): void {
    this.known = false;
  }

  update(o: Stand): void {
    const { x: X, z: Z } = o.root.position, c = Math.cos(o.root.rotation.y), s = Math.sin(o.root.rotation.y);
    const wx = (x: number, z: number) => X + x * c + z * s, wz = (x: number, z: number) => Z - x * s + z * c;
    const g = o.stride, pitch = o.body.rotation.x;
    if (!this.known) {
      this.known = true;
      this.all.forEach((l, i) => { l.x = wx(...pair(o.rest[i]!)); l.z = wz(...pair(o.rest[i]!)); l.y = l.roll = 0; l.flight = null; });
    }
    if (!g) this.shuffle(o, wx, wz);
    this.all.forEach((l, i) => {
      const [rx, rz] = o.rest[i]!, sh = l.shape, free = o.free[i];
      l.landed = false;
      let f = l.flight, heel = 0;
      if (g) {
        const turn = g.turns + g.offsets[i]!, t = turn - Math.floor(turn + 0.5), half = (1 - g.ground) / 2;
        const swing = Math.abs(t) < half ? (t + half) / (2 * half) : -1;
        if (!f && swing >= 0 && swing < 0.6) f = l.flight = { x: l.x, z: l.z, y: l.y, roll: l.roll, from: swing, k: 0, lift: g.lift, striding: true };
        else if (f?.striding) {
          if (swing < 0) f.k = 1;
          else f.k = Math.max(f.k, (swing - f.from) / (1 - f.from));
        } else if (f) f.k += o.dt / (STEP * 0.6);
        // On the ground: the heel comes up at the end.
        if (!f && swing < 0) heel = ROLL * smooth(clamp((((t > 0 ? t - half : t + 1 - half) / g.ground) - 0.6) / 0.4, 0, 1));
      } else if (f) {
        f.striding = false;
        f.k += o.dt / STEP;
      }
      if (f) {
        const k = Math.min(1, f.k), e = smooth(k), z = rz - (g ? g.reach : 0);
        l.x = mix(f.x, wx(rx, z), e);
        l.z = mix(f.z, wz(rx, z), e);
        l.y = f.y * (1 - e) + f.lift * Math.sin(Math.PI * k);
        l.roll = f.roll * (1 - e) + Math.min(0.7, f.lift * 5) * Math.sin(Math.PI * k) * (1 - k);
        if (k >= 1) { l.flight = null; l.y = l.roll = 0; l.landed = f.striding; }
      } else l.roll += (heel - l.roll) * Math.min(1, o.dt * 30);

      // The ankle over that foot, seen from the hip.
      const up = sh.ankle * Math.cos(l.roll) + sh.toe * Math.sin(l.roll), ahead = -sh.toe - sh.ankle * Math.sin(l.roll) + sh.toe * Math.cos(l.roll);
      const dx = l.x - X, dz = l.z - Z;
      q.copy(o.body.quaternion).invert();
      v.set(dx * c - dz * s, l.y + up, dx * s + dz * c + ahead).sub(o.body.position).applyQuaternion(q).sub(l.hip.position);
      let [hip, knee, splay] = bend(sh, v, sh.bend);
      let foot = -l.roll - pitch - hip - knee;
      if (free && free.weight > 0) {
        const w = free.weight;
        hip = mix(hip, free.upper - pitch, w);
        knee = mix(knee, free.lower - free.upper, w);
        splay = mix(splay, free.splay, w);
        foot = mix(foot, free.foot - free.lower, w);
      }
      if (free && free.weight > 0.98) {
        // Its place is wherever that took it, but not under the ground.
        const h = sh.upper + sh.lower * Math.cos(knee), b = sh.lower * Math.sin(knee), px = h * Math.sin(splay), py = -h * Math.cos(splay);
        v.set(px, py * Math.cos(hip) + b * Math.sin(hip), py * Math.sin(hip) - b * Math.cos(hip)).add(l.hip.position).applyQuaternion(o.body.quaternion).add(o.body.position);
        l.x = wx(v.x, v.z); l.z = wz(v.x, v.z);
        l.y = Math.max(0, v.y - sh.ankle); l.roll = 0; l.flight = null;
        if (v.y < (sh.low ?? sh.ankle)) {
          v.y = sh.low ?? sh.ankle;
          [hip, knee, splay] = bend(sh, v.sub(o.body.position).applyQuaternion(q).sub(l.hip.position), knee < 0 ? -1 : 1);
        }
      }
      l.hip.rotation.set(hip, 0, splay);
      l.knee.rotation.x = knee;
      l.foot.rotation.x = clamp(foot, -2.9, 2.9);
    });
  }

  /** Standing: the foot furthest from its place steps back to it, one at a time unless it is far off. */
  private shuffle(o: Stand, wx: (x: number, z: number) => number, wz: (x: number, z: number) => number): void {
    let up = this.all.filter((l) => l.flight).length;
    const off = this.all.map((l, i) => Math.hypot(wx(...pair(o.rest[i]!)) - l.x, wz(...pair(o.rest[i]!)) - l.z));
    for (const i of off.map((_, k) => k).sort((a, b) => off[b]! - off[a]!)) {
      const l = this.all[i]!;
      if (l.flight || (o.free[i]?.weight ?? 0) > 0.5) continue;
      if (l.y < 0.004 && (off[i]! < o.slack || up >= (off[i]! > o.slack * 3 ? 2 : 1))) continue;
      l.flight = { x: l.x, z: l.z, y: l.y, roll: l.roll, from: 0, k: 0, lift: Math.min(l.shape.upper * 0.25, 0.015 + off[i]! * 0.3), striding: false };
      up++;
    }
  }
}

/** The angles of hip, knee and splay that put the ankle at `to` (from the hip, in the body's space). */
function bend(sh: LegShape, to: THREE.Vector3, way: number): [number, number, number] {
  // Never quite straight: a joint that locks and unlocks jerks.
  const long = sh.upper + sh.lower, give = long * (sh.slack ?? 0.03), reach = to.length();
  const far = Math.max(Math.abs(sh.upper - sh.lower) + 0.02, reach < long - give ? reach : long - give * Math.exp((long - give - reach) / give));
  to.setLength(far);
  const knee = way * Math.acos(clamp((far * far - sh.upper ** 2 - sh.lower ** 2) / (2 * sh.upper * sh.lower), -1, 1));
  const down = sh.upper + sh.lower * Math.cos(knee), side = sh.lower * Math.sin(knee);
  const splay = Math.asin(clamp(to.x / down, -1, 1)), p = down * Math.cos(splay);
  return [Math.atan2(side * to.y - p * to.z, -p * to.y - side * to.z), knee, splay];
}

const pair = (p: readonly [number, number]): [number, number] => [p[0], p[1]];

/** The place of a sole under (or `ahead`/`aside` of) a hip, with the body as it is posed. */
export function under(leg: Leg, body: THREE.Object3D, ahead: number, aside = 0): [number, number] {
  v.copy(leg.hip.position).applyQuaternion(body.quaternion).add(body.position);
  return [leg.hip.position.x + aside, v.z - ahead];
}

/** On and off again smoothly: `on` past the threshold of a slow wave (ear flicks, tail swishes). */
export const burst = (wave: number, from: number): number => clamp((wave - from) / ((1 - from) * 0.5), 0, 1);
