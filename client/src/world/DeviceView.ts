import * as THREE from "three";
import type { DeviceDef, NetDevice } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { applyDetail } from "../render/detailTextures.js";

/** What a device does on the client when it goes off (sounds and puffs come from Effects). */
export interface DeviceHooks {
  /** The device went off within earshot (once per firing). */
  fired(def: DeviceDef, index: number): void;
  /** While the tractor or the tap runs: an exhaust puff, a second of running water. */
  running(def: DeviceDef, index: number): void;
}

const CRATE = 0.55;
/** Height of the pallet the stack stands on: what falls off it lies this much lower. */
const PALLET = 0.12;
/** Crate stack: resting offsets (on the pallet) and toppled offsets/rotations, relative to the stack point. */
const STACK: Array<{ rest: [number, number, number, number]; down: [number, number, number, number, number] }> = [
  { rest: [-0.3, 0, 0, 0.05], down: [-0.55, 0, 0.25, 0.4, 0] },
  { rest: [0.3, 0, 0, -0.08], down: [0.7, 0, -0.1, -0.3, 0] },
  { rest: [0, CRATE, 0, 0.2], down: [0.15, -PALLET, 0.9, 1.1, 1.2] },
  { rest: [-0.02, CRATE * 2, 0.02, -0.15], down: [-0.95, -PALLET, -0.55, 0.7, 1.4] },
];

/**
 * Distraction devices: bells (swing while ringing), the barn tractor
 * (exhaust puffs while it runs) and crate stacks (topple, come back
 * later) and the wash station tap (runs water). A map can have several bells and crate stacks. Driven by each device's synced `firedTick`, so a late joiner sees
 * the stack already down. Only players within the device's hearing radius get
 * the sound and the "fired" hook.
 */
export class DeviceView {
  readonly group = new THREE.Group();
  /** Per device index: the bell's pivot, or the first instance of its crate stack. */
  private readonly bellPivots = new Map<number, THREE.Group>();
  private readonly stackBase = new Map<number, number>();
  private readonly crates: THREE.InstancedMesh;
  private readonly seen: number[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private puffAt = 0;
  private readonly water = new Map<number, THREE.Mesh>();
  private first = true;

  /** Set by the session (sounds and puffs live in its Effects). */
  hooks: DeviceHooks | null = null;

  constructor(private readonly defs: readonly DeviceDef[]) {
    this.seen = defs.map(() => 0);
    const farm = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyDetail(farm);
    const bell = modelGeometry("device_bell"), crate = modelGeometry("device_crate"); // CRATE metres wide
    const bellGeo = bell ?? new THREE.CylinderGeometry(0.09, 0.26, 0.36, 10).translate(0, -0.24, 0);
    const bellMat = bell ? farm : new THREE.MeshLambertMaterial({ color: 0x5a4424, flatShading: true });
    let stacks = 0;
    defs.forEach((d, i) => {
      if (d.kind === "bell") {
        const pivot = new THREE.Group();
        // Hung from the arm of its post, 1.28 m above the rope point.
        pivot.position.set(d.point[0] + 0.15, d.point[1] + 1.28, d.point[2]);
        pivot.add(new THREE.Mesh(bellGeo, bellMat));
        this.group.add(pivot);
        this.bellPivots.set(i, pivot);
      } else if (d.kind === "crates") {
        this.stackBase.set(i, stacks * STACK.length);
        stacks++;
      } else if (d.kind === "tap") {
        // From the spout to the basin (dairy.ts).
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.02, 0.44, 6), new THREE.MeshLambertMaterial({ color: 0xa9cbd8, transparent: true, opacity: 0.75 }));
        w.position.set(46.44, 1.14, d.point[2]);
        w.visible = false;
        this.group.add(w);
        this.water.set(i, w);
      }
    });
    this.crates = new THREE.InstancedMesh(
      crate ?? new THREE.BoxGeometry(CRATE, CRATE, CRATE).translate(0, CRATE / 2, 0),
      crate ? farm : new THREE.MeshLambertMaterial({ color: 0x8b6a45, flatShading: true }),
      Math.max(1, stacks * STACK.length),
    );
    this.crates.name = "crate-stack";
    this.crates.frustumCulled = false;
    this.crates.count = stacks * STACK.length;
    this.group.add(this.crates);
    for (const i of this.stackBase.keys()) this.placeCrates(i, 0);
  }

  /** A new session: don't replay what already happened. */
  resync(): void {
    this.first = true;
  }

  /** `tick`: estimated current server tick; `listener`: where the local player hears from. */
  update(states: ArrayLike<NetDevice | undefined>, tick: number, listener: { x: number; z: number }): void {
    this.defs.forEach((d, i) => {
      const fired = states[i]?.firedTick ?? 0;
      const since = tick - fired;
      if (fired !== this.seen[i]) {
        this.seen[i] = fired;
        const inEarshot = Math.hypot(listener.x - d.point[0], listener.z - d.point[2]) <= d.hearRadius;
        // Don't replay an old firing on the first sync (joined or reconnected later).
        if (fired > 0 && !this.first && since < d.effectTicks && inEarshot) this.hooks?.fired(d, i);
      }
      const active = fired > 0 && since >= 0 && since < d.effectTicks;
      const pivot = this.bellPivots.get(i);
      if (pivot) {
        pivot.rotation.z = active ? Math.sin(since * 0.35) * 0.55 * (1 - since / d.effectTicks) : 0;
      } else if (d.kind === "crates") {
        // Topples in 0.5 s; comes back over 0.6 s when the effect ends.
        const k = !active ? 0 : since < 30 ? since / 30 : since > d.effectTicks - 36 ? (d.effectTicks - since) / 36 : 1;
        this.placeCrates(i, k);
      } else if (d.kind === "tap" || d.kind === "tractor") {
        const w = this.water.get(i);
        if (w) {
          w.visible = active;
          w.scale.set(1 + 0.2 * Math.sin(tick * 0.9), 1, 1 + 0.2 * Math.sin(tick * 1.1));
        }
        if (!active || Math.abs(tick - this.puffAt) <= (w ? 60 : 18)) return;
        this.puffAt = tick;
        if (Math.hypot(listener.x - d.point[0], listener.z - d.point[2]) <= d.hearRadius) this.hooks?.running(d, i);
      }
    });
    this.first = false;
  }

  /** Lays out device `index`'s crates `k` of the way through toppling (0 standing, 1 down). */
  private placeCrates(index: number, k: number): void {
    const def = this.defs[index];
    const base = this.stackBase.get(index);
    if (!def || base === undefined) return;
    const e = k * k * (3 - 2 * k);
    STACK.forEach((c, i) => {
      const [rx, ry, rz, ryaw] = c.rest;
      const [dx, dy, dz, dyaw, droll] = c.down;
      // Crates arc as they fall: lift in the middle of the motion.
      const arc = Math.sin(e * Math.PI) * 0.25 * (ry > 0 ? 1 : 0);
      // The pallet top is 0.48 m below the device point.
      this.p.set(def.point[0] + rx + (dx - rx) * e, def.point[1] - 0.48 + ry + (dy - ry) * e + arc, def.point[2] + rz + (dz - rz) * e);
      this.q.setFromEuler(this.e.set(droll * e * 0.6, ryaw + (dyaw - ryaw) * e, droll * e));
      // A tipped crate rests on its lowest corner (its origin is the middle of its base).
      const up = this.m.makeRotationFromQuaternion(this.q).elements;
      this.p.y += (Math.abs(up[1]!) + Math.abs(up[9]!)) * (CRATE / 2) - Math.min(0, up[5]!) * CRATE;
      this.crates.setMatrixAt(base + i, this.m.compose(this.p, this.q, this.one));
    });
    this.crates.instanceMatrix.needsUpdate = true;
  }
}
