import * as THREE from "three";
import { PLAYER_COLORS, TRUCK, brokenTruck, type TractorPose } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { CharacterRig } from "../player/CharacterRig.js";
import { buildShapesGeometry } from "./staticGeometry.js";

/** Bangs in the recording of the engine dying (`truck_die`), in seconds: smoke and hops keep time with them. */
const DIE_BANGS = [0.45, 1.05, 1.95];
/** When the steam lets go in that recording: the hood flies up. */
const DIE_HOOD = 2.35;
const DIE_SECONDS = 5;
/** The dead engine smokes heavily for this long, then just smoulders. */
const HEAVY_SMOKE_SECONDS = 12;

/** Radius of the four modelled wheels (truck_wheel_0..3, in the order of `brokenTruck().wheels`), scaled to each one's own. */
const WHEEL_MODEL_R = 0.42;

/**
 * What hangs on by one bolt: jiggles with the engine, flails when the truck hops, and settles again.
 * `at`: where it hangs in the truck's frame; `rest`, `shake`, `flail`: radians round its axis (at rest,
 * with the engine running, on a hop); `rate`: how fast it swings (rad/s). Only drawn, like the rest.
 */
const LOOSE = [
  { model: "truck_bumper", at: [-0.62, 0.52, -2.4], axis: "z", rest: -0.1, shake: 0.018, flail: 0.09, rate: 19 },
  { model: "truck_lamp", at: [0.74, 0.86, -2.27], axis: "z", rest: 0.12, shake: 0.13, flail: 0.75, rate: 8.5 },
  { model: "truck_door", at: [-0.87, 0.55, -0.79], axis: "y", rest: -0.045, shake: 0.02, flail: 0.2, rate: 13 },
  { model: "truck_exhaust", at: [0.5, 0.42, 0.9], axis: "x", rest: 0, shake: 0.012, flail: 0.06, rate: 23 },
] as const;

const PUFFS = 48;
const UP = new THREE.Vector3(0, 1, 0);

/** Cartoon smoke: pooled low-poly puffs that swell, rise and shrink away (one draw call, oldest reused). */
class Smoke {
  readonly mesh: THREE.InstancedMesh;
  private readonly puffs = Array.from({ length: PUFFS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, size: 0, turn: 0 }));
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.5, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.62, depthWrite: false, flatShading: true }),
      PUFFS,
    );
    this.mesh.name = "truck-smoke";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < PUFFS; i++) this.mesh.setColorAt(i, this.color.setHex(0x8a8f96));
  }

  /** `shade` 0 (soot) .. 1 (steam); `size`: metres across when fully grown. */
  puff(at: THREE.Vector3, vx: number, vy: number, vz: number, size: number, life: number, shade: number): void {
    const i = this.next;
    this.next = (i + 1) % PUFFS;
    const f = this.puffs[i]!;
    const r = () => (Math.random() - 0.5) * 0.5;
    f.x = at.x + r() * 0.4; f.y = at.y; f.z = at.z + r() * 0.4;
    f.vx = vx + r(); f.vy = vy * (0.8 + Math.random() * 0.4); f.vz = vz + r();
    f.age = 0; f.life = life; f.size = size * (0.5 + Math.random() * 0.5); f.turn = Math.random() * 6;
    this.mesh.setColorAt(i, this.color.setScalar(0.015 + shade * shade * 0.7));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    let live = false;
    for (let i = 0; i < PUFFS; i++) {
      const f = this.puffs[i]!;
      if (f.age < f.life) {
        f.age += dt;
        live = true;
        const drag = Math.max(0, 1 - dt * 1.2);
        f.vx *= drag; f.vz *= drag;
        f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      }
      const k = Math.min(1, f.age / f.life);
      // Swells fast, then shrinks to nothing (no per-puff fading needed).
      const size = k >= 1 ? 0 : f.size * Math.min(1, k * 4 + 0.25) * Math.min(1, (1 - k) * 2);
      this.mesh.setMatrixAt(i, this.m.compose(this.p.set(f.x, f.y, f.z), this.q.setFromAxisAngle(UP, f.turn + k * 2), this.s.setScalar(size)));
    }
    this.mesh.visible = live;
    if (live) this.mesh.instanceMatrix.needsUpdate = true;
  }

  get alive(): number {
    return this.puffs.filter((f) => f.age < f.life).length;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}

/**
 * The broken pickup (shared `brokenTruck()`, `TRUCK`): body, hood and four wobbly wheels in the
 * map material, its driver seated at the wheel, and its smoke. Running, it shakes, hops on every
 * backfire and trails soot; when the engine dies it bangs, throws its hood up and smokes where it
 * stands. The session places it every frame, as it does the tractor (see TractorView).
 */
export class TruckView {
  readonly root = new THREE.Group();
  readonly smoke = new Smoke();
  /** The engine backfired (drawn already; the session makes the noise). */
  onBackfire: ((x: number, y: number, z: number) => void) | null = null;
  /** Body, cab, hood and driver: shakes and sags on the wheels. */
  private readonly body = new THREE.Group();
  private readonly hood = new THREE.Group();
  private readonly loose: Array<{ mesh: THREE.Mesh; part: (typeof LOOSE)[number] }> = [];
  /** How hard the loose parts still swing from the last hop, 0..1. */
  private rattle = 0;
  private readonly wheels: Array<{ steer: THREE.Group; lean: THREE.Group; spin: THREE.Mesh; r: number; lean0: number }> = [];
  private readonly lamp: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly rigs = new Map<number, CharacterRig>();
  private rig: CharacterRig | null = null;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly engine: THREE.Vector3;
  private readonly exhaust: THREE.Vector3;
  private readonly at = new THREE.Vector3();
  private time = 0;
  private hop = 0;
  private hoodUp = 0.12;
  private nextBang = 1;
  private puffIn = 0;
  private deadFor = 0;
  /** Seconds into the dying sequence (past DIE_SECONDS: not playing). */
  private dying = DIE_SECONDS;

  constructor(scene: THREE.Scene, material: THREE.Material) {
    const parts = brokenTruck();
    // Each piece is its model (shared geometry: not ours to dispose), or the shapes in code.
    const mesh = (model: string, shapes: Parameters<typeof buildShapesGeometry>[0], name: string) => {
      let geometry = modelGeometry(model);
      if (!geometry) this.geometries.push((geometry = buildShapesGeometry(shapes)));
      const m = new THREE.Mesh(geometry, material);
      m.receiveShadow = true;
      m.name = name;
      return m;
    };
    this.body.add(mesh("truck_body", parts.body, "truck"));
    this.hood.position.set(...parts.hoodHinge);
    this.hood.add(mesh("truck_hood", parts.hood, "truck-hood"));
    this.body.add(this.hood);
    this.lamp = new THREE.Mesh(modelGeometry("truck_body") ? new THREE.CylinderGeometry(0.105, 0.105, 0.03, 12).rotateX(Math.PI / 2) : new THREE.BoxGeometry(0.2, 0.17, 0.03), new THREE.MeshBasicMaterial({ color: 0x6b5a3a }));
    this.lamp.position.set(...parts.lamp);
    this.body.add(this.lamp);
    // The shapes in code have their loose parts built in.
    if (modelGeometry("truck_body")) for (const part of LOOSE) {
      const geometry = modelGeometry(part.model);
      if (!geometry) continue;
      const m = new THREE.Mesh(geometry, material);
      m.receiveShadow = true;
      m.name = part.model;
      m.position.fromArray(part.at);
      m.rotation[part.axis] = part.rest;
      this.body.add(m);
      this.loose.push({ mesh: m, part });
    }
    this.root.add(this.body);
    parts.wheels.forEach((w, i) => {
      const steer = new THREE.Group(), lean = new THREE.Group();
      steer.position.set(...w.at);
      lean.rotation.z = w.lean;
      const model = `truck_wheel_${i}`, spin = mesh(model, w.shapes, "truck-wheel");
      if (modelGeometry(model)) spin.scale.setScalar(w.r / WHEEL_MODEL_R);
      lean.add(spin);
      steer.add(lean);
      this.root.add(steer);
      this.wheels.push({ steer, lean, spin, r: w.r, lean0: w.lean });
    });
    this.engine = new THREE.Vector3(...parts.engine);
    this.exhaust = new THREE.Vector3(...parts.exhaust);
    this.root.name = "truck-view";
    this.root.position.set(TRUCK.home.x, TRUCK.home.y, TRUCK.home.z);
    this.root.rotation.y = TRUCK.home.heading;
    scene.add(this.root, this.smoke.mesh);
  }

  /** Someone got it going: it coughs, and the first backfire isn't far off. */
  start(): void {
    this.dying = DIE_SECONDS;
    this.nextBang = 1.6;
    this.hop = 1;
    for (let i = 0; i < 5; i++) this.puffAt(this.exhaust, 0, 0.7, 1.2, 0.8, 1.8, 0.1);
  }

  /** The engine dies: plays the bangs, the hood and the smoke in time with the recording. */
  die(): void {
    this.dying = 0;
    this.deadFor = 0;
  }

  /**
   * Places the truck (`pose.y` = base), seats the driver (colour index, null: parked) and moves
   * its loose parts. `speed`: signed m/s along its nose; `steer`: front wheel angle (rad).
   */
  update(pose: TractorPose, driverColor: number | null, speed: number, steer: number, dead: boolean, dt: number): void {
    this.root.position.set(pose.x, pose.y, pose.z);
    this.root.rotation.y = pose.heading;
    const want = driverColor === null ? null : this.rigFor(driverColor);
    if (want !== this.rig) {
      if (this.rig) this.rig.root.visible = false;
      this.rig = want;
      if (want) want.root.visible = true;
    }
    this.rig?.update(dt, 0, false, false, true, false);
    const seen = this.root.visible;
    const running = driverColor !== null;
    this.time += dt;
    const t = this.time;
    this.hop = Math.max(0, this.hop - dt * 3.2);

    if (running && seen) {
      this.nextBang -= dt;
      if (this.nextBang <= 0) {
        this.nextBang = 1.8 + Math.random() * 3;
        this.bang();
        this.at.copy(this.exhaust).applyMatrix4(this.root.matrixWorld);
        this.onBackfire?.(this.at.x, this.at.y, this.at.z);
      }
      this.puffIn -= dt;
      if (this.puffIn <= 0) {
        this.puffIn = 0.16;
        this.puffAt(this.exhaust, 0, 0.7, 0.8, 0.55, 1.4, 0.25);
        if (Math.random() < 0.35) this.puffAt(this.engine, 0, 1.1, 0.3, 0.4, 1.1, 0.75);
      }
    }

    // Dying: one step per bang, then the hood, then it only smokes.
    if (this.dying < DIE_SECONDS) {
      const before = this.dying;
      this.dying += dt;
      for (const b of DIE_BANGS) if (before < b && this.dying >= b) this.bang();
      if (before < DIE_HOOD && this.dying >= DIE_HOOD) {
        this.hop = 1.4;
        for (let i = 0; i < 12; i++) this.puffAt(this.engine, (Math.random() - 0.5) * 2.4, 1.9, (Math.random() - 0.5) * 2, 1.2, 2.4, 0.15 + Math.random() * 0.8);
      }
    }
    if (dead) {
      this.deadFor += dt;
      this.puffIn -= dt;
      if (this.puffIn <= 0 && this.dying > 0.3) {
        const heavy = this.deadFor < HEAVY_SMOKE_SECONDS;
        this.puffIn = heavy ? 0.13 : 0.7;
        this.puffAt(this.engine, 0.15, heavy ? 1.5 : 0.9, 0, heavy ? 0.95 : 0.6, heavy ? 2.8 : 2.2, heavy ? 0.12 : 0.4);
      }
    } else this.deadFor = 0;
    this.smoke.update(dt);

    // Limping idle: two shakes that never line up, worse at speed; a sag to one corner once dead.
    const coughing = this.dying < DIE_BANGS[DIE_BANGS.length - 1]!;
    const shake = running || coughing ? 1 + Math.min(1, Math.abs(speed) / 8) : 0;
    const sag = dead && this.dying > DIE_HOOD ? 1 : 0;
    const up = Math.sin(this.hop * Math.PI) * 0.16 * Math.min(1, this.hop * 2);
    this.body.position.y = up + shake * (Math.sin(t * 31) * 0.012 + Math.sin(t * 17) * 0.014) - sag * 0.07;
    this.body.rotation.z = shake * Math.sin(t * 11) * 0.02 + 0.02 + sag * 0.05;
    this.body.rotation.x = shake * Math.sin(t * 7.3) * 0.012 - up * 0.25;
    const open = dead ? (this.dying > DIE_HOOD ? 1.05 : 0.2) : 0.12 + shake * (0.06 + 0.07 * Math.sin(t * 23)) + up;
    this.hoodUp += (open - this.hoodUp) * Math.min(1, dt * 14);
    this.hood.rotation.x = this.hoodUp;
    // One-sided swings where the truck is in the way: the door only flaps outwards, the tailpipe mostly up off the ground.
    this.rattle = Math.max(this.rattle * Math.exp(-dt * 1.6), Math.min(1, this.hop));
    for (const { mesh, part } of this.loose) {
      const s = Math.sin(t * part.rate + part.at[0] * 3);
      const swing = part.axis === "y" ? -Math.abs(s) : part.axis === "x" ? Math.min(s, s * 0.2) : s;
      // When the body crouches or sags the ground pushes the tailpipe up.
      const ground = part.axis === "x" ? Math.min(0, this.body.position.y) * 0.5 : 0;
      mesh.rotation[part.axis] = part.rest + ground + swing * (part.shake * shake + part.flail * this.rattle * (part.axis === "x" ? 1 : 0.4 + 0.6 * this.rattle));
    }
    // The one headlamp flickers while the engine turns.
    this.lamp.material.color.setHex(running && Math.sin(t * 9) + Math.sin(t * 23) > -1.2 ? 0xffd98a : 0x6b5a3a);
    this.wheels.forEach((w, i) => {
      w.spin.rotation.x -= (speed * dt) / w.r;
      w.lean.rotation.z = w.lean0 + Math.min(1, Math.abs(speed) / 4) * 0.09 * Math.sin(w.spin.rotation.x + i * 1.7);
      if (i < 2) w.steer.rotation.y = steer;
    });
  }

  /** Whether the engine-death show is playing, and puffs in the air (tests). */
  debug(): { dying: boolean; puffs: number; hood: number } {
    return { dying: this.dying < DIE_SECONDS, puffs: this.smoke.alive, hood: this.hoodUp };
  }

  private bang(): void {
    this.hop = 1;
    for (let i = 0; i < 5; i++) this.puffAt(this.exhaust, 0, 0.8, 2.6, 1.0, 1.5, 0.02);
  }

  /** One puff from a point on the truck, with a velocity in the truck's own frame. */
  private puffAt(local: THREE.Vector3, vx: number, vy: number, vz: number, size: number, life: number, shade: number): void {
    if (!this.root.visible) return;
    this.root.updateMatrixWorld();
    this.at.copy(local).applyMatrix4(this.root.matrixWorld);
    const s = Math.sin(this.root.rotation.y), c = Math.cos(this.root.rotation.y);
    this.smoke.puff(this.at, vx * c + vz * s, vy, vz * c - vx * s, size, life, shade);
  }

  private rigFor(colorIndex: number): CharacterRig {
    let r = this.rigs.get(colorIndex);
    if (!r) {
      r = new CharacterRig("survivor", PLAYER_COLORS[colorIndex % PLAYER_COLORS.length] ?? 0xffffff);
      r.drive = true;
      r.root.position.set(TRUCK.seat.x, TRUCK.seat.y, TRUCK.seat.z);
      r.root.visible = false;
      this.rigs.set(colorIndex, r);
      this.body.add(r.root);
    }
    return r;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.lamp.geometry.dispose();
    this.lamp.material.dispose();
    this.smoke.dispose();
    for (const r of this.rigs.values()) r.dispose();
    this.root.removeFromParent();
  }
}
