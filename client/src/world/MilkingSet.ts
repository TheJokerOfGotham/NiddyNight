import * as THREE from "three";
import { BALANCE, COW, COWS, cowStool } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { applyDetail } from "../render/detailTextures.js";
import { BUCKET, GULPS, TEAT, bucketPose, pull, squirts, type MilkPose } from "../player/milkPose.js";

const lambert = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
const WOOD = lambert(0x7a5a3a), LEG = lambert(0x4a3524), TIN = new THREE.MeshLambertMaterial({ color: 0x9aa0a4, flatShading: true, side: THREE.DoubleSide }), BAND = lambert(0x6d7478);
const FARM = new THREE.MeshLambertMaterial({ vertexColors: true });
applyDetail(FARM);
const MILK = new THREE.MeshLambertMaterial({ color: 0xf6f1e4, emissive: 0x2a2822 });

/**
 * The stool and bucket somebody milks a cow with, and the milk. They exist only while a survivor sits
 * there (the loose stools and buckets about the barn are props, and may be players). Also keeps the
 * time of it, which the milker's pose follows (CharacterRig.milk).
 */
export class MilkingSet implements MilkPose {
  readonly group = new THREE.Group();
  t = 0;
  drinkT = 0;
  onSquirt: ((x: number, y: number, z: number) => void) | null = null;
  onGulp: ((x: number, y: number, z: number, last: boolean) => void) | null = null;
  private readonly bucket = new THREE.Group();
  private readonly milk: THREE.Mesh;
  private readonly streams: THREE.Mesh[];

  constructor(scene: THREE.Scene, index: number) {
    const at = cowStool(COWS[index]!);
    const stool = modelGeometry("milking_set.stool"), pail = modelGeometry("milking_set.bucket");
    if (stool) this.group.add(new THREE.Mesh(stool, FARM));
    else this.addStool();
    if (pail) this.bucket.add(new THREE.Mesh(pail, FARM));
    else this.addPail();
    this.milk = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.004, 12), MILK);
    this.bucket.add(this.milk);
    this.streams = [-1, 1].map((side) => {
      const s = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.005, 1, 5), MILK);
      s.position.x = side * 0.045;
      this.group.add(s);
      return s;
    });
    this.group.add(this.bucket);
    this.group.position.set(at.x, 0, at.z);
    this.group.rotation.y = at.yaw;
    this.group.visible = false;
    scene.add(this.group);
  }

  /** Fallbacks for models that didn't load. */
  private addStool(): void {
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.045, 9), WOOD);
    seat.position.y = COW.stoolHeight - 0.022;
    this.group.add(seat);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5, leg = new THREE.Mesh(new THREE.BoxGeometry(0.035, COW.stoolHeight - 0.03, 0.035), LEG);
      leg.position.set(Math.sin(a) * 0.1, (COW.stoolHeight - 0.03) / 2, Math.cos(a) * 0.1);
      this.group.add(leg);
    }
  }
  private addPail(): void {
    const r = BUCKET.radius, h = BUCKET.height;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.76, h, 12, 1, true).translate(0, h / 2, 0), TIN);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.76, r * 0.76, 0.012, 12).translate(0, 0.006, 0), TIN);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.009, 5, 14).rotateX(Math.PI / 2).translate(0, h, 0), BAND);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 5, 12, Math.PI).rotateX(-1.9).translate(0, h - 0.01, 0), BAND);
    this.bucket.add(wall, floor, rim, handle);
  }

  get active(): boolean {
    return this.group.visible;
  }

  /** `seated`: somebody is on the stool; `drinking`: and has the bucket. */
  update(dt: number, seated: boolean, drinking: boolean): void {
    this.group.visible = seated;
    if (!seated) { this.t = this.drinkT = 0; return; }
    const shots = squirts(this.t), was = this.drinkT, p = this.group.position;
    this.t += dt;
    if (drinking) this.drinkT += dt;
    else if (squirts(this.t) > shots) this.onSquirt?.(p.x, 0.3, p.z);
    GULPS.forEach((g, i) => {
      if (was < g && this.drinkT >= g) this.onGulp?.(p.x, 1, p.z, i === GULPS.length - 1);
    });

    const b = bucketPose(this), { hand, k } = pull(this);
    this.bucket.position.set(0, b.y, -b.ahead);
    this.bucket.rotation.x = b.tip;
    // Fills as it is milked, and empties as they drink.
    const full = drinking ? Math.max(0, 1 - this.drinkT / 1.8) : Math.min(1, this.t / (BALANCE.milk.milkTicks / 60));
    const level = 0.015 + full * BUCKET.height * 0.62, r = BUCKET.radius * (0.76 + (0.24 * level) / BUCKET.height) - 0.004;
    this.milk.position.y = level;
    this.milk.scale.set(r, 1, r);
    this.milk.visible = full > 0.03;
    this.streams.forEach((s, i) => {
      s.visible = !drinking && i === hand && k > 0.35;
      const top = TEAT.y - 0.07, low = b.y + level;
      s.scale.y = top - low;
      s.position.y = (top + low) / 2;
      s.position.z = -TEAT.ahead + 0.05;
    });
  }
}
