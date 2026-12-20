import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { posedCollider, type FormSpec, type PhysicsWorld, type PushBody } from "@niddynight/shared";

/** Where a remote player's (or prop copy's) collider sits this frame. */
export interface DebugBody {
  form: FormSpec;
  x: number;
  y: number;
  z: number;
  /** Body heading (a box-shaped body is drawn turned with it). */
  heading: number;
  /** Its lean, and the pose that means (a prop falling over, lying or rolling is drawn on its side). */
  tiltX: number;
  tiltZ: number;
  pose: number;
}

const RED = 0xff2a2a;

/**
 * Testing branch: red wireframes of every collision shape. Everything in the client's own physics
 * world (map, props, doors, tractor, the local player) comes from Rapier's debug renderer, so it is
 * exactly what movement collides with. Remote players, prop copies and the animals are not in that
 * world; their shapes are drawn from their form (and pose) at the interpolated position.
 */
export class CollisionDebug {
  readonly group = new THREE.Group();
  private readonly material = new THREE.LineBasicMaterial({ color: RED, transparent: true, opacity: 0.9 });
  private readonly worldLines: THREE.LineSegments;
  private readonly bodyGeometries = new Map<string, THREE.BufferGeometry>();
  private readonly bodyPool: THREE.LineSegments[] = [];

  constructor(scene: THREE.Scene, enabled: boolean) {
    this.worldLines = new THREE.LineSegments(new THREE.BufferGeometry(), this.material);
    this.worldLines.frustumCulled = false;
    this.group.add(this.worldLines);
    this.group.visible = enabled;
    scene.add(this.group);
  }

  get enabled(): boolean {
    return this.group.visible;
  }

  set enabled(on: boolean) {
    this.group.visible = on;
  }

  /** `hide`: a collider not to draw (the local player's own, in first person: it surrounds the camera). */
  update(phys: PhysicsWorld, bodies: readonly DebugBody[], animals: readonly PushBody[], hide: RAPIER.Collider | null): void {
    if (!this.group.visible) return;
    const { vertices } = hide ? phys.world.debugRender(undefined, (c) => c.handle !== hide.handle) : phys.world.debugRender();
    const geo = this.worldLines.geometry;
    const attr = geo.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (attr && attr.array.length === vertices.length) {
      (attr.array as Float32Array).set(vertices);
      attr.needsUpdate = true;
    } else {
      geo.setAttribute("position", new THREE.BufferAttribute(vertices.slice(), 3));
    }

    let n = 0;
    const next = () => {
      let line = this.bodyPool[n];
      if (!line) {
        line = new THREE.LineSegments(undefined, this.material);
        this.bodyPool.push(line);
        this.group.add(line);
      }
      n++;
      line.visible = true;
      return line;
    };
    for (const b of bodies) {
      const line = next();
      const p = b.form.params.pose, leaning = posedCollider(p, b);
      if (p && leaning) {
        line.geometry = this.solid(p.lieBox ? { kind: "box", ...p.lieBox } : { kind: "cylinder", radius: p.radius }, leaning.halfLength);
        line.position.set(b.x + leaning.offset.x, b.y + leaning.offset.y, b.z + leaning.offset.z);
        line.quaternion.copy(leaning.rotation);
        continue;
      }
      line.geometry = this.solid(b.form.shape, b.form.shape.halfHeight);
      line.position.set(b.x, b.y, b.z);
      line.rotation.set(0, b.form.shape.kind === "box" ? b.heading : 0, 0);
    }
    // An animal: a circle drawn along its back, as high as it is.
    for (const a of animals) {
      const line = next(), reach = Math.hypot(a.ax ?? 0, a.az ?? 0);
      line.geometry = this.solid({ kind: "long", radius: a.radius, reach }, (a.top - a.bottom) / 2);
      line.position.set(a.x, (a.top + a.bottom) / 2, a.z);
      line.rotation.set(0, Math.atan2(a.ax ?? 0, a.az ?? 0), 0);
    }
    for (let i = n; i < this.bodyPool.length; i++) this.bodyPool[i]!.visible = false;
  }

  private solid(sh: { kind: "box"; hx: number; hz: number } | { kind: "capsule" | "cylinder"; radius: number } | { kind: "long"; radius: number; reach: number }, halfHeight: number): THREE.BufferGeometry {
    const key = sh.kind === "box" ? `box:${sh.hx}:${halfHeight}:${sh.hz}` : `${sh.kind}:${sh.radius}:${sh.kind === "long" ? sh.reach.toFixed(3) : ""}:${halfHeight}`;
    let geo = this.bodyGeometries.get(key);
    if (!geo) {
      const solid = sh.kind === "box"
        ? new THREE.BoxGeometry(sh.hx * 2, halfHeight * 2, sh.hz * 2)
        : sh.kind === "capsule"
          ? new THREE.CapsuleGeometry(sh.radius, halfHeight * 2, 4, 12)
          : sh.kind === "long"
            ? new THREE.CapsuleGeometry(sh.radius, sh.reach * 2, 1, 12).rotateX(Math.PI / 2).scale(1, halfHeight / sh.radius, 1)
            : new THREE.CylinderGeometry(sh.radius, sh.radius, halfHeight * 2, 16, 1);
      geo = new THREE.WireframeGeometry(solid);
      solid.dispose();
      this.bodyGeometries.set(key, geo);
    }
    return geo;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.worldLines.geometry.dispose();
    for (const g of this.bodyGeometries.values()) g.dispose();
    this.material.dispose();
  }
}
