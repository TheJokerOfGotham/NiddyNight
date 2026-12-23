import * as THREE from "three";
import { COW } from "@niddynight/shared";
import { BUCKET, TEAT, bucketPose, pull, type MilkPose } from "./milkPose.js";
import { bakeSkinned, type Binder } from "./bakeSkinned.js";
import { HELD, HELD_AT } from "./clubInHand.js";
import { eyes, limb, part, type PartOptions } from "./figure.js";

/**
 * Low-poly characters with code-driven animation (Milestone 7).
 * No skeleton or animation files: a small hierarchy of pivots at the hips, shoulders, elbows,
 * knees and ankles, posed every frame from the character's movement and state. Each part is a
 * model from blender/scripts/models/people.py (or, if that didn't load, a few plain boxes), and
 * all are baked into one skinned mesh per character (one draw call).
 *
 *  - Survivor: a ranch hand in a creased felt hat, a shirt, neckerchief and hat band in the
 *    player's colour, a leather waistcoat with a yoke, a belt with a big buckle, jeans and
 *    tooled boots with a heel.
 *  - Hunter: a little taller, a long flared coat with a shoulder cape, raised collar, buttons and belt,
 *    a wide-brimmed hat with a band, a cloth wrapped over a gaunt pale face with two dim
 *    ember eyes, leather gloves and a heavy iron-banded club.
 *
 * Orientation: the character faces local -z (the rig is turned by the player's yaw, and
 * forward for a yaw is -z). With three.js X rotations that means:
 *  - a hanging limb (thigh, upper arm) swings FORWARD with a positive angle;
 *  - a knee bends (shin goes back) with a negative angle; an elbow bends (forearm comes
 *    forward) with a positive angle;
 *  - an upright part (chest, head) leans FORWARD with a negative angle.
 *
 * Walking and running are planted: each foot in turn stands still on the ground while the body
 * passes over it (`stepLeg`), and the knees follow from where the hips and feet are.
 *
 * States: idle (breathing, looking about), walk, sprint (bigger stride, forward lean, wobble), air,
 * swing (club), slam (two-handed overhead strike), thrown (off a horse), scan (arm raised, head turns), flinch
 * (hit reaction), milking (on a low stool, then drinking from the bucket), slumped (sitting caged), seated (bench), downed (collapse). The feet
 * are at the rig's origin.
 */
export type RigAction = "swing" | "slam" | "scan" | "flinch" | "thrown";

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });

const SKIN = lambert(0xb08a6e);
const KNUCKLE = lambert(0x9c775c);
const PALE = lambert(0x8f8a80);
const TROUSERS = lambert(0x2b2a33);
const DENIM = lambert(0x2f3d55);
const KNEE = lambert(0x24232b);
const BOOTS = lambert(0x241c16);
const SOLE = lambert(0x4a3e33);
const LEATHER = lambert(0x3a2a1e);
const BRASS = lambert(0x8a7340);
const FELT = lambert(0x8a6c48);
const COAT = lambert(0x241a17);
const COAT_DARK = lambert(0x1a1210);
const HAT = lambert(0x1b1614);
const HAT_BAND = lambert(0x4a1612);
const WRAP = lambert(0x1e1918);
const WOOD = lambert(0x4a3524);
const IRON = lambert(0x55575c);
/** Unlit (kept out of the baked mesh), so they glow faintly in the dark. */
const EMBER = 0xff4a1c, EMBER_HOT = 0xffc25e;

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  if (kids.length) g.add(...kids);
  return g;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Half a leg (hip to knee, knee to ankle), and how high the hips are over their ankles (m). */
const HALF_LEG = 0.4, HIP_UP = 0.8;
/** Thigh and knee angles that put an ankle `ahead` of its hip and `down` below it. */
function legTo(ahead: number, down: number): { leg: number; knee: number } {
  const d = Math.min(2 * HALF_LEG - 0.001, Math.hypot(ahead, down));
  const bend = 2 * Math.acos(d / (2 * HALF_LEG));
  return { leg: Math.atan2(ahead, down) + bend / 2, knee: -bend };
}
/** Ground covered by one full cycle, two steps (m). */
const cycleAt = (speed: number) => Math.min(3.4, 0.8 + (0.9 * speed) / (1 + 0.2 * speed));
/** How far in front of the hips a foot lands, and how far behind it lets go (m). */
const LAND = 0.3, LEAVE = 0.44;
/**
 * Where a foot is at `phase` (0: it lands): on the ground it goes back exactly as fast as the body
 * goes forward, then swings through. `reach`: shorter steps when slow (0..1). `pitch`: toes up (+) or down (-) against the ground.
 */
function stepLeg(phase: number, cycle: number, run: number, reach: number): { ahead: number; up: number; pitch: number } {
  const land = LAND * reach, leave = LEAVE * reach, u = (phase / (Math.PI * 2)) % 1, stance = (land + leave) / cycle;
  if (u < stance) {
    const k = u / stance, off = Math.max(0, (k - 0.55) / 0.45);
    return { ahead: land - (land + leave) * k, up: 0.1 * reach * off * off, pitch: 0.25 * Math.max(0, 1 - k * 6) - 0.75 * off * off };
  }
  const k = (u - stance) / (1 - stance), high = Math.sin(Math.PI * Math.min(1, k * 1.12) ** 0.8);
  // The heel comes up behind first, and the foot reaches past where it will land.
  return {
    ahead: -leave + (land + leave) * smooth(Math.min(1, k * 1.08)) + 0.06 * Math.sin(Math.PI * k) * (k - 0.35),
    up: 0.1 * reach * (1 - k) ** 3 + (0.14 * reach + 0.24 * run) * Math.max(0, high),
    pitch: -0.75 * (1 - k) ** 2 + 0.25 * k * k,
  };
}

/** Shoulders and arms as built below (m). */
/** Left shoulder forward and inward, left elbow; the same for the right. */
type ArmPose = [number, number, number, number, number, number];
const HIPS_Y = 0.86;
/** Hips of someone lying over the hunter's shoulder, above the hunter's feet. */
const DRAPED_Y = 1.62;
const SHOULDER = { side: 0.26, up: 0.5 };
const UPPER = 0.3, FORE = 0.33;
/**
 * Arm angles that put a hand at (x, y, ahead) from the feet, for a body whose hips are `hip` up and whose
 * chest leans `lean` forward. `inward`: toward the middle (rad).
 */
function reachFor(side: number, hip: number, lean: number, x: number, y: number, ahead: number): { arm: number; elbow: number; inward: number } {
  const fwd = ahead - SHOULDER.up * Math.sin(lean), down = hip + SHOULDER.up * Math.cos(lean) - y, across = SHOULDER.side - side * x;
  const d = Math.min(UPPER + FORE - 0.002, Math.hypot(fwd, down, across));
  const elbow = Math.acos(Math.min(1, Math.max(-1, (d * d - UPPER * UPPER - FORE * FORE) / (2 * UPPER * FORE))));
  return { arm: Math.atan2(fwd, down) + lean - Math.atan2(FORE * Math.sin(elbow), UPPER + FORE * Math.cos(elbow)), elbow, inward: Math.asin(Math.min(1, Math.max(-1, across / d))) };
}

const goal = new THREE.Vector3(), at = new THREE.Vector3(), pole = new THREE.Vector3(), axisX = new THREE.Vector3(), axisY = new THREE.Vector3(), axisZ = new THREE.Vector3(), basis = new THREE.Matrix4(), turnE = new THREE.Euler();
const rootQ = new THREE.Quaternion(), footQ = new THREE.Quaternion(), jointQ = new THREE.Quaternion();

export class CharacterRig {
  readonly root = new THREE.Group();
  private readonly hips: THREE.Group;
  private readonly chest: THREE.Group;
  private readonly head: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly elbowL: THREE.Group;
  private readonly elbowR: THREE.Group;
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly kneeL: THREE.Group;
  private readonly kneeR: THREE.Group;
  private readonly footL: THREE.Group;
  private readonly footR: THREE.Group;
  private readonly club: THREE.Group | null = null;
  /** The hem of the hunter's coat: hangs from the belt, blown and swung about. */
  private readonly hem: THREE.Group | null = null;
  private hemX = 0;
  private hemV = 0;
  private phase = 0;
  private stride = 0;
  /** Walking at all, 0..1: the feet take whole steps at any speed (`stride` is how lively the rest is). */
  private stepping = 0;
  private lean = 0;
  private action: { kind: RigAction; t: number; dur: number } | null = null;
  private time = 0;
  readonly jacket: THREE.MeshLambertMaterial;
  private readonly jacketDark: THREE.MeshLambertMaterial;
  /** The one material of the baked mesh (vertex colours). */
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });

  /** `bareHands`: for our own eyes, milking a cow: hands closed, and no chest in the way of looking down at them. */
  constructor(readonly kind: "survivor" | "hunter", color: number, bareHands = false) {
    const hunter = kind === "hunter";
    this.jacket = lambert(hunter ? 0x241a17 : color);
    this.jacketDark = lambert(new THREE.Color(hunter ? 0x241a17 : color).multiplyScalar(0.62).getHex());
    this.time = (color % 97) / 5; // no two breathe in step
    const scale = this.scale = hunter ? 1.06 : 1;
    const sleeve = hunter ? COAT : this.jacket;
    const tints: PartOptions["tints"] = { fabric: this.jacket.color };
    const own = hunter ? "hunter" : "survivor";

    // Legs (hip pivots at 0.86 m): thigh, shin, boot.
    const leg = (side: number) => {
      const mirror = side < 0;
      const hip = pivot(side * 0.1, 0, 0), knee = pivot(0, -0.4, 0), foot = pivot(0, -0.4, 0);
      hip.add(knee, ...part(`${own}.thigh`, () => [
        mesh(box(0.15, 0.4, 0.15, 0, -0.2), hunter ? TROUSERS : DENIM),
        ...(hunter ? [] : [mesh(box(0.1, 0.09, 0.02, 0, -0.38, -0.08), KNEE)])], { mirror, bind: limb(hip, null, { bone: knee, at: -0.4, r: 0.06 }) }));
      knee.add(foot, ...part(`${own}.shin`, () => [mesh(box(0.13, 0.4, 0.13, 0, -0.2), hunter ? TROUSERS : DENIM)],
        { mirror, bind: limb(knee, { bone: hip, r: 0.06 }, { bone: foot, at: -0.4, r: 0.04 }) }));
      foot.add(...part(`${own}.foot`, () => [
        mesh(box(0.14, 0.09, 0.25, 0, -0.035, -0.045), BOOTS),
        mesh(box(0.15, 0.025, 0.26, 0, -0.0825, -0.045), SOLE),
        mesh(box(0.13, 0.05, 0.05, 0, -0.045, -0.16), BOOTS)], { mirror, bind: limb(foot, { bone: knee, r: 0.04 }) }));
      return { hip, knee, foot };
    };
    const l = leg(-1), r = leg(1);
    this.legL = l.hip; this.legR = r.hip; this.kneeL = l.knee; this.kneeR = r.knee; this.footL = l.foot; this.footR = r.foot;

    // Arms (shoulder pivots at the top of the torso): sleeve, cuff, hand.
    const arm = (side: number) => {
      const mirror = side < 0;
      const hand = new THREE.Group();
      hand.add(...part(bareHands ? "survivor.fist" : hunter && side > 0 ? "hunter.fist" : `${own}.hand`, () => {
        if (!bareHands) return [mesh(box(0.095, 0.11, 0.1, 0, -0.055), hunter ? LEATHER : SKIN)];
        // Palm, curled fingers and a thumb on the inside.
        const shapes = [mesh(box(0.085, 0.065, 0.085, 0, -0.035), SKIN), mesh(box(0.03, 0.06, 0.035, -side * 0.05, -0.045, -0.03), SKIN)];
        for (let i = 0; i < 4; i++) shapes.push(mesh(box(0.08, 0.018, 0.095, 0, -0.07 - i * 0.0005, -0.004).translate(0, -i * 0.0185, 0), i % 2 ? KNUCKLE : SKIN));
        return shapes;
      }, { mirror }));
      const shoulder = pivot(side * (hunter ? 0.3 : 0.26), 0.5, 0), elbow = pivot(0, -0.3, 0, pivot(0, -0.28, 0, hand));
      elbow.add(...part(`${own}.forearm`, () => [
        mesh(box(0.1, 0.28, 0.1, 0, -0.14), sleeve),
        mesh(box(0.11, 0.045, 0.11, 0, -0.255), hunter ? COAT_DARK : this.jacketDark)], { mirror, tints, bind: limb(elbow, { bone: shoulder, r: 0.05 }) }));
      shoulder.add(elbow, ...part(`${own}.arm`, () => [
        mesh(box(0.115, 0.3, 0.115, 0, -0.15), sleeve),
        mesh(box(0.13, 0.08, 0.13, 0, -0.02), hunter ? COAT : this.jacketDark)], { mirror, tints, bind: limb(shoulder, null, { bone: elbow, at: -0.3, r: 0.05 }) }));
      return { shoulder, elbow, hand };
    };
    const al = arm(-1), ar = arm(1);
    this.armL = al.shoulder; this.armR = ar.shoulder; this.elbowL = al.elbow; this.elbowR = ar.elbow;

    // Head (pivot at the neck). The face is the -z side.
    this.head = pivot(0, 0.54, 0, ...part(`${own}.head`, () => {
      const shapes: THREE.Object3D[] = [
        mesh(box(0.22, 0.23, 0.22, 0, 0.125), hunter ? PALE : SKIN),
        mesh(box(0.03, 0.06, 0.05, -0.115, 0.12), hunter ? PALE : SKIN), // ears
        mesh(box(0.03, 0.06, 0.05, 0.115, 0.12), hunter ? PALE : SKIN),
      ];
      if (hunter) shapes.push(
        mesh(box(0.54, 0.03, 0.54, 0, 0.255), HAT),
        mesh(box(0.27, 0.17, 0.27, 0, 0.35), HAT),
        mesh(box(0.28, 0.04, 0.28, 0, 0.29), HAT_BAND),
        // A cloth wrapped over the mouth and jaw, up to just under the eyes.
        mesh(box(0.235, 0.1, 0.235, 0, 0.055), WRAP),
        mesh(box(0.08, 0.12, 0.03, 0.05, -0.02, -0.11), WRAP), // loose end hanging down
      );
      else shapes.push(
        mesh(box(0.035, 0.05, 0.04, 0, 0.09, -0.125), SKIN), // nose
        mesh(box(0.03, 0.035, 0.012, -0.045, 0.13, -0.112), KNEE), // eyes
        mesh(box(0.03, 0.035, 0.012, 0.045, 0.13, -0.112), KNEE),
        // Felt hat with a band in the player's colour.
        mesh(box(0.4, 0.02, 0.46, 0, 0.2), FELT),
        mesh(box(0.23, 0.04, 0.25, 0, 0.23), this.jacket),
        mesh(box(0.21, 0.08, 0.23, 0, 0.29), FELT),
      );
      return shapes;
    }, { tints }));
    // The hunter's eyes: embers with a hot middle, narrowed to slits by the model's lids.
    if (hunter) this.head.add(eyes([-1, 1].flatMap((side): Array<[THREE.BufferGeometry, number]> => [
      [new THREE.SphereGeometry(0.0172, 10, 6, Math.PI * 1.5 - 1.15, 2.3, 0.95, 1.25).translate(side * 0.0385, 0.147, -0.0845), EMBER],
      [new THREE.CircleGeometry(0.0062, 10).rotateY(Math.PI - side * 0.1).translate(side * 0.0395, 0.146, -0.1022), EMBER_HOT]])));

    // Torso (in the chest, so it bends and twists with it), sharing its lowest part with the hips.
    const chest = this.chest = pivot(0, 0, 0, this.head, this.armL, this.armR), hips = this.hips = pivot(0, 0.86, 0);
    const waist = (depth: number): Binder => (p, add) => { const k = clamp01(0.5 - p.y / depth); add(hips, k); add(chest, 1 - k); };
    if (!bareHands) chest.add(...part(`${own}.torso`, () => [
      mesh(box(0.1, 0.06, 0.1, 0, 0.53), hunter ? PALE : SKIN), // neck
      ...(hunter ? [
        mesh(box(0.5, 0.62, 0.28, 0, 0.31), COAT),
        mesh(box(0.38, 0.15, 0.3, 0, 0.6), COAT_DARK), // raised collar
        mesh(box(0.52, 0.06, 0.3, 0, 0.04), LEATHER), // belt
        mesh(box(0.06, 0.05, 0.01, 0, 0.04, -0.152), BRASS),
        mesh(box(0.04, 0.6, 0.01, 0, 0.32, -0.142), COAT_DARK), // front opening
        ...[0.18, 0.32, 0.46].map((y) => mesh(box(0.035, 0.035, 0.012, 0.05, y, -0.146), BRASS)),
      ] : [
        mesh(box(0.38, 0.5, 0.22, 0, 0.27), this.jacket),
        mesh(box(0.22, 0.07, 0.25, 0, 0.51), this.jacket), // neckerchief
        mesh(box(0.13, 0.4, 0.24, -0.135, 0.26), LEATHER), // waistcoat
        mesh(box(0.13, 0.4, 0.24, 0.135, 0.26), LEATHER),
        mesh(box(0.39, 0.05, 0.235, 0, 0), LEATHER), // belt
        mesh(box(0.08, 0.05, 0.01, 0, 0, -0.12), BRASS),
      ])], { tints, bind: waist(hunter ? 0.24 : 0.2) }));
    // Pelvis and (hunter) coat skirt hang from the hips, not the chest.
    hips.add(chest, this.legL, this.legR);
    if (hunter) {
      const hem = this.hem = pivot(0, 0, 0), legL = this.legL, legR = this.legR, kneeL = this.kneeL, kneeR = this.kneeR, armL = this.armL, armR = this.armR;
      hips.add(hem);
      hem.add(...part("hunter.skirt", () => [mesh(box(0.52, 0.55, 0.3, 0, -0.27), COAT)], { bind: (p, add) => {
        if (p.y > -0.04) return waist(0.24)(p, add);
        // Lower down it is pushed by the thighs, each side by its own, and swings from the belt.
        const low = Math.min(1, (-0.04 - p.y) / 0.32), legs = 0.88 * low, right = smooth(clamp01(0.5 + p.x / 0.3));
        // Behind, the hem lies over the calves (four bones at most, so there the swing goes to the legs).
        const calf = 0.65 * clamp01((-0.36 - p.y) / 0.2) * clamp01(p.z / 0.1);
        if (calf > 0) {
          add(legL, (1 - calf) * (1 - right)); add(legR, (1 - calf) * right); add(kneeL, calf * (1 - right)); add(kneeR, calf * right);
          return;
        }
        add(legL, legs * (1 - right)); add(legR, legs * right); add(hem, (1 - legs) * low); add(hips, (1 - legs) * (1 - low));
      } }));
      // The cape lies over the shoulders and lifts with the arms.
      chest.add(...part("hunter.cape", () => [], { bind: (p, add) => {
        const k = 0.5 * smooth(clamp01((Math.abs(p.x) - 0.17) / 0.2)) * clamp01((0.6 - p.y) / 0.12);
        add(p.x < 0 ? armL : armR, k); add(chest, 1 - k);
      } }));
      // The club in the right hand, angled forward: wooden haft, heavy head, an iron band and studs, hanging angled forward.
      this.club = pivot(HELD.x, HELD.y, HELD.z, ...part("hunter.club", () => [
        mesh(box(0.07, 0.78, 0.07, 0, -0.39), WOOD),
        mesh(box(0.14, 0.24, 0.14, 0, -0.78), WOOD),
        mesh(box(0.155, 0.045, 0.155, 0, -0.69), IRON),
        mesh(box(0.17, 0.03, 0.03, 0, -0.8), IRON),
        mesh(box(0.03, 0.03, 0.17, 0, -0.86), IRON)]));
      this.club.rotation.x = HELD_AT;
      ar.hand.add(this.club);
    } else hips.add(...part("survivor.pelvis", () => [mesh(box(0.36, 0.12, 0.2, 0, -0.03), DENIM)]));
    this.root.add(this.hips);
    this.skin();
    this.root.scale.setScalar(scale);
  }
  private readonly scale: number;

  /**
   * Bakes every lit part into one skinned mesh (one draw call per character
   * instead of dozens). The pivot groups stay as the "bones": each part is
   * rigidly bound (weight 1) to the pivot it hangs from, so posing the pivots
   * poses the mesh exactly as the separate parts did. Unlit parts (the hunter's
   * ember eyes) stay as separate small meshes.
   */
  private skin(): void {
    // Generous fixed bounds: covers every pose (arms overhead, club swing, slumped, lying).
    bakeSkinned(this.root, this.material, new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2));
  }

  /** Seated blend 0..1 (bench). */
  private sit = 0;
  /** Seated at a steering wheel (the tractor): when sitting, the hands reach forward to it. */
  drive = false;
  /** On a horse's back, having got on from `mountSide` (1: its right); `mountPitch` is how far the horse tips (rad, nose up positive). */
  riding = false;
  mountPitch = 0;
  mountSide: 1 | -1 = -1;
  private ride = 0;
  /** How far the upper body is thrown against the horse's own tipping (rad), and how fast. */
  private whip = 0;
  private whipV = 0;
  /** Milking a cow: how far along (MilkingSet), or null. */
  milk: MilkPose | null = null;
  private milkK = 0;
  private readonly lastMilk: MilkPose = { t: 0, drinkT: 0 };
  /** Over the hunter's shoulder: folded at the waist, limbs hanging. The rig's root is then at the hunter's feet (RemotePlayer.ride). */
  draped = false;
  private drape = 0;
  /** Someone is over the left shoulder (hunter): that arm holds their legs. */
  laden = false;
  private load = 0;
  /** Stunned: reeling on the spot, a hand to the head. */
  dazed = false;
  private daze = 0;
  /** Caged blend 0..1 (sitting on the floor against the bars). */
  private slump = 0;
  /** Collapse progress 0..1 (downed): drops to the knees, then falls forward onto the ground. */
  private fall = 0;
  /** Downed and moving: how much of the crawl cycle plays (0..1), and its phase. */
  private crawl = 0;
  private crawlPhase = 0;

  /** For a body seen through its own eyes. */
  hideHead(): void {
    this.head.scale.setScalar(1e-3);
    this.ownEyes = true;
  }
  private ownEyes = false;

  /** Where the eyes are (world). */
  eye(out: THREE.Vector3): void {
    this.head.updateWorldMatrix(true, false);
    out.set(0, 0.14, -0.1).multiplyScalar(this.ownEyes ? 1e3 : 1).applyMatrix4(this.head.matrixWorld);
  }

  /** One-shot actions (attack swing, slam, scan, a hit). */
  play(kind: RigAction): void {
    const dur = { swing: 0.34, slam: 0.6, scan: 1.0, flinch: 0.35, thrown: 1.5 }[kind];
    this.action = { kind, t: 0, dur };
  }

  /**
   * `speed`: horizontal m/s; `airborne`; `slumped`: sitting caged; `seated`: standing
   * still on a bench seat, so the character sits on it; `downed`: collapses (and gets
   * back up, faster, when it clears). Signs follow the orientation notes at the top.
   */
  update(dt: number, speed: number, airborne: boolean, slumped: boolean, seated = false, downed = false): void {
    this.time += dt;
    const sprint = speed > 5.5;
    const moving = speed > 0.3;
    this.stride += ((moving ? Math.min(1, speed / 4.5) : 0) - this.stride) * Math.min(1, dt * 8);
    this.stepping += ((moving ? 1 : 0) - this.stepping) * Math.min(1, dt * 10);
    const pace = speed / this.scale, cycle = cycleAt(pace), reachOut = Math.min(1, 0.45 + 0.2 * pace), rush = clamp01((pace - 3) / 4);
    this.phase = (this.phase + dt * (moving ? (pace / cycle) * Math.PI * 2 : 0)) % (Math.PI * 2);
    this.lean += ((sprint ? 0.24 : moving ? 0.09 : 0) - this.lean) * Math.min(1, dt * 6);
    const breath = Math.sin(this.time * 2.1), breathe = breath * 0.012;
    const still = 1 - this.stride;

    // Walk / run cycle. The hips sink as they pass over the standing foot and rise between steps.
    const planted = (Math.PI * (LAND + LEAVE) * reachOut) / cycle, step = Math.cos(this.phase - planted);
    const swayX = -0.022 * step * this.stride + Math.sin(this.time * 0.45) * 0.014 * still * (1 - this.fall);
    let bob = (-0.06 - (0.018 + 0.02 * rush) * Math.cos(2 * (this.phase - planted))) * this.stride, hipsY = 0;
    const footAt = (phase: number) => stepLeg(phase, cycle, rush, reachOut);
    const fl = footAt(this.phase), fr = footAt(this.phase + Math.PI);
    const solve = (f: { ahead: number; up: number }) => legTo(f.ahead * this.stepping, HIP_UP + bob - f.up * this.stepping);
    const sl = solve(fl), sr = solve(fr);
    let legL = sl.leg, legR = sr.leg, kneeL = sl.knee, kneeR = sr.knee;
    // Each sole lies as the step asks; `flat` lets go of that for poses off the ground.
    let flat = 1, toes = 0;
    // The arms swing opposite the legs, a little late, the elbow closing as the hand comes forward.
    const reachArm = Math.cos(this.phase - 0.35), swingArm = this.stride * mix(0.42, 0.85, rush);
    let armL = -reachArm * swingArm, armR = reachArm * swingArm * (this.club ? 0.6 : 1);
    const bendArm = 0.15 + this.stride * mix(0.35, 1.15, rush);
    let elbowL = bendArm - reachArm * 0.3 * swingArm, elbowR = bendArm + reachArm * 0.3 * swingArm;
    let chestX = -this.lean, chestY = 0, headY = 0, headX = this.lean * 0.75;
    // Idle: arms hang with a slight bend and sway with the breath; now and then a look to one side.
    armL += still * (0.05 + breathe * 1.5);
    armR += still * (0.05 + breathe * 1.5);
    const calm = this.ownEyes ? 0 : still;
    const glance = Math.sin(this.time * 0.37) * Math.sin(this.time * 0.83 + 1);
    headY += calm * Math.sign(glance) * smooth(clamp01(Math.abs(glance) * 2.2 - 0.7)) * 0.45;
    headX += calm * (0.03 * Math.sin(this.time * 0.6) - 0.02);
    this.air += ((airborne ? 1 : 0) - this.air) * Math.min(1, dt * 14);
    if (this.air > 0.01) {
      // Tucked: one knee up, the other leg trailing, arms out and forward for balance.
      const k = this.air;
      legL = mix(legL, 0.75, k); legR = mix(legR, -0.1, k); kneeL = mix(kneeL, -1.05, k); kneeR = mix(kneeR, -0.65, k);
      armL = mix(armL, 0.6, k); armR = mix(armR, 0.35, k); elbowL = mix(elbowL, 0.7, k); elbowR = mix(elbowR, 0.6, k);
      bob *= 1 - k; flat *= 1 - k; toes = mix(toes, -0.35, k);
    }

    // Caged: sitting on the floor against the bars, legs out in front, knees a little
    // up, forearms on the knees, slumped forward with the head down.
    this.slump += ((slumped ? 1 : 0) - this.slump) * Math.min(1, dt * 5);
    if (this.slump > 0.01) {
      const k = this.slump;
      hipsY = mix(hipsY, -0.72, k);
      legL = mix(legL, 1.75, k); legR = mix(legR, 1.7, k);
      kneeL = mix(kneeL, -0.55, k); kneeR = mix(kneeR, -0.45, k);
      armL = mix(armL, 0.7, k); armR = mix(armR, 0.65, k);
      elbowL = mix(elbowL, 0.8, k); elbowR = mix(elbowR, 0.8, k);
      chestX = mix(chestX, -0.3, k);
      headX = mix(headX, -0.55, k);
      bob *= 1 - k; flat *= 1 - k;
    }

    // Bench: the feet are on the seat, so the hips drop onto it, thighs go forward and
    // the shins hang down over the front edge; hands rest on the thighs.
    this.sit += ((seated && !airborne && !slumped ? 1 : 0) - this.sit) * Math.min(1, dt * 6);
    if (this.sit > 0.01) {
      const k = this.sit;
      hipsY = mix(hipsY, -0.74, k);
      legL = mix(legL, 1.45, k); legR = mix(legR, 1.45, k);
      kneeL = mix(kneeL, -1.45, k); kneeR = mix(kneeR, -1.45, k);
      armL = mix(armL, 0.45, k); armR = mix(armR, 0.45, k);
      elbowL = mix(elbowL, 0.7, k); elbowR = mix(elbowR, 0.7, k);
      chestX = mix(chestX, -0.08, k);
      if (this.drive) {
        armL = mix(armL, 1.0, k); armR = mix(armR, 1.0, k);
        elbowL = mix(elbowL, 0.35, k); elbowR = mix(elbowR, 0.35, k);
        chestX = mix(chestX, -0.18, k);
      }
      bob *= 1 - k; flat *= 1 - k;
    }

    // Astride a horse: up from one side with the far leg swung over its croup, then sitting deep with one
    // hand on the reins and the other thrown up for balance. The body answers the horse late, like a rider's:
    // back as it kicks, forward as it rears. Boots and hand are put in place by `astride`.
    this.ride = Math.min(1, Math.max(0, this.ride + (this.riding ? dt / 0.5 : -dt / 0.2)));
    let splayL = 0, splayR = 0, inL = 0, inR = 0;
    if (this.ride > 0) {
      const k = smooth(Math.min(1, this.ride * 2.5)), p = this.mountPitch, h = Math.min(dt, 0.04), up = smooth(clamp01((this.ride - 0.75) * 4));
      this.whipV += ((-0.95 * Math.min(p, 0.6) - this.whip) * 210 - this.whipV * 15) * h;
      this.whip += this.whipV * h;
      const wild = Math.min(1, Math.abs(p) * 2.5), wave = up * (0.35 + 0.65 * wild) * (1 - smooth(clamp01((p - 0.45) * 4))), over = Math.sin(Math.PI * clamp01((this.ride - 0.3) / 0.6));
      const farL = this.mountSide > 0 ? over : 0, farR = this.mountSide < 0 ? over : 0;
      legL = mix(legL, 1.05 - 1.5 * farL, k); legR = mix(legR, 1.05 - 1.5 * farR, k);
      kneeL = mix(kneeL, -1.0, k); kneeR = mix(kneeR, -1.0, k);
      splayL = -0.6 * k - 0.95 * farL; splayR = 0.6 * k + 0.95 * farR;
      armL = mix(armL, 1.0, k); elbowL = mix(elbowL, 0.7, k);
      armR = mix(armR, mix(1.15, 2.25 - this.whip * 0.9, wave), k); elbowR = mix(elbowR, mix(0.5, 0.75 + 0.02 * this.whipV, wave), k);
      inR = mix(0.05, -0.55, wave) * k;
      chestX = mix(chestX, -0.12 + this.whip - 0.35 * over, k);
      chestY = mix(chestY, 0.14 * wave + 0.012 * this.whipV, k);
      // The eyes stay on the horse's ears.
      headX = mix(headX, 0.05 - (0.65 * p + this.whip) * 0.6, k); headY *= 1 - k;
      bob *= 1 - k; flat *= 1 - k;
    } else this.whip = this.whipV = 0;

    // Milking: low on the stool, knees apart round the bucket, leaning in, the hands pulling in turn;
    // then the bucket comes up between both hands and is tipped back.
    if (this.milk) { this.lastMilk.t = this.milk.t; this.lastMilk.drinkT = this.milk.drinkT; }
    this.milkK = Math.min(1, Math.max(0, this.milkK + (this.milk ? dt / 0.6 : -dt / 0.35)));
    if (this.milkK > 0) {
      const k = smooth(this.milkK), b = bucketPose(this.lastMilk), tug = pull(this.lastMilk);
      const hip = COW.stoolHeight + 0.1, lean = 0.25 - 0.3 * b.up - 0.08 * b.tip;
      hipsY = mix(hipsY, hip - 0.86, k);
      legL = mix(legL, 1.62, k); legR = mix(legR, 1.62, k);
      kneeL = mix(kneeL, -1.5, k); kneeR = mix(kneeR, -1.5, k);
      splayL = mix(splayL, -0.55, k); splayR = mix(splayR, 0.55, k);
      chestX = mix(chestX, -lean, k); chestY = mix(chestY, 0, k);
      headX = mix(headX, mix(-0.35, 0.1 + 0.25 * b.tip, b.up), k);
      const hand = (i: number) => {
        const side = i ? 1 : -1, down = tug.hand === i ? tug.k * 0.045 : 0;
        // Round the bucket's sides, a little under its rim.
        const grip = { x: side * (BUCKET.radius + 0.03), y: b.y + 0.16 * Math.cos(b.tip), ahead: b.ahead - 0.16 * Math.sin(b.tip) };
        const held = Math.min(1, this.lastMilk.drinkT / 0.2);
        return reachFor(side, hip, lean, mix(side * TEAT.side, grip.x, held), mix(TEAT.y + 0.03 - down, grip.y, held), mix(TEAT.ahead - 0.02, grip.ahead, held));
      };
      const l = hand(0), r = hand(1);
      armL = mix(armL, l.arm, k); elbowL = mix(elbowL, l.elbow, k); inL = l.inward * k;
      armR = mix(armR, r.arm, k); elbowR = mix(elbowR, r.elbow, k); inR = r.inward * k;
      headY *= 1 - k;
      bob *= 1 - k; flat *= 1 - k;
    }

    // Downed: knees buckle (first 40%), then the body tips forward onto the ground,
    // arms thrown out past the head, face turned to the side.
    this.fall = Math.min(1, Math.max(0, this.fall + (downed ? dt / 1.1 : -dt / 0.6)));
    let tipX = 0, twist = 0, inHead = 0;
    if (this.fall > 0) {
      const k = smooth(Math.min(1, this.fall / 0.4));
      const tip = smooth(Math.max(0, (this.fall - 0.4) / 0.6));
      // Kneeling: thighs straight down, shins back along the ground (hips 0.4 m lower);
      // lying: legs straight out behind, hips at the ground.
      hipsY = mix(hipsY, mix(-0.4, -0.74, tip), k);
      legL = mix(legL, -0.08 * tip, k);
      legR = mix(legR, 0.06 * tip, k);
      kneeL = mix(kneeL, mix(-1.55, -0.2, tip), k);
      kneeR = mix(kneeR, mix(-1.55, -0.1, tip), k);
      armL = mix(armL, mix(0.25, 2.95, tip), k);
      armR = mix(armR, mix(0.2, 2.85, tip), k);
      elbowL = mix(elbowL, mix(0.4, 0.3, tip), k);
      elbowR = mix(elbowR, mix(0.4, 0.9, tip), k);
      // On the ground the elbows point outward, so the forearms lie flat.
      twist = 1.25 * tip * k;
      chestX = mix(chestX, -0.3 * (1 - tip), k);
      headX = mix(headX, mix(-0.5, 0.45, tip), k);
      headY = mix(headY, 0.7 * tip, k);
      bob *= 1 - k; flat *= 1 - k;
      toes = mix(toes, -1.35, k);
      tipX = -1.45 * tip * k;
      // A downed character does nothing else.
      if (this.fall > 0.2) this.action = null;
      // Crawling (lying down and moving): the arms reach out in turn and pull, elbows
      // bending as each hand drags back; the opposite knee draws up to push; the hips
      // roll toward the pushing leg and the face turns forward to see where it's going.
      const lying = tip * k;
      // Only at crawling pace: a carried body (also "downed") moves at the hunter's walking speed.
      const crawling = downed && speed > 0.08 && speed < 1.6;
      this.crawl += ((crawling ? Math.min(1, speed / 0.6) : 0) * lying - this.crawl) * Math.min(1, dt * 6);
      this.crawlPhase += dt * (speed / 0.6) * Math.PI;
      if (this.crawl > 0.01) {
        const c = this.crawl, cs = Math.sin(this.crawlPhase), cc = Math.cos(this.crawlPhase);
        armL = mix(armL, 2.72 + 0.33 * cs, c);
        armR = mix(armR, 2.72 - 0.33 * cs, c);
        elbowL = mix(elbowL, 0.25 + 1.1 * Math.max(0, -cs), c);
        elbowR = mix(elbowR, 0.25 + 1.1 * Math.max(0, cs), c);
        legL = mix(legL, 0.25 * Math.max(0, -cs), c);
        legR = mix(legR, 0.25 * Math.max(0, cs), c);
        kneeL = mix(kneeL, -0.2 - 0.9 * Math.max(0, -cs), c);
        kneeR = mix(kneeR, -0.2 - 0.9 * Math.max(0, cs), c);
        headY = mix(headY, 0.12 * cc, c);
        headX = mix(headX, 0.75, c);
        chestY = 0.08 * cs * c;
      }
    } else {
      this.crawl = 0;
    }

    // Carried: belly down across the hunter's shoulder. The upper body hangs down their back and the legs
    // down their front, all of it knocked about by the hunter's steps.
    this.drape = Math.min(1, Math.max(0, this.drape + (this.draped ? dt / 0.35 : -dt / 0.2)));
    if (this.drape > 0) {
      const k = smooth(this.drape), t = this.time, jog = Math.sin(t * 9) * Math.min(1, speed / 3);
      hipsY = mix(hipsY, DRAPED_Y - HIPS_Y + 0.012 * jog, k);
      tipX = mix(tipX, -1.75, k);
      legL = mix(legL, 1.62 + 0.06 * jog, k); legR = mix(legR, 1.5 - 0.06 * jog, k);
      kneeL = mix(kneeL, -0.35, k); kneeR = mix(kneeR, -0.2, k);
      chestX = mix(chestX, -0.85 + 0.04 * jog, k); chestY = mix(chestY, 0.05 * Math.sin(t * 1.3), k);
      armL = mix(armL, 2.75 + 0.12 * jog, k); armR = mix(armR, 2.6 - 0.12 * jog, k);
      elbowL = mix(elbowL, 0.25, k); elbowR = mix(elbowR, 0.4, k);
      twist = mix(twist, 0, k);
      headX = mix(headX, -0.25 + 0.05 * jog, k); headY = mix(headY, 0.12 * Math.sin(t * 0.9), k);
      bob *= 1 - k; flat *= 1 - k; toes = mix(toes, -0.9, k);
    }

    this.load = Math.min(1, Math.max(0, this.load + (this.laden ? dt / 0.3 : -dt / 0.2)));
    if (this.load > 0) {
      const k = smooth(this.load);
      armL = mix(armL, 0.75, k); elbowL = mix(elbowL, 1.55, k); inHead = 0.12 * k;
      chestX = mix(chestX, -0.1 - this.lean, k);
    }

    // Stunned: the hips go round one way and the shoulders the other, the head lolls, one hand holds it.
    this.daze = Math.min(1, Math.max(0, this.daze + (this.dazed ? dt / 0.2 : -dt / 0.35)));
    let reelX = 0, loll = 0;
    if (this.daze > 0) {
      const k = smooth(this.daze), t = this.time;
      reelX = 0.05 * Math.sin(t * 2.6) * k;
      hipsY -= 0.05 * k;
      chestX = mix(chestX, -0.24 + 0.1 * Math.cos(t * 2.6), k); chestY = mix(chestY, 0.16 * Math.sin(t * 2.6 + 0.8), k);
      headX = mix(headX, -0.3 + 0.16 * Math.sin(t * 2.6), k); headY = mix(headY, 0, k);
      loll = 0.24 * Math.sin(t * 2.6 + 1.2) * k;
      armL = mix(armL, 2.0, k); elbowL = mix(elbowL, 2.1, k); inHead = 0.5 * k;
      armR = mix(armR, 0.12 + 0.12 * Math.sin(t * 2.6), k); elbowR = mix(elbowR, 0.12, k);
    }

    // One-shot actions override the upper body.
    let brace = 0;
    const a = this.action;
    if (a) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      if (a.kind === "swing") {
        // Club heaved up over the shoulder, the body turning back with it; then down and across in
        // front, hips first, the shoulders following, and through to the other side.
        const up = smooth(clamp01(k / 0.3)), hit = clamp01((k - 0.3) / 0.7), down = hit * hit * (1.9 - 0.9 * hit);
        const from = armR;
        armR = k < 0.3 ? mix(from, 2.75, up) : mix(2.75, 0.4, down);
        elbowR = k < 0.3 ? mix(elbowR, 1.25, up) : mix(1.25, 0.12, smooth(clamp01(hit * 1.5)));
        inR = mix(-0.35 * up, 0.55, down);
        armL = mix(armL, mix(0.75, -0.55, down), up); elbowL = mix(elbowL, 0.8, up);
        chestY = mix(-0.5 * up, 0.55, down);
        chestX = -this.lean + mix(0.14 * up, -0.34, down);
        headY = -chestY * 0.8; headX = mix(headX, 0.12, down);
        hipsY -= 0.06 * down;
        brace = 0.8 * up * (1 - this.stride);
      } else if (a.kind === "slam") {
        // No wind-up: both arms strike down from overhead at once (bent forward, knees
        // giving), the blow runs back up through the body, hold, recover.
        const down = clamp01(k / 0.15), rec = smooth(clamp01((k - 0.6) / 0.4));
        const jolt = k > 0.15 ? Math.sin((k - 0.15) * 40) * Math.exp(-(k - 0.15) * 14) : 0;
        const hold = 1 - rec;
        armL = armR = mix(mix(2.9, 0.62, down) + 0.22 * jolt, armR, rec);
        elbowL = elbowR = mix(0.3, 0.2, rec);
        inL = inR = 0.42 * hold;
        chestX = -this.lean - (0.72 * down - 0.1 * jolt) * hold;
        headX = mix(0.45 * down, headX, rec);
        hipsY -= (0.2 * down - 0.03 * jolt) * hold;
        brace = down * hold;
      } else if (a.kind === "scan") {
        // Arm raised forward, head sweeping side to side.
        armL = 1.6 * Math.sin(Math.PI * k);
        elbowL = 0.2;
        headY = Math.sin(k * Math.PI * 2) * 0.6;
      } else if (a.kind === "flinch") {
        // Knocked back: chest and head jerk backward, arms come up.
        const f = Math.sin(Math.PI * k);
        chestX = -this.lean + 0.35 * f;
        headX = 0.3 * f;
        armL += 0.6 * f; armR += 0.6 * f;
        elbowL += 0.8 * f; elbowR += 0.8 * f;
      } else if (a.kind === "thrown") {
        // Off a horse: over backwards with everything flailing, flat on the back, then up again.
        const down = smooth(Math.min(1, k / 0.28)), up = smooth(Math.max(0, (k - 0.62) / 0.38)), f = down * (1 - up);
        const flail = Math.sin(a.t * 22) * (1 - smooth(Math.min(1, k / 0.45)));
        tipX = 1.45 * f;
        hipsY = -0.72 * f;
        bob *= 1 - f; flat *= 1 - f;
        // The legs go up and over first, then drop.
        const high = 0.95 * (1 - smooth(Math.min(1, Math.max(0, k - 0.42) / 0.3)));
        legL = mix(legL, 0.5 + high + 0.5 * flail, f); legR = mix(legR, 0.25 + high - 0.5 * flail, f);
        kneeL = mix(kneeL, -0.7, f); kneeR = mix(kneeR, -0.35, f);
        armL = mix(armL, 1.5 + flail, f); armR = mix(armR, 1.3 - flail, f);
        elbowL = mix(elbowL, 0.4, f); elbowR = mix(elbowR, 0.5, f);
        headX = mix(headX, -0.25, f);
      }
      if (k >= 1) this.action = null;
    }

    // A blow is struck from a wide stance: left foot forward, right foot back, soles down.
    if (brace > 0 && flat > 0.5) {
      const down = HIP_UP + bob + hipsY, a = legTo(0.24, down), b = legTo(-0.26, down);
      legL = mix(legL, a.leg, brace); kneeL = mix(kneeL, a.knee, brace);
      legR = mix(legR, b.leg, brace); kneeR = mix(kneeR, b.knee, brace);
    }

    // The hips drop on the side of the lifted foot and turn with the forward leg; the shoulders turn
    // the other way and the head stays on where it is going.
    const go = this.stride * (1 - this.fall) * flat * (1 - this.air);
    const roll = -0.05 * step * go, yaw = -0.09 * Math.cos(this.phase) * go;
    const turn = Math.cos(this.phase - 0.25) * mix(0.16, 0.26, rush) * go;
    const crawlRoll = Math.sin(this.crawlPhase) * 0.09 * this.crawl;
    this.hips.position.set(swayX * flat + reelX, HIPS_Y + bob + hipsY, 0);
    this.hips.rotation.set(tipX, yaw, roll + crawlRoll);
    this.chest.rotation.set(chestX + breathe * 0.8, chestY - yaw + turn, -roll * 1.6);
    this.head.rotation.set(headX - breathe * 0.5, headY - turn * 0.85, roll * 0.6 + loll + Math.sin(this.phase * 2 - 0.5) * 0.02 * go * rush);
    // The legs undo the hips' sway, so the feet stay where they stand.
    const plumb = ((-swayX - reelX) / HIP_UP) * flat;
    this.legL.rotation.set(legL, -yaw, splayL + plumb - roll);
    this.legR.rotation.set(legR, -yaw, splayR + plumb - roll);
    this.kneeL.rotation.x = kneeL;
    this.kneeR.rotation.x = kneeR;
    const ankle = (pitch: number, leg: number, knee: number) => Math.min(0.7, Math.max(-1.4, (pitch * this.stepping - leg - knee) * flat + toes));
    this.footL.rotation.x = ankle(fl.pitch, legL, kneeL);
    this.footR.rotation.x = ankle(fr.pitch, legR, kneeR);
    const out = (0.06 + breathe * 0.8) * still + 0.05 * this.stride + 0.35 * this.air;
    const pose: ArmPose = [armL, inL + inHead - out * (1 - this.milkK), elbowL, armR, out * (1 - this.milkK) - inR, elbowR];
    // Out of a blow the arms come back by themselves: no jump from its last moment.
    if (this.action) { this.held = pose; this.release = 1; }
    else if (this.release > 0) {
      this.release = Math.max(0, this.release - dt / 0.18);
      const k = smooth(this.release);
      for (let i = 0; i < pose.length; i++) pose[i] = mix(pose[i]!, this.held[i]!, k);
    }
    this.armL.rotation.set(pose[0], -twist, pose[1]);
    this.armR.rotation.set(pose[3], twist, pose[4]);
    this.elbowL.rotation.x = pose[2];
    this.elbowR.rotation.x = pose[5];
    if (this.hem) {
      // The coat streams out behind and swings on after a stop (a damped spring).
      const want = (-0.1 * this.stride - 0.3 * rush * this.stride + 0.05 * step * this.stride) * flat;
      const h = Math.min(dt, 0.05);
      this.hemV += ((want - this.hemX) * 90 - this.hemV * 9) * h;
      this.hemX = Math.max(-0.7, Math.min(0.35, this.hemX + this.hemV * h));
      this.hem.rotation.set(this.hemX - chestX * 0.12 * flat, 0, -roll * 1.5 + Math.sin(this.time * 0.9) * 0.012);
    }
  }
  private air = 0;
  private release = 0;
  private held: ArmPose = [0, 0, 0, 0, 0, 0];

  /**
   * After `update`, with the root in the saddle: boots on the stirrup treads, left hand on the reins, as far as the
   * climb (`k`, from `side`) has got. `hand` is set to where that hand is.
   */
  astride(treads: readonly THREE.Object3D[], grip: THREE.Object3D, k: number, side: 1 | -1, hand: THREE.Vector3): void {
    this.root.updateWorldMatrix(true, true);
    const near = smooth(clamp01(k / 0.25)), far = smooth(clamp01((k - 0.78) / 0.2));
    const level = this.root.getWorldQuaternion(rootQ);
    for (const right of [false, true]) {
      const w = right === side > 0 ? near : far, s = right ? 1 : -1, hip = right ? this.legR : this.legL, knee = right ? this.kneeR : this.kneeL, foot = right ? this.footR : this.footL;
      if (w <= 0) continue;
      // The ball of the foot on the tread, heel down, toes a little out.
      footQ.setFromEuler(turnE.set(0.14, -s * 0.22, 0)).premultiply(level);
      treads[right ? 1 : 0]!.getWorldPosition(goal).add(at.set(0, 0.095, 0.075).multiplyScalar(this.scale).applyQuaternion(footQ));
      this.reachOut(hip, knee, HALF_LEG, HALF_LEG, goal, pole.set(s * 0.95, 0.25, -1), -1, w);
      foot.quaternion.slerp(knee.getWorldQuaternion(jointQ).invert().multiply(footQ), w);
    }
    this.reachOut(this.armL, this.elbowL, UPPER, FORE, grip.getWorldPosition(goal), pole.set(-0.7, -0.6, 0.5), 1, near);
    this.elbowL.localToWorld(hand.set(0, -FORE, 0));
  }

  /** Two bones reach for `to` (world), their joint toward `pole` (in the space of the first one's parent); `way`: which way the second bends. */
  private reachOut(first: THREE.Group, second: THREE.Group, a: number, b: number, to: THREE.Vector3, pole: THREE.Vector3, way: 1 | -1, weight: number): void {
    first.parent!.worldToLocal(at.copy(to)).sub(first.position);
    const d = Math.min(a + b - 0.004, Math.max(Math.abs(a - b) + 0.05, at.length()));
    at.normalize();
    pole.addScaledVector(at, -pole.dot(at)).normalize();
    axisX.crossVectors(at, pole).multiplyScalar(-way);
    const cos = (d * d + a * a - b * b) / (2 * d * a);
    axisY.copy(at).multiplyScalar(-cos).addScaledVector(pole, -Math.sqrt(Math.max(0, 1 - cos * cos)));
    axisZ.crossVectors(axisX, axisY);
    first.quaternion.slerp(jointQ.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ)), weight);
    second.rotation.x = mix(second.rotation.x, way * Math.acos(Math.min(1, Math.max(-1, (d * d - a * a - b * b) / (2 * a * b)))), weight);
    first.updateWorldMatrix(false, true);
  }

  /** Head pitch follows the view a little (looking up tips the head back). */
  look(pitch: number): void {
    this.head.rotation.x += pitch * 0.5;
  }

  get busy(): RigAction | null {
    return this.action?.kind ?? null;
  }

  dispose(): void {
    this.jacket.dispose();
    this.jacketDark.dispose();
    this.material.dispose();
    this.root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).geometry.dispose(); });
    this.root.removeFromParent();
  }
}
