import * as THREE from "three";
import { bodyPiece, fleshMaterial } from "../render/flesh.js";
import { WRIST } from "./clubInHand.js";

const STARS = 5;
const smooth = (v: number) => { const k = Math.min(1, Math.max(0, v)); return k * k * (3 - 2 * k); };

/**
 * A stun as the hunter sees it: the head is knocked down, then the view swims in slow circles that die
 * away, stars go round, the free hand comes up to the forehead and the club sags. Everything is a function of
 * how long the stun has run (the predicted move state), so it ends exactly when the hunter can move again.
 */
export class DazedView {
  /** Hangs from the camera, like the club. */
  readonly group = new THREE.Group();
  /** What to add to the camera's rotation (rad). Zero when nothing is wrong. */
  readonly view = { nod: 0, turn: 0, roll: 0 };
  /** How far the club sags, 0..1. */
  sag = 0;
  private readonly hand = new THREE.Group();
  private readonly stars: THREE.Mesh[] = [];
  private readonly glow = new THREE.MeshBasicMaterial({ color: 0xffc766, transparent: true, fog: false });
  private spin = 0;

  constructor() {
    const hand = bodyPiece("hunter", ["hand.l", "elbow.l"], [-WRIST[0], WRIST[1], WRIST[2]], fleshMaterial());
    if (hand) this.hand.add(hand);
    this.hand.scale.setScalar(1.05);
    const star = new THREE.OctahedronGeometry(0.011, 0);
    for (let i = 0; i < STARS; i++) {
      const s = new THREE.Mesh(star, this.glow);
      this.stars.push(s);
      this.group.add(s);
    }
    this.group.add(this.hand);
    this.group.visible = false;
  }

  /** `left` of `total` seconds of stun (0: none). `steady`: "Reduce motion", so the view itself keeps still. */
  update(dt: number, left: number, total: number, steady: boolean): void {
    const v = this.view;
    this.group.visible = left > 0;
    if (left <= 0) {
      v.nod = v.turn = v.roll = this.sag = 0;
      return;
    }
    const t = total - left;
    // Everything has worn off in the last half second.
    const over = smooth(left / 0.6), worse = over * (0.45 + 0.55 * (left / total));
    const blow = smooth(t / 0.07) * Math.exp(-t * 2.6);
    const swim = smooth((t - 0.15) / 0.5) * worse;
    v.nod = steady ? 0 : -0.5 * blow + (0.06 * Math.sin(t * 2.7) - 0.05) * swim;
    v.turn = steady ? 0 : 0.06 * Math.sin(t * 1.9 + 0.6) * swim;
    v.roll = steady ? 0 : 0.16 * blow * Math.cos(t * 9) + 0.11 * Math.sin(t * 2.2) * swim;
    this.sag = smooth(t / 0.25) * over;

    // The palm to the brow, rubbing it.
    const up = smooth((t - 0.3) / 0.35) * smooth((left - 0.1) / 0.45), rub = Math.sin(t * 7) * 0.012;
    this.hand.position.set(-0.27 - 0.16 * (1 - up) + rub, 0.15 - 0.5 * (1 - up), -0.36);
    this.hand.rotation.set(0.25, -0.35, 1.95 - 0.5 * (1 - up) + rub * 3);
    this.hand.visible = up > 0.01;

    this.spin += dt * (2.2 + 2.6 * worse);
    this.glow.opacity = smooth(t / 0.2) * over;
    this.stars.forEach((s, i) => {
      const a = this.spin + (i / STARS) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.3, 0.17 + 0.025 * Math.sin(a * 2 + i) + 0.03 * Math.sin(a), -0.62 + Math.sin(a) * 0.16);
      s.rotation.set(a * 2, a * 3, 0);
      s.scale.setScalar(0.8 + 0.5 * Math.abs(Math.sin(this.spin * 3 + i * 1.7)));
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    this.glow.dispose();
  }
}
