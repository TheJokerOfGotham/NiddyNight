import * as THREE from "three";
import type { MapDefinition } from "@niddynight/shared";
import type { QualitySettings } from "../core/quality.js";
import { surfaceOf } from "../render/surfaces.js";
import { buildShapesGeometry } from "./staticGeometry.js";

/**
 * Who is drawn into which shadow map: three.js asks a shadow camera's layers. Everything stays on layer 0
 * as well (what the player's camera and raycasts see).
 */
const FARM = 1, MOVER = 2, INDOOR = 3;

/** The map of what moves covers this far (m) around a point ahead of the camera, the same on every setting. */
const REACH = 30, AHEAD = 0.35;
/** Depth range of both moon maps (m). shadowFilter.ts counts in fractions of it. */
const NEAR = 5, FAR = 155;
/** Seconds between looks for new characters. */
const SCAN = 0.25;

/**
 * Moonlight and every shadow.
 *
 *  - The farm throws its moon shadow from a map drawn once (it never changes).
 *  - What moves has a small second map around the camera, drawn every frame. Characters and animals are
 *    in it on EVERY setting, at the same range, so nobody's shadow gives them away on one setting and not
 *    on another. Props and vehicles are in it on High; the other settings put a soft blob under them.
 *  - On High the lamps nearest to the camera throw shadows of furniture and props (LightView picks them).
 *    Characters are left out of those: a lamp throws a shadow round a corner, and only High would show it.
 *    Walls are left out too: lamps shine a little into the next room on every setting.
 *
 * Props, copies and decoys are one batch, so they are in all of these or in none.
 */
export class ShadowRig {
  readonly moon = new THREE.DirectionalLight(0xbccdff, 1.5);
  /** Shines nothing: it lends the moon its map of what moves (shadowFilter.ts). */
  private readonly movers = new THREE.DirectionalLight(0x000000, 0);
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly toMoon = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();
  private readonly farm = new Set<THREE.Object3D>();
  private readonly solids = new Set<THREE.Object3D>();
  private all = false;
  private casters = 0;
  private drawn = -1;
  private scanned = -Infinity;

  constructor(private readonly scene: THREE.Scene, private readonly renderer: THREE.WebGLRenderer, map: MapDefinition) {
    const { moon, movers } = this, b = map.bounds;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    // From the south-west, 45 degrees up: walls facing it stand out from the ground and from the walls beside them.
    moon.position.set(cx - 46, 56, cz + 30);
    moon.target.position.set(cx, 0, cz);
    this.toMoon.copy(moon.position).sub(moon.target.position).normalize();
    this.right.set(0, 1, 0).cross(this.toMoon).normalize();
    this.up.copy(this.toMoon).cross(this.right);
    // As tight as the farm allows: every texel counts.
    let w = 0, h = 0;
    const p = new THREE.Vector3();
    for (const x of [b.minX - 6, b.maxX + 6]) for (const z of [b.minZ - 6, b.maxZ + 6]) for (const y of [-1, 10]) {
      p.set(x, y, z).sub(moon.target.position);
      w = Math.max(w, Math.abs(p.dot(this.right)));
      h = Math.max(h, Math.abs(p.dot(this.up)));
    }
    Object.assign(moon.shadow.camera, { left: -w, right: w, top: h, bottom: -h, near: NEAR, far: FAR });
    moon.shadow.camera.layers.set(FARM);
    Object.assign(movers.shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: NEAR, far: FAR });
    movers.shadow.camera.layers.set(MOVER);
    for (const l of [moon, movers]) {
      l.castShadow = true;
      l.shadow.autoUpdate = false;
      l.shadow.normalBias = 0.03;
      l.shadow.bias = -0.0002;
    }
    // Order matters: the moon is shadow map 0, its helper shadow map 1.
    scene.add(moon, moon.target, movers, movers.target);
    renderer.shadowMap.autoUpdate = false;

    // Furniture and posts, for the lamps on High: shapes in code are plenty for a soft shadow.
    const furniture = new THREE.Mesh(buildShapesGeometry(map.shapes.filter((s) => {
      if (s.visible === false || s.emissive || s.kind === "ramp" || s.kind === "hip") return false;
      if (s.skin) return true;
      const surface = surfaceOf(s);
      if (surface === "siding" || surface === "wallpaper" || surface === "boards" || surface === "grass" || surface === "soil" || surface === "shingles") return false;
      const size = s.kind === "box" ? [...s.size].sort((a, c) => a - c) : s.kind === "cylinder" ? [s.radius * 2, s.radius * 2, s.height] : [9, 9, 9];
      // Boxes to stand things on, posts and rails; not floors, walls and ceilings.
      return size[1]! <= 1.3 && size[2]! <= 5 && size[0]! > 0.03;
    })), new THREE.MeshBasicMaterial());
    furniture.name = "lamp-shadow-casters";
    furniture.matrixAutoUpdate = false;
    furniture.castShadow = true;
    furniture.layers.set(INDOOR);
    scene.add(furniture);
  }

  /** The direction to the moon. */
  get direction(): THREE.Vector3 {
    return this.toMoon.clone();
  }

  /** The object and all that is in it stand still: they are in the farm's own shadow map if they cast. */
  addFarm(o: THREE.Object3D): void {
    this.farm.add(o);
    o.traverse((c) => c.layers.enable(FARM));
    this.redraw();
  }

  /** Things that move and are not characters: props and vehicles, shadows on High only. */
  addSolid(o: THREE.Object3D, lit = false): void {
    this.solids.add(o);
    o.traverse((c) => {
      c.layers.enable(MOVER);
      if (lit) c.layers.enable(INDOOR);
    });
  }

  /** A lamp's shadow camera sees furniture and props. */
  static forLamp(light: THREE.PointLight): void {
    light.shadow.camera.layers.set(INDOOR);
  }

  /** The farm changed (loaded, rebuilt): draw its map again. */
  redraw(): void {
    this.moon.shadow.needsUpdate = true;
  }

  applyQuality(q: QualitySettings): void {
    this.all = q.dynamicShadows === "all";
    for (const o of this.solids) o.traverse((c) => { if ((c as THREE.Mesh).isMesh && !(c as THREE.SkinnedMesh).isSkinnedMesh) c.castShadow = this.all; });
    for (const [l, size] of [[this.moon, q.shadowMapSize], [this.movers, q.moverShadowSize]] as const) {
      l.shadow.radius = l === this.moon ? 2 : 1;
      if (l.shadow.mapSize.x === size) continue;
      l.shadow.mapSize.set(size, size);
      l.shadow.map?.dispose();
      l.shadow.map = null;
    }
    this.scanned = -Infinity;
    this.drawn = -1;
    this.redraw();
  }

  /** Just before the scene is drawn: decides which maps to draw again. */
  update(camera: THREE.Camera, now: number, lamps: boolean): void {
    if (now - this.scanned > SCAN) {
      this.scanned = now;
      this.scan();
    }
    const { movers, focus } = this;
    // Nothing moves here: an empty map stays empty.
    if (this.casters > 0 || this.drawn !== 0) {
      this.drawn = this.casters;
      camera.getWorldDirection(focus);
      focus.y = 0;
      focus.setLength(Math.min(1, focus.length() * 2) * REACH * AHEAD).add(camera.position);
      focus.y = 0;
      // Whole texels only, or every edge would crawl as the camera moves.
      const texel = (REACH * 2) / movers.shadow.mapSize.x;
      const r = Math.round(focus.dot(this.right) / texel) * texel, u = Math.round(focus.dot(this.up) / texel) * texel, d = focus.dot(this.toMoon);
      movers.target.position.copy(this.right).multiplyScalar(r).addScaledVector(this.up, u).addScaledVector(this.toMoon, d);
      movers.position.copy(movers.target.position).addScaledVector(this.toMoon, 75);
      movers.updateMatrixWorld();
      movers.target.updateMatrixWorld();
      movers.shadow.needsUpdate = true;
    }
    this.renderer.shadowMap.needsUpdate = lamps || movers.shadow.needsUpdate || this.moon.shadow.needsUpdate;
  }

  /** Characters come and go: whoever has a skeleton casts. */
  private scan(): void {
    let n = 0;
    const look = (o: THREE.Object3D) => {
      if (!o.visible) return;
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
        o.castShadow = true;
        o.layers.enable(MOVER);
        n++;
      }
      for (const c of o.children) look(c);
    };
    for (const o of this.scene.children) if (!this.farm.has(o)) look(o);
    this.casters = n + (this.all ? this.solids.size : 0);
  }
}
