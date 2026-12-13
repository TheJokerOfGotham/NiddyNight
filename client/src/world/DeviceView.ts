import * as THREE from "three";
import type { DeviceDef, NetDevice } from "@niddynight/shared";

/** What a device does on the client when it goes off (sounds and puffs come from Effects). */
export interface DeviceHooks {
  /** The device went off within earshot (once per firing). */
  fired(def: DeviceDef, index: number): void;
  /** While the tractor runs: an exhaust puff now and then. */
  running(def: DeviceDef, index: number): void;
}

const CRATE = 0.55;
/** Crate stack: resting offsets (on the pallet) and toppled offsets/rotations, relative to the stack point. */
const STACK: Array<{ rest: [number, number, number, number]; down: [number, number, number, number, number] }> = [
  { rest: [-0.3, 0, 0, 0.05], down: [-0.55, 0, 0.25, 0.4, 0] },
  { rest: [0.3, 0, 0, -0.08], down: [0.7, 0, -0.1, -0.3, 0] },
  { rest: [0, CRATE, 0, 0.2], down: [0.15, 0, 0.85, 1.1, 1.2] },
  { rest: [-0.02, CRATE * 2, 0.02, -0.15], down: [-0.9, 0, -0.55, 0.7, -1.4] },
];

/**
 * Distraction devices: the farm bell (swings while ringing), the barn tractor
 * (exhaust puffs while it runs) and the crate stack (topples, comes back
 * later). Driven by each device's synced `firedTick`, so a late joiner sees
 * the stack already down. Only players within the device's hearing radius get
 * the sound and the "fired" hook.
 */
export class DeviceView {
  readonly group = new THREE.Group();
  private readonly bell: THREE.Mesh | null = null;
  private readonly bellPivot = new THREE.Group();
  private readonly crates: THREE.InstancedMesh;
  private readonly seen: number[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private puffAt = 0;
  private first = true;

  /** Set by the session (sounds and puffs live in its Effects). */
  hooks: DeviceHooks | null = null;

  constructor(private readonly defs: readonly DeviceDef[]) {
    this.seen = defs.map(() => 0);
    const bell = defs.find((d) => d.kind === "bell");
    if (bell) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.26, 0.36, 10).translate(0, -0.24, 0), new THREE.MeshLambertMaterial({ color: 0x5a4424, flatShading: true }));
      this.bellPivot.position.set(bell.point[0] + 0.15, 2.48, bell.point[2]);
      this.bellPivot.add(mesh);
      this.group.add(this.bellPivot);
      this.bell = mesh;
    }
    this.crates = new THREE.InstancedMesh(new THREE.BoxGeometry(CRATE, CRATE, CRATE).translate(0, CRATE / 2, 0), new THREE.MeshLambertMaterial({ color: 0x8b6a45, flatShading: true }), STACK.length);
    this.crates.name = "crate-stack";
    this.crates.frustumCulled = false;
    this.group.add(this.crates);
    this.placeCrates(0);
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
      if (d.kind === "bell" && this.bell) {
        this.bellPivot.rotation.z = active ? Math.sin(since * 0.35) * 0.55 * (1 - since / d.effectTicks) : 0;
      } else if (d.kind === "crates") {
        // Topples in 0.5 s; comes back over 0.6 s when the effect ends.
        const k = !active ? 0 : since < 30 ? since / 30 : since > d.effectTicks - 36 ? (d.effectTicks - since) / 36 : 1;
        this.placeCrates(k);
      } else if (d.kind === "tractor" && active && tick - this.puffAt > 18) {
        this.puffAt = tick;
        if (Math.hypot(listener.x - d.point[0], listener.z - d.point[2]) <= d.hearRadius) this.hooks?.running(d, i);
      }
    });
    this.first = false;
  }

  private placeCrates(k: number): void {
    const def = this.defs.find((d) => d.kind === "crates");
    if (!def) return;
    const e = k * k * (3 - 2 * k);
    STACK.forEach((c, i) => {
      const [rx, ry, rz, ryaw] = c.rest;
      const [dx, dy, dz, dyaw, droll] = c.down;
      // Crates arc as they fall: lift in the middle of the motion.
      const arc = Math.sin(e * Math.PI) * 0.25 * (ry > 0 ? 1 : 0);
      this.p.set(def.point[0] + rx + (dx - rx) * e, 0.12 + ry + (dy - ry) * e + arc, def.point[2] + rz + (dz - rz) * e);
      this.q.setFromEuler(this.e.set(droll * e * 0.6, ryaw + (dyaw - ryaw) * e, droll * e));
      this.crates.setMatrixAt(i, this.m.compose(this.p, this.q, this.one));
    });
    this.crates.instanceMatrix.needsUpdate = true;
  }
}
