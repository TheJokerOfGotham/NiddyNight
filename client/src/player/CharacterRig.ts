import * as THREE from "three";

/**
 * Procedural low-poly characters with code-driven animation (Milestone 7).
 * No skeleton or animation files: a small hierarchy of boxes with pivots at
 * the hips, shoulders, elbows and knees, posed every frame from the
 * character's movement and state. Parts are baked into one skinned mesh per character (one draw call).
 *
 *  - Survivor: work clothes in the player's colour (jacket), dark trousers,
 *    boots, a cap; lean, average height.
 *  - Hunter: a little taller (not cartoonishly), long dark coat, wide-brimmed
 *    hat over a gaunt pale face with two dim ember eyes, a heavy club.
 *
 * States: idle (breathing), walk, sprint (bigger stride, lean), air, swing
 * (club), slam (two-handed overhead strike), scan (hand raised, head turns),
 * flinch (hit reaction), slumped (caged). The feet are at the rig's origin.
 */
export type RigAction = "swing" | "slam" | "scan" | "flinch";

const box = (w: number, h: number, d: number, y = 0) => new THREE.BoxGeometry(w, h, d).translate(0, y, 0);
const GEO = {
  // survivor
  torso: box(0.4, 0.52, 0.22, 0.26),
  head: box(0.22, 0.24, 0.22, 0.12),
  cap: box(0.24, 0.07, 0.3, 0.27).translate(0, 0, -0.03),
  upperArm: box(0.11, 0.3, 0.11, -0.15),
  foreArm: box(0.1, 0.28, 0.1, -0.14),
  thigh: box(0.15, 0.4, 0.15, -0.2),
  shin: box(0.13, 0.4, 0.13, -0.2),
  boot: box(0.14, 0.08, 0.24, -0.04).translate(0, 0, -0.04),
  // hunter
  coat: box(0.5, 0.62, 0.28, 0.31),
  coatSkirt: box(0.52, 0.55, 0.3, -0.27),
  hatBrim: box(0.52, 0.03, 0.52, 0.26),
  hatCrown: box(0.26, 0.17, 0.26, 0.36),
  eye: box(0.05, 0.025, 0.02, 0),
  club: box(0.07, 0.78, 0.07, -0.39),
  clubHead: box(0.13, 0.22, 0.13, -0.78),
};
const SKIN = new THREE.MeshLambertMaterial({ color: 0xb08a6e, flatShading: true });
const PALE = new THREE.MeshLambertMaterial({ color: 0x8f8a80, flatShading: true });
const TROUSERS = new THREE.MeshLambertMaterial({ color: 0x2b2a33, flatShading: true });
const BOOTS = new THREE.MeshLambertMaterial({ color: 0x241c16, flatShading: true });
const COAT = new THREE.MeshLambertMaterial({ color: 0x241a17, flatShading: true });
const HAT = new THREE.MeshLambertMaterial({ color: 0x1b1614, flatShading: true });
const WOOD = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
const EMBER = new THREE.MeshBasicMaterial({ color: 0xff5a2a });

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const pivot = (x: number, y: number, z: number, ...kids: THREE.Object3D[]) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.add(...kids);
  return g;
};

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
  /** The one material of the baked mesh (vertex colours). */
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  constructor(readonly kind: "survivor" | "hunter", color: number) {
    const hunter = kind === "hunter";
    this.jacket = new THREE.MeshLambertMaterial({ color: hunter ? 0x241a17 : color, flatShading: true });
    const scale = hunter ? 1.06 : 1;
    // Legs (hip pivots at 0.86 m).
    const leg = () => {
      const knee = pivot(0, -0.4, 0, mesh(GEO.shin, TROUSERS), pivot(0, -0.4, 0, mesh(GEO.boot, BOOTS)));
      return { hip: pivot(0, 0, 0, mesh(GEO.thigh, TROUSERS), knee), knee };
    };
    const l = leg(), r = leg();
    l.hip.position.set(-0.1, 0, 0);
    r.hip.position.set(0.1, 0, 0);
    this.legL = l.hip; this.legR = r.hip; this.kneeL = l.knee; this.kneeR = r.knee;
    // Arms (shoulder pivots at the top of the torso).
    const arm = (side: number) => {
      const elbow = pivot(0, -0.3, 0, mesh(GEO.foreArm, hunter ? COAT : this.jacket), pivot(0, -0.28, 0, mesh(box(0.09, 0.1, 0.09, -0.05), hunter ? PALE : SKIN)));
      return { shoulder: pivot(side * (hunter ? 0.3 : 0.26), 0.5, 0, mesh(GEO.upperArm, hunter ? COAT : this.jacket), elbow), elbow };
    };
    const al = arm(-1), ar = arm(1);
    this.armL = al.shoulder; this.armR = ar.shoulder; this.elbowL = al.elbow; this.elbowR = ar.elbow;
    // Head.
    const headParts: THREE.Object3D[] = [mesh(GEO.head, hunter ? PALE : SKIN)];
    if (hunter) {
      headParts.push(mesh(GEO.hatBrim, HAT), mesh(GEO.hatCrown, HAT));
      for (const x of [-0.05, 0.05]) {
        const e = mesh(GEO.eye, EMBER);
        e.position.set(x, 0.14, -0.115);
        headParts.push(e);
      }
    } else {
      headParts.push(mesh(GEO.cap, this.jacket));
    }
    this.head = pivot(0, 0.54, 0, ...headParts);
    // Torso.
    const torso = hunter ? [mesh(GEO.coat, COAT), mesh(GEO.coatSkirt, COAT)] : [mesh(GEO.torso, this.jacket)];
    this.chest = pivot(0, 0, 0, ...torso, this.head, this.armL, this.armR);
    this.hips = pivot(0, 0.86, 0, this.chest, this.legL, this.legR);
    if (hunter) {
      // The club in the right hand.
      this.club = pivot(0, -0.3, 0.02, mesh(GEO.club, WOOD), mesh(GEO.clubHead, WOOD));
      this.club.rotation.x = -1.2;
      this.elbowR.add(this.club);
    }
    this.root.add(this.hips);
    this.skin();
    this.root.scale.setScalar(scale);
  }

  /**
   * Bakes every lit part into one skinned mesh (one draw call per character
   * instead of fifteen). The pivot groups stay as the "bones": each part is
   * rigidly bound (weight 1) to the pivot it hangs from, so posing the pivots
   * poses the mesh exactly as the separate parts did. Unlit parts (the hunter's
   * ember eyes) stay as a separate small mesh.
   */
  private skin(): void {
    this.root.updateMatrixWorld(true);
    const parts: THREE.Mesh[] = [];
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.Material).type === "MeshLambertMaterial") parts.push(m);
    });
    const bones: THREE.Object3D[] = [];
    const positions: number[] = [], normals: number[] = [], colors: number[] = [], skinIndex: number[] = [], skinWeight: number[] = [];
    const colour = new THREE.Color();
    for (const part of parts) {
      const pivotObj = part.parent!;
      let bi = bones.indexOf(pivotObj);
      if (bi < 0) bi = bones.push(pivotObj) - 1;
      const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      g.applyMatrix4(part.matrixWorld);
      colour.copy((part.material as THREE.MeshLambertMaterial).color);
      const pos = g.getAttribute("position"), nor = g.getAttribute("normal");
      for (let i = 0; i < pos.count; i++) {
        positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
        colors.push(colour.r, colour.g, colour.b);
        skinIndex.push(bi, 0, 0, 0);
        skinWeight.push(1, 0, 0, 0);
      }
      g.dispose();
      part.removeFromParent();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
    const skinned = new THREE.SkinnedMesh(geo, this.material);
    // Pivot groups act as bones (Skeleton only reads their world matrices).
    const inverses = bones.map((b) => b.matrixWorld.clone().invert());
    skinned.bind(new THREE.Skeleton(bones as THREE.Bone[], inverses), new THREE.Matrix4());
    // Generous fixed bounds: covers every pose (arms overhead, club swing, slumped).
    skinned.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.9);
    this.root.add(skinned);
  }

  /** Seated blend 0..1 (bench). */
  private sit = 0;
  /** Collapse progress 0..1 (downed): drops to the knees, then falls forward onto the ground. */
  private fall = 0;

  /** One-shot actions (attack swing, slam, scan, a hit). */
  play(kind: RigAction): void {
    const dur = { swing: 0.34, slam: 1.4, scan: 1.0, flinch: 0.35 }[kind];
    this.action = { kind, t: 0, dur };
  }

  /**
   * `speed`: horizontal m/s; `airborne`; `slumped`: sitting caged; `held`: the
   * slam's wind-up/recovery as reported by the movement state (keeps the pose
   * in step with the server even if the play() call was missed). `seated`:
   * standing still on a bench seat, so the character sits on it. `downed`: collapses
   * (and gets back up, faster, when it clears).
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

    // Base locomotion pose.
    let legL = s * swingAmt, legR = -s * swingAmt;
    let kneeL = Math.max(0, -c) * swingAmt * 1.1, kneeR = Math.max(0, c) * swingAmt * 1.1;
    let armL = -s * swingAmt * 0.8, armR = s * swingAmt * 0.8;
    let elbowL = -0.25 - this.stride * 0.35, elbowR = -0.25 - this.stride * 0.35;
    let chestX = this.lean, chestY = 0, headY = 0, headX = 0, bob = Math.abs(c) * 0.035 * this.stride, hipsY = 0;
    if (airborne) {
      legL = 0.5; legR = -0.2; kneeL = 0.8; kneeR = 0.4; armL = -0.6; armR = -0.6; elbowL = elbowR = -0.6; bob = 0;
    }
    if (slumped) {
      // Sitting against the bars, head down.
      hipsY = -0.45; legL = legR = -1.4; kneeL = kneeR = 1.5; armL = armR = -0.2; elbowL = elbowR = -0.9; chestX = 0.35; headX = 0.5; bob = 0;
    }

    // Sitting eases in and out: the feet are on the seat, so the hips drop onto it,
    // thighs go forward and the shins hang over the front edge.
    this.sit += ((seated && !airborne && !slumped ? 1 : 0) - this.sit) * Math.min(1, dt * 6);
    if (this.sit > 0.01) {
      const k = this.sit;
      hipsY += (-0.74 - hipsY) * k;
      legL += (-1.45 - legL) * k;
      legR += (-1.45 - legR) * k;
      kneeL += (1.45 - kneeL) * k;
      kneeR += (1.45 - kneeR) * k;
      armL += (-0.35 - armL) * k;
      armR += (-0.35 - armR) * k;
      bob *= 1 - k;
    }

    // Downed: knees buckle (first 40%), then the body tips forward onto the ground, arms out.
    this.fall = Math.min(1, Math.max(0, this.fall + (downed ? dt / 1.1 : -dt / 0.6)));
    let tipX = 0;
    if (this.fall > 0) {
      const kneel = Math.min(1, this.fall / 0.4);
      const t = Math.max(0, (this.fall - 0.4) / 0.6);
      const tip = t * t * (3 - 2 * t); // smoothstep
      const k = kneel * kneel * (3 - 2 * kneel);
      // Kneeling: thighs straight down, shins back along the ground (hips 0.4 m lower);
      // lying: legs straight out behind, the hips at the ground.
      hipsY = hipsY * (1 - k) + (-0.4 * (1 - tip) - 0.72 * tip) * k;
      legL = legL * (1 - k) + 0.1 * tip * k;
      legR = legR * (1 - k) - 0.08 * tip * k;
      kneeL = kneeL * (1 - k) + (1.55 * (1 - tip) + 0.15 * tip) * k;
      kneeR = kneeR * (1 - k) + (1.55 * (1 - tip) + 0.25 * tip) * k;
      armL = armL * (1 - k) + (-0.3 * (1 - tip) - 2.6 * tip) * k;
      armR = armR * (1 - k) + (-0.3 * (1 - tip) - 2.2 * tip) * k;
      elbowL = elbowL * (1 - k) - 0.3 * k;
      elbowR = elbowR * (1 - k) - 0.5 * k;
      chestX = chestX * (1 - k) + 0.25 * (1 - tip) * k;
      headX = headX * (1 - k) + (0.45 * (1 - tip) - 0.5 * tip) * k;
      bob *= 1 - k;
      tipX = 1.45 * tip * k;
      // A downed character does nothing else.
      if (this.fall > 0.2) this.action = null;
    }

    // One-shot actions override the upper body.
    const a = this.action;
    if (a) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      if (a.kind === "swing") {
        armR = k < 0.3 ? -2.4 * (k / 0.3) : -2.4 + ((k - 0.3) / 0.7) * 3.0;
        elbowR = -0.3;
        chestY = k < 0.3 ? 0.3 * (k / 0.3) : 0.3 - ((k - 0.3) / 0.7) * 0.7;
      } else if (a.kind === "slam") {
        // Wind-up (both arms overhead), strike down at ~43%, hold, recover.
        const up = k < 0.43 ? k / 0.43 : 0;
        const down = k >= 0.43 ? Math.min(1, (k - 0.43) / 0.08) : 0;
        const rec = k > 0.75 ? (k - 0.75) / 0.25 : 0;
        armL = armR = -2.9 * up + (-2.9 + 3.6 * down) * (up === 0 ? 1 : 0) * (1 - rec);
        elbowL = elbowR = -0.4;
        chestX = this.lean + (down * 0.5 - up * 0.15) * (1 - rec);
        hipsY = -0.12 * down * (1 - rec);
        kneeL = kneeR = 0.4 * down * (1 - rec);
      } else if (a.kind === "scan") {
        armL = -1.6 * Math.sin(Math.PI * k);
        elbowL = -0.2;
        headY = Math.sin(k * Math.PI * 2) * 0.6;
      } else if (a.kind === "flinch") {
        chestX = this.lean - 0.35 * Math.sin(Math.PI * k);
        headX = -0.3 * Math.sin(Math.PI * k);
      }
      if (k >= 1) this.action = null;
    }

    // Running wobble: the hips roll toward the planted foot, the shoulders counter-roll and
    // twist a little, and the head lags behind; grows with speed, strongest when sprinting.
    const run = Math.min(1, Math.max(0, (speed - 2.5) / 3.5)) * this.stride * (1 - this.fall) * (airborne || this.sit > 0.5 ? 0 : 1);
    const wob = Math.sin(this.phase);
    const hipsRoll = wob * 0.065 * run;
    const chestRoll = -wob * 0.09 * run;
    const twist = Math.cos(this.phase) * 0.1 * run;
    this.hips.position.y = 0.86 + bob + hipsY + breathe * (1 - this.fall);
    this.hips.rotation.set(tipX, 0, hipsRoll);
    this.chest.rotation.set(chestX, chestY + twist, chestRoll);
    this.head.rotation.set(headX, headY - twist * 0.6, -chestRoll * 0.5 + Math.sin(this.phase * 2) * 0.03 * run);
    this.legL.rotation.x = legL;
    this.legR.rotation.x = legR;
    this.kneeL.rotation.x = kneeL;
    this.kneeR.rotation.x = kneeR;
    this.armL.rotation.x = armL;
    this.armR.rotation.x = armR;
    this.elbowL.rotation.x = elbowL;
    this.elbowR.rotation.x = elbowR;
  }

  /** Head pitch follows the view a little. */
  look(pitch: number): void {
    this.head.rotation.x += pitch * 0.5;
  }

  get busy(): RigAction | null {
    return this.action?.kind ?? null;
  }

  dispose(): void {
    this.jacket.dispose();
    this.material.dispose();
    this.root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).geometry.dispose(); });
    this.root.removeFromParent();
  }
}
