import * as THREE from "three";
import { COW } from "@niddynight/shared";
import { BUCKET, TEAT, bucketPose, pull, type MilkPose } from "./milkPose.js";
import { bakeSkinned } from "./bakeSkinned.js";

/**
 * Procedural low-poly characters with code-driven animation (Milestone 7).
 * No skeleton or animation files: a small hierarchy of boxes with pivots at
 * the hips, shoulders, elbows and knees, posed every frame from the
 * character's movement and state. Parts are baked into one skinned mesh per character (one draw call).
 *
 *  - Survivor: a work jacket in the player's colour (collar, zip, pockets, belt), a
 *    knit cap, aviator-style goggles over the eyes, a small backpack, gloves, dark
 *    trousers and soled boots.
 *  - Hunter: a little taller, a long dark coat with a raised collar, buttons and belt,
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
 * States: idle (breathing), walk, sprint (bigger stride, forward lean, wobble), air,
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
const KNEE = lambert(0x24232b);
const BOOTS = lambert(0x241c16);
const SOLE = lambert(0x4a3e33);
const GLOVE = lambert(0x2c2622);
const LEATHER = lambert(0x3a2a1e);
const BRASS = lambert(0x8a7340);
const ZIP = lambert(0x9aa0a8);
const STRAP = lambert(0x1c1a1a);
const FRAME = lambert(0x3c3f44);
const PACK = lambert(0x3d3a2b);
const COAT = lambert(0x241a17);
const COAT_DARK = lambert(0x1a1210);
const HAT = lambert(0x1b1614);
const HAT_BAND = lambert(0x4a1612);
const WRAP = lambert(0x1e1918);
const WOOD = lambert(0x4a3524);
const IRON = lambert(0x55575c);
/** Unlit parts (kept out of the baked mesh so they glow faintly in the dark). */
const EMBER = new THREE.MeshBasicMaterial({ color: 0xff5a2a });
const LENS = new THREE.MeshBasicMaterial({ color: 0x4f9fb0 });

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(...kids);
  return g;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** Shoulders and arms as built below (m). */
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
  private readonly club: THREE.Group | null = null;
  private phase = 0;
  private stride = 0;
  private lean = 0;
  private action: { kind: RigAction; t: number; dur: number } | null = null;
  private time = 0;
  readonly jacket: THREE.MeshLambertMaterial;
  private readonly jacketDark: THREE.MeshLambertMaterial;
  /** The one material of the baked mesh (vertex colours). */
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  /** `bareHands`: for our own eyes, milking a cow: gloves off, and no chest in the way of looking down at them. */
  constructor(readonly kind: "survivor" | "hunter", color: number, bareHands = false) {
    const hunter = kind === "hunter";
    this.jacket = lambert(hunter ? 0x241a17 : color);
    this.jacketDark = lambert(new THREE.Color(hunter ? 0x241a17 : color).multiplyScalar(0.62).getHex());
    const scale = hunter ? 1.06 : 1;
    const sleeve = hunter ? COAT : this.jacket;

    // Legs (hip pivots at 0.86 m): thigh, knee pad, shin, boot with a sole and a toe cap.
    const leg = (side: number) => {
      const foot = pivot(0, -0.4, 0,
        mesh(box(0.14, 0.09, 0.25, 0, -0.035, -0.045), BOOTS),
        mesh(box(0.15, 0.025, 0.26, 0, -0.0825, -0.045), SOLE),
        mesh(box(0.13, 0.05, 0.05, 0, -0.045, -0.16), BOOTS));
      const knee = pivot(0, -0.4, 0, mesh(box(0.13, 0.4, 0.13, 0, -0.2), TROUSERS), foot);
      const parts: THREE.Object3D[] = [mesh(box(0.15, 0.4, 0.15, 0, -0.2), TROUSERS), knee];
      if (!hunter) parts.push(mesh(box(0.1, 0.09, 0.02, 0, -0.38, -0.08), KNEE));
      const hip = pivot(side * 0.1, 0, 0, ...parts);
      return { hip, knee };
    };
    const l = leg(-1), r = leg(1);
    this.legL = l.hip; this.legR = r.hip; this.kneeL = l.knee; this.kneeR = r.knee;

    // Arms (shoulder pivots at the top of the torso): sleeve, cuff, glove.
    const arm = (side: number) => {
      const hand = new THREE.Group();
      if (bareHands) {
        // Palm, curled fingers and a thumb on the inside.
        hand.add(mesh(box(0.085, 0.065, 0.085, 0, -0.035), SKIN), mesh(box(0.03, 0.06, 0.035, -side * 0.05, -0.045, -0.03), SKIN));
        for (let i = 0; i < 4; i++) hand.add(mesh(box(0.08, 0.018, 0.095, 0, -0.07 - i * 0.0005, -0.004).translate(0, -i * 0.0185, 0), i % 2 ? KNUCKLE : SKIN));
      } else hand.add(mesh(box(0.095, 0.11, 0.1, 0, -0.055), hunter ? LEATHER : GLOVE));
      const elbow = pivot(0, -0.3, 0,
        mesh(box(0.1, 0.28, 0.1, 0, -0.14), sleeve),
        mesh(box(0.11, 0.045, 0.11, 0, -0.255), hunter ? COAT_DARK : this.jacketDark),
        pivot(0, -0.28, 0, hand));
      const shoulder = pivot(side * (hunter ? 0.3 : 0.26), 0.5, 0,
        mesh(box(0.115, 0.3, 0.115, 0, -0.15), sleeve),
        mesh(box(0.13, 0.08, 0.13, 0, -0.02), hunter ? COAT : this.jacketDark),
        elbow);
      return { shoulder, elbow };
    };
    const al = arm(-1), ar = arm(1);
    this.armL = al.shoulder; this.armR = ar.shoulder; this.elbowL = al.elbow; this.elbowR = ar.elbow;

    // Head (pivot at the neck). The face is the -z side.
    const headParts: THREE.Object3D[] = [
      mesh(box(0.22, 0.23, 0.22, 0, 0.125), hunter ? PALE : SKIN),
      mesh(box(0.03, 0.06, 0.05, -0.115, 0.12), hunter ? PALE : SKIN), // ears
      mesh(box(0.03, 0.06, 0.05, 0.115, 0.12), hunter ? PALE : SKIN),
    ];
    if (hunter) {
      headParts.push(
        mesh(box(0.54, 0.03, 0.54, 0, 0.255), HAT),
        mesh(box(0.27, 0.17, 0.27, 0, 0.35), HAT),
        mesh(box(0.28, 0.04, 0.28, 0, 0.29), HAT_BAND),
        // A cloth wrapped over the mouth and jaw, up to just under the eyes.
        mesh(box(0.235, 0.1, 0.235, 0, 0.055), WRAP),
        mesh(box(0.08, 0.12, 0.03, 0.05, -0.02, -0.11), WRAP), // loose end hanging down
      );
      for (const x of [-0.05, 0.05]) {
        const e = mesh(box(0.055, 0.028, 0.02), EMBER);
        e.position.set(x, 0.145, -0.115);
        headParts.push(e);
      }
    } else {
      headParts.push(
        mesh(box(0.035, 0.05, 0.04, 0, 0.09, -0.125), SKIN), // nose
        // Knit cap in the jacket colour with a turned-up band.
        mesh(box(0.235, 0.085, 0.235, 0, 0.235), this.jacket),
        mesh(box(0.245, 0.04, 0.245, 0, 0.19), this.jacketDark),
        // Goggles: a strap round the head, two frames and a bridge over the eyes.
        mesh(box(0.232, 0.032, 0.232, 0, 0.14), STRAP),
        mesh(box(0.085, 0.062, 0.03, -0.052, 0.14, -0.122), FRAME),
        mesh(box(0.085, 0.062, 0.03, 0.052, 0.14, -0.122), FRAME),
        mesh(box(0.03, 0.022, 0.02, 0, 0.14, -0.128), FRAME),
      );
      for (const x of [-0.052, 0.052]) {
        const lens = mesh(box(0.062, 0.042, 0.01), LENS);
        lens.position.set(x, 0.14, -0.139);
        headParts.push(lens);
      }
    }
    this.head = pivot(0, 0.54, 0, ...headParts);

    // Torso (in the chest, so it bends and twists with it).
    const torso: THREE.Object3D[] = [];
    if (hunter) {
      torso.push(
        mesh(box(0.5, 0.62, 0.28, 0, 0.31), COAT),
        mesh(box(0.38, 0.15, 0.3, 0, 0.6), COAT_DARK), // raised collar
        mesh(box(0.52, 0.06, 0.3, 0, 0.04), LEATHER), // belt
        mesh(box(0.06, 0.05, 0.01, 0, 0.04, -0.152), BRASS),
        mesh(box(0.04, 0.6, 0.01, 0, 0.32, -0.142), COAT_DARK), // front opening
      );
      for (const y of [0.18, 0.32, 0.46]) torso.push(mesh(box(0.035, 0.035, 0.012, 0.05, y, -0.146), BRASS));
    } else {
      torso.push(
        mesh(box(0.4, 0.5, 0.22, 0, 0.27), this.jacket),
        mesh(box(0.3, 0.06, 0.25, 0, 0.5), this.jacketDark), // collar
        mesh(box(0.022, 0.4, 0.01, 0, 0.29, -0.113), ZIP),
        mesh(box(0.1, 0.08, 0.012, -0.11, 0.14, -0.114), this.jacketDark), // pockets
        mesh(box(0.1, 0.08, 0.012, 0.11, 0.14, -0.114), this.jacketDark),
        mesh(box(0.41, 0.05, 0.23, 0, 0.03), LEATHER), // belt
        mesh(box(0.05, 0.04, 0.01, 0, 0.03, -0.118), BRASS),
        // Backpack and its shoulder straps.
        mesh(box(0.3, 0.32, 0.12, 0, 0.3, 0.17), PACK),
        mesh(box(0.26, 0.08, 0.04, 0, 0.42, 0.24), this.jacketDark), // flap
        mesh(box(0.05, 0.38, 0.012, -0.1, 0.3, -0.114), PACK),
        mesh(box(0.05, 0.38, 0.012, 0.1, 0.3, -0.114), PACK),
      );
    }
    // Neck (on the chest, under the head).
    torso.push(mesh(box(0.1, 0.06, 0.1, 0, 0.53), hunter ? PALE : SKIN));
    this.chest = pivot(0, 0, 0, ...(bareHands ? [] : torso), this.head, this.armL, this.armR);
    // Pelvis and (hunter) coat skirt hang from the hips, not the chest.
    const pelvis: THREE.Object3D[] = hunter
      ? [mesh(box(0.52, 0.55, 0.3, 0, -0.27), COAT)]
      : [mesh(box(0.36, 0.12, 0.2, 0, -0.03), TROUSERS)];
    this.hips = pivot(0, 0.86, 0, ...pelvis, this.chest, this.legL, this.legR);
    if (hunter) {
      // The club in the right hand, angled forward: wooden haft, heavy head, an iron band and studs, hanging angled forward.
      this.club = pivot(0, -0.08, -0.02,
        mesh(box(0.07, 0.78, 0.07, 0, -0.39), WOOD),
        mesh(box(0.14, 0.24, 0.14, 0, -0.78), WOOD),
        mesh(box(0.155, 0.045, 0.155, 0, -0.69), IRON),
        mesh(box(0.17, 0.03, 0.03, 0, -0.8), IRON),
        mesh(box(0.03, 0.03, 0.17, 0, -0.86), IRON));
      this.club.rotation.x = 0.55;
      (this.elbowR.children.at(-1) as THREE.Group).add(this.club);
    }
    this.root.add(this.hips);
    this.skin();
    this.root.scale.setScalar(scale);
  }

  /**
   * Bakes every lit part into one skinned mesh (one draw call per character
   * instead of dozens). The pivot groups stay as the "bones": each part is
   * rigidly bound (weight 1) to the pivot it hangs from, so posing the pivots
   * poses the mesh exactly as the separate parts did. Unlit parts (the hunter's
   * ember eyes, the survivor's goggle lenses) stay as separate small meshes.
   */
  private skin(): void {
    // Generous fixed bounds: covers every pose (arms overhead, club swing, slumped, lying).
    bakeSkinned(this.root, this.material, new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2));
  }

  /** Seated blend 0..1 (bench). */
  private sit = 0;
  /** Seated at a steering wheel (the tractor): when sitting, the hands reach forward to it. */
  drive = false;
  /** On a horse's back: sits astride and clings to the mane; `mountPitch` is how far the horse tips (rad, nose up positive). */
  riding = false;
  mountPitch = 0;
  private ride = 0;
  /** Milking a cow: how far along (MilkingSet), or null. */
  milk: MilkPose | null = null;
  private milkK = 0;
  private readonly lastMilk: MilkPose = { t: 0, drinkT: 0 };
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
    const dur = { swing: 0.34, slam: 1.4, scan: 1.0, flinch: 0.35, thrown: 1.5 }[kind];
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
    this.phase += dt * (2.2 + speed * 1.55);
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const swingAmt = this.stride * (sprint ? 0.95 : 0.6);
    this.lean += ((sprint ? 0.22 : moving ? 0.07 : 0) - this.lean) * Math.min(1, dt * 6);
    const breathe = Math.sin(this.time * 2.1) * 0.012;

    // Walk / run cycle. Thighs swing forward and back; the knee of the leg swinging
    // forward folds (the shin trails behind); arms swing opposite the legs with the
    // elbows bent forward, more when running; the body leans into the run.
    let legL = s * swingAmt, legR = -s * swingAmt;
    let kneeL = -(Math.max(0, c) * 1.25 + 0.08) * swingAmt;
    let kneeR = -(Math.max(0, -c) * 1.25 + 0.08) * swingAmt;
    let armL = -s * swingAmt * 0.8, armR = s * swingAmt * 0.8;
    let elbowL = 0.15 + this.stride * (sprint ? 0.9 : 0.4), elbowR = elbowL;
    let chestX = -this.lean, chestY = 0, headY = 0, headX = this.lean * 0.5;
    let bob = Math.abs(c) * 0.035 * this.stride, hipsY = 0;
    // Idle: arms hang with a slight bend and sway with the breath.
    armL += (1 - this.stride) * (0.05 + breathe);
    armR += (1 - this.stride) * (0.05 + breathe);
    if (airborne) {
      // Tucked: one knee up, the other leg trailing, arms forward for balance.
      legL = 0.7; legR = -0.15; kneeL = -0.9; kneeR = -0.5; armL = 0.5; armR = 0.35; elbowL = elbowR = 0.6; bob = 0;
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
      bob *= 1 - k;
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
      bob *= 1 - k;
    }

    // Astride a horse: thighs round its barrel, hands in the mane; on the way up one leg swings
    // over. As it bucks the chest whips against it, the legs fly and one hand keeps losing its grip.
    this.ride = Math.min(1, Math.max(0, this.ride + (this.riding ? dt / 0.45 : -dt / 0.2)));
    let splayL = 0, splayR = 0, reach = 0;
    if (this.ride > 0) {
      const k = smooth(this.ride), p = this.mountPitch, t = this.time;
      const wild = Math.min(1, Math.abs(p) * 3);
      const loose = Math.max(0, Math.sin(t * 5.1)) ** 2 * wild, kick = Math.sin(t * 10.2) * wild;
      const flyL = Math.max(0, kick), flyR = Math.max(0, -kick);
      hipsY = mix(hipsY, 0.05 * wild * Math.max(0, Math.sin(t * 10.2)), k);
      legL = mix(legL, 1.1 + 0.65 * flyL, k); legR = mix(legR, 1.1 + 0.65 * flyR, k);
      kneeL = mix(kneeL, -1.0 + 0.85 * flyL, k); kneeR = mix(kneeR, -1.0 + 0.85 * flyR, k);
      splayL = -0.62 * k - 0.3 * flyL; splayR = 0.62 * k + 0.3 * flyR + 3.4 * k * (1 - k);
      armL = mix(armL, 1.2 + p * 0.3, k); elbowL = mix(elbowL, 0.45, k);
      armR = mix(armR, 1.2 + p * 0.3 + 1.1 * loose, k); elbowR = mix(elbowR, 0.45 + 0.3 * loose, k);
      reach = 0.22 * k;
      chestX = mix(chestX, -0.22 - p * 0.55, k);
      chestY = mix(chestY, Math.sin(t * 5.1 + 1) * 0.18 * wild, k);
      headX = mix(headX, 0.2 + p * 0.25, k);
      bob *= 1 - k;
    }

    // Milking: low on the stool, knees apart round the bucket, leaning in, the hands pulling in turn;
    // then the bucket comes up between both hands and is tipped back.
    if (this.milk) { this.lastMilk.t = this.milk.t; this.lastMilk.drinkT = this.milk.drinkT; }
    this.milkK = Math.min(1, Math.max(0, this.milkK + (this.milk ? dt / 0.6 : -dt / 0.35)));
    let inL = 0, inR = 0;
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
      bob *= 1 - k;
    }

    // Downed: knees buckle (first 40%), then the body tips forward onto the ground,
    // arms thrown out past the head, face turned to the side.
    this.fall = Math.min(1, Math.max(0, this.fall + (downed ? dt / 1.1 : -dt / 0.6)));
    let tipX = 0;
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
      armL = mix(armL, mix(0.25, 2.7, tip), k);
      armR = mix(armR, mix(0.2, 2.3, tip), k);
      elbowL = mix(elbowL, mix(0.4, 0.25, tip), k);
      elbowR = mix(elbowR, mix(0.4, 0.5, tip), k);
      chestX = mix(chestX, -0.3 * (1 - tip), k);
      headX = mix(headX, mix(-0.5, 0.45, tip), k);
      headY = mix(headY, 0.7 * tip, k);
      bob *= 1 - k;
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
        armL = mix(armL, 2.55 + 0.45 * cs, c);
        armR = mix(armR, 2.55 - 0.45 * cs, c);
        elbowL = mix(elbowL, 0.25 + 0.75 * Math.max(0, -cs), c);
        elbowR = mix(elbowR, 0.25 + 0.75 * Math.max(0, cs), c);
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

    // One-shot actions override the upper body.
    const a = this.action;
    if (a) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      if (a.kind === "swing") {
        // Club raised up and back over the shoulder, then brought down and across in front.
        armR = k < 0.3 ? -2.4 * (k / 0.3) : -2.4 + ((k - 0.3) / 0.7) * 3.0;
        elbowR = 0.35;
        chestY = k < 0.3 ? 0.3 * (k / 0.3) : 0.3 - ((k - 0.3) / 0.7) * 0.7;
        chestX = -this.lean - (k > 0.3 ? 0.2 * Math.sin(Math.PI * (k - 0.3) / 0.7) : 0);
      } else if (a.kind === "slam") {
        // Wind-up (both arms overhead, leaning back), strike down at ~43% (bent forward,
        // knees giving), hold, recover.
        const up = k < 0.43 ? k / 0.43 : 0;
        const down = k >= 0.43 ? Math.min(1, (k - 0.43) / 0.08) : 0;
        const rec = k > 0.75 ? (k - 0.75) / 0.25 : 0;
        armL = armR = -2.9 * up + (-2.9 + 3.6 * down) * (up === 0 ? 1 : 0) * (1 - rec);
        elbowL = elbowR = 0.4;
        chestX = -this.lean + (up * 0.15 - down * 0.5) * (1 - rec);
        hipsY = -0.12 * down * (1 - rec);
        kneeL = kneeR = -0.4 * down * (1 - rec);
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
        bob *= 1 - f;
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

    // Running wobble: the hips roll toward the planted foot, the shoulders counter-roll and
    // twist a little, and the head lags behind; grows with speed, strongest when sprinting.
    const run = Math.min(1, Math.max(0, (speed - 2.5) / 3.5)) * this.stride * (1 - this.fall) * (airborne || this.sit > 0.5 || this.slump > 0.5 ? 0 : 1);
    const wob = Math.sin(this.phase);
    const hipsRoll = wob * 0.065 * run + Math.sin(this.crawlPhase) * 0.09 * this.crawl;
    const chestRoll = -wob * 0.09 * run;
    const twist = Math.cos(this.phase) * 0.1 * run;
    this.hips.position.y = 0.86 + bob + hipsY + breathe * (1 - this.fall);
    this.hips.rotation.set(tipX, 0, hipsRoll);
    this.chest.rotation.set(chestX + breathe * 0.5, chestY + twist, chestRoll);
    this.head.rotation.set(headX, headY - twist * 0.6, -chestRoll * 0.5 + Math.sin(this.phase * 2) * 0.03 * run);
    this.legL.rotation.set(legL, 0, splayL);
    this.legR.rotation.set(legR, 0, splayR);
    this.kneeL.rotation.x = kneeL;
    this.kneeR.rotation.x = kneeR;
    this.armL.rotation.set(armL, 0, reach + inL - 0.06 * (1 - this.stride) * (1 - this.milkK));
    this.armR.rotation.set(armR, 0, 0.06 * (1 - this.stride) * (1 - this.milkK) - reach - inR);
    this.elbowL.rotation.x = elbowL;
    this.elbowR.rotation.x = elbowR;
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
