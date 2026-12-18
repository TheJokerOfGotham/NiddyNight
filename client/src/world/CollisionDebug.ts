import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import type { FormSpec, PhysicsWorld } from "@niddynight/shared";

/** Where a remote player's (or prop copy's) collider sits this frame. */
export interface DebugBody {
  form: FormSpec;
  x: number;
  y: number;
  z: number;
  /** Body heading (a box-shaped body is drawn turned with it). */
  heading: number;
}

const RED = 0xff2a2a;

/**
 * Testing branch: red wireframes of every collision shape. Everything in the client's own physics
 * world (map, props, doors, tractor, the local player) comes from Rapier's debug renderer, so it is
 * exactly what movement collides with. Remote players and prop copies are not in that world; their
 * capsules / cylinders are drawn from their form at the interpolated position.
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
  update(phys: PhysicsWorld, bodies: readonly DebugBody[], hide: RAPIER.Collider | null): void {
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

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i]!;
      let line = this.bodyPool[i];
      if (!line) {
        line = new THREE.LineSegments(undefined, this.material);
        this.bodyPool.push(line);
        this.group.add(line);
      }
      line.geometry = this.geometryFor(b.form);
      line.position.set(b.x, b.y, b.z);
      line.rotation.y = b.form.shape.kind === "box" ? b.heading : 0;
      line.visible = true;
    }
    for (let i = bodies.length; i < this.bodyPool.length; i++) this.bodyPool[i]!.visible = false;
  }

  private geometryFor(form: FormSpec): THREE.BufferGeometry {
    const sh = form.shape;
    const { kind, radius, halfHeight } = sh;
    const key = sh.kind === "box" ? `box:${sh.hx}:${halfHeight}:${sh.hz}` : `${kind}:${radius}:${halfHeight}`;
    let geo = this.bodyGeometries.get(key);
    if (!geo) {
      const solid = sh.kind === "box"
        ? new THREE.BoxGeometry(sh.hx * 2, halfHeight * 2, sh.hz * 2)
        : kind === "capsule"
          ? new THREE.CapsuleGeometry(radius, halfHeight * 2, 4, 12)
          : new THREE.CylinderGeometry(radius, radius, halfHeight * 2, 16, 1);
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
