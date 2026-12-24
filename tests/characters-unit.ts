/**
 * The people as the client draws them, offline, with the real models:  npm run test:characters
 *
 * Every body at every quality level: fewer triangles on the same bones, weights that add up, inside its
 * bounds. The hunter's own view of a stun: it lasts as long as the stun does and leaves nothing behind.
 */
import "./support/models.js";
import * as THREE from "three";
import { BALANCE } from "@niddynight/shared";
import { skinModel } from "../client/src/assets/modelLibrary.js";
import type { QualityLevel } from "../client/src/core/quality.js";
import { CharacterRig } from "../client/src/player/CharacterRig.js";
import { DazedView } from "../client/src/player/dazed.js";
import { setFleshLevel } from "../client/src/render/flesh.js";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const LEVELS: QualityLevel[] = ["low", "medium", "high"];
const skinOf = (root: THREE.Object3D) => { let m: THREE.SkinnedMesh | null = null; root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) m ??= o as THREE.SkinnedMesh; }); return m as THREE.SkinnedMesh | null; };

section("Bodies");
for (const kind of ["survivor", "hunter"] as const) {
  const rig = new CharacterRig(kind, 0x6a8caf), scene = new THREE.Scene().add(rig.root), body = skinOf(rig.root);
  if (!body) { check(`the ${kind} is drawn with its model`, false); continue; }
  const bones = body.skeleton.bones, tris: number[] = [];
  const wrong: string[] = [], v = new THREE.Vector3(), box = new THREE.Box3();
  for (let i = 0; i < 60; i++) rig.update(1 / 60, 0, false, false); // stands easy
  for (const level of LEVELS) {
    setFleshLevel(level, scene);
    scene.updateMatrixWorld(true);
    body.skeleton.update();
    const g = body.geometry, w = g.attributes.skinWeight!, b = g.attributes.skinIndex!;
    tris.push(g.index!.count / 3);
    box.makeEmpty();
    for (let i = 0; i < w.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) { sum += w.getComponent(i, k); if (b.getComponent(i, k) >= bones.length) wrong.push(`${level}: bone ${b.getComponent(i, k)}`); }
      if (Math.abs(sum - 1) > 0.02) wrong.push(`${level}: weights ${sum.toFixed(2)}`);
      box.expandByPoint(body.getVertexPosition(i, v).applyMatrix4(body.matrixWorld));
      if (body.boundingSphere!.distanceToPoint(v) > 0) wrong.push(`${level}: outside its bounds`);
    }
    if (body.skeleton.bones !== bones) wrong.push(`${level}: other bones`);
  }
  check(`${kind}: every quality level hangs on the same bones, whole and inside its bounds`, wrong.length === 0, [...new Set(wrong)].slice(0, 4).join("; "));
  check(`${kind}: a lower level has fewer triangles`, tris[0]! < tris[1]! && tris[1]! < tris[2]!, `${tris.join(" / ")}`);
  const size = box.getSize(new THREE.Vector3());
  check(`${kind}: stands on the ground, the size of a person`, Math.abs(box.min.y) < 0.06 && size.y > 1.6 && size.y < 2.2, `${size.y.toFixed(2)} m tall, feet at ${box.min.y.toFixed(3)} m`);
}
{
  // In every pose the body stays inside the fixed bounds it is culled by, so nobody vanishes at the edge of the screen.
  const out: string[] = [], v = new THREE.Vector3();
  setFleshLevel("low");
  for (const kind of ["survivor", "hunter"] as const) for (const [pose, speed, air, caged, seated, downed] of [["runs", 6, false, false, false, false], ["jumps", 4, true, false, false, false], ["sits caged", 0, false, true, false, false], ["drives", 0, false, false, true, false], ["crawls", 0.6, false, false, false, true]] as const) {
    if (kind === "hunter" && (pose === "sits caged" || pose === "crawls")) continue;
    const rig = new CharacterRig(kind, 0x6a8caf), body = skinOf(rig.root)!;
    for (let i = 0; i < 120; i++) {
      rig.update(1 / 60, speed, air, caged, seated, downed);
      if (i % 20) continue;
      rig.root.updateMatrixWorld(true);
      body.skeleton.update();
      for (let k = 0; k < body.geometry.attributes.position!.count; k += 7) {
        body.getVertexPosition(k, v).applyMatrix4(body.matrixWorld);
        if (!(body.boundingSphere!.distanceToPoint(v) <= 0)) { out.push(`${kind} ${pose}`); break; }
      }
    }
  }
  check("running, jumping, caged, driving, crawling: the whole body stays inside its bounds", out.length === 0, [...new Set(out)].join(", "));
}
check("the survivor's own hands have a model", !!skinModel("survivor.own"));

section("The hunter's own view of a stun");
{
  const total = BALANCE.headJump.stunTicks / 60, dt = 1 / 60;
  const stun = (steady: boolean) => {
    const d = new DazedView(), at = (left: number) => { d.update(dt, left, total, steady); return { ...d.view, sag: d.sag, seen: d.group.visible }; };
    const before = at(0), during = Array.from({ length: BALANCE.headJump.stunTicks }, (_, i) => at(total - i / 60)), after = at(0);
    return { before, during, after };
  };
  const { before, during, after } = stun(false);
  const calm = (v: typeof before) => !v.seen && v.nod === 0 && v.turn === 0 && v.roll === 0 && v.sag === 0;
  const most = (k: "nod" | "turn" | "roll" | "sag", v = during) => Math.max(...v.map((x) => Math.abs(x[k])));
  check("nothing before it, and nothing left once the hunter can move again", calm(before) && calm(after));
  check("the head is knocked down, the view swims and the club sags, all the while with stars", during.every((v) => v.seen) && Math.min(...during.slice(0, 20).map((v) => v.nod)) < -0.15 && most("roll") > 0.04 && most("turn") > 0.02 && most("sag") > 0.9);
  const jump = Math.max(...(["nod", "turn", "roll"] as const).map((k) => Math.max(...during.map((v, i) => Math.abs(v[k] - (during[i - 1] ?? before)[k])))));
  const last = during[during.length - 1]!;
  check("it never jerks, not even at the end", jump < 0.15 && Math.abs(last.nod) + Math.abs(last.turn) + Math.abs(last.roll) < 0.01 && last.sag < 0.02, `at most ${jump.toFixed(3)} rad a frame`);
  const { during: still } = stun(true);
  check("Reduce motion: the view keeps still, the stars and the club still tell", most("nod", still) + most("turn", still) + most("roll", still) === 0 && still.every((v) => v.seen) && most("sag", still) > 0.9);
}

console.log(failures === 0 ? "\nAll character checks passed." : `\n${failures} character check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
