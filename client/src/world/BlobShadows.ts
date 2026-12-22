import * as THREE from "three";

/**
 * Soft contact shadows (Milestone 7): a dark, blurred disc on the surface under
 * everything that moves or could move: every prop (originals, players' copies
 * and decoys alike: identical blob for identical type and pose), and every
 * character. One InstancedMesh, one draw call, no allocations per frame.
 * Used where props and vehicles throw no real shadows (Low, Medium).
 */
/** Room for every original prop (143 since the prop-variety pass), every copy and decoy, and the characters. */
const MAX = 224;

export class BlobShadows {
  readonly mesh: THREE.InstancedMesh;
  /** Off where everything that moves throws a real shadow (High). */
  enabled = true;
  private n = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  /** x, y, z, radius of this frame's blobs (for de-duplication). */
  private readonly xs = new Float32Array(MAX * 4);

  constructor() {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(0,0,0,0.55)");
    grad.addColorStop(0.55, "rgba(0,0,0,0.32)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MAX);
    this.mesh.name = "blob-shadows";
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** Start a frame's list. */
  begin(): void {
    this.n = 0;
  }

  /** A blob of `radius` under a base point (x, y = the surface it stands on, z). */
  add(x: number, y: number, z: number, radius: number): void {
    if (this.n >= MAX || !this.enabled) return;
    // Two identical blobs in the same place (a copy still standing on its original) are drawn once,
    // or the shadow would darken and give the copy away.
    for (let i = 0; i < this.n; i++) {
      const k = i * 4;
      if (Math.abs(this.xs[k]! - x) < 0.03 && Math.abs(this.xs[k + 1]! - y) < 0.03 && Math.abs(this.xs[k + 2]! - z) < 0.03 && Math.abs(this.xs[k + 3]! - radius) < 1e-3) return;
    }
    const k = this.n * 4;
    this.xs[k] = x; this.xs[k + 1] = y; this.xs[k + 2] = z; this.xs[k + 3] = radius;
    const d = radius * 2.3;
    this.mesh.setMatrixAt(this.n++, this.m.compose(this.p.set(x, y + 0.015, z), this.q, this.s.set(d, d, 1)));
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  get count(): number {
    return this.n;
  }
}
