/**
 * Rolling props look as they roll (no server or browser needed):
 *   npx tsx --conditions=source tests/rolling-unit.ts
 *
 * Physics rolls every rollable prop as a cylinder round its own upright axis (PoseProfile.radius); the
 * models replaced only how it looks. So each model must be round about that axis, centred on it, and as
 * thick as the cylinder, and the drawn copy must turn with the distance it covers without a jump
 * between falling, lying and getting up. Runs the real movement step and the real PropView.
 */
import * as THREE from "three";
import {
  Button, FIXED_DT, PLAYER_SHAPE, POSE, PROP_TYPES, ROLLING, createFormCollider, createMoveState, createPhysicsWorld, formSpec, initPhysics, stepMovement,
  type MapDefinition, type PropInstance, type PropType,
} from "@niddynight/shared";
import { PropView } from "../client/src/world/PropView.js";
import { buildShapesGeometry } from "../client/src/world/staticGeometry.js";
import { TEST_LEVEL } from "./fixtures/testLevel.js";
import { modelGeometry } from "./support/models.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const rollable = PROP_TYPES.filter((t) => t.movement.pose!.rollable);
const PROPS: PropInstance[] = PROP_TYPES.map((t, i) => ({ id: i, type: t.id, pos: [0, 0, 0], yaw: 0 }));
const cm = (m: number) => (m * 100).toFixed(1);

/** Everything drawn of a prop, at rest. */
const pointsOf = (t: PropType, kit = false): THREE.Vector3[] => {
  const geometries = [t.id, ...t.parts.map((p) => `${t.id}.${p.id}`)].map((name, i) => (kit ? undefined : modelGeometry(name)) ?? buildShapesGeometry(i ? t.parts[i - 1]!.shapes : t.shapes));
  return geometries.flatMap((g) => { const p = g.attributes.position!; return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i)); });
};

/** How far the prop reaches from its axis towards the ground, for a full turn lying on its side. */
const TURNS = 180;
const profile = (points: readonly THREE.Vector3[]) => {
  const reach = Array.from({ length: TURNS }, (_, i) => {
    const a = (i / TURNS) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    return points.reduce((m, p) => Math.max(m, p.x * c + p.z * s), 0);
  });
  // Off centre by the first harmonic of the reach; the typical reach is what it looks as thick as.
  let ox = 0, oz = 0;
  reach.forEach((r, i) => { const a = (i / TURNS) * Math.PI * 2; ox += (2 / TURNS) * r * Math.cos(a); oz += (2 / TURNS) * r * Math.sin(a); });
  return { min: Math.min(...reach), max: Math.max(...reach), mid: [...reach].sort((a, b) => a - b)[TURNS / 2]!, off: Math.hypot(ox, oz) };
};

console.log("prop           size (r x l)   model gap to the ground   off centre | shapes gap   | drawn roll: gap        slip    jump");
const thick: string[] = [], sinks: string[] = [], wobbly: string[] = [], slips: string[] = [], jumps: string[] = [], unfinished: string[] = [];
/** The points of the geometry a copy is drawn with right now. */
const drawnPoints = (key: string): THREE.Vector3[] => {
  const range = view.mesh.getGeometryRangeAt(view.mesh.getGeometryIdAt(view.copyEntries.get(key)!.instance))!, p = view.mesh.geometry.attributes.position!;
  return Array.from({ length: range.vertexCount }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, range.vertexStart + i));
};
const view = new PropView({ props: [] } as unknown as MapDefinition, new THREE.MeshLambertMaterial());
for (const t of rollable) {
  const pose = t.movement.pose!, points = pointsOf(t), m = profile(points), kit = profile(pointsOf(t, true));

  // Roll it for real on flat ground: walk, tip over (C), roll, coast, get up; draw every tick.
  const phys = createPhysicsWorld(TEST_LEVEL), form = formSpec(PROPS, PROPS.findIndex((p) => p.type === t.id));
  const s = createMoveState(0, -form.centerToBase + PLAYER_SHAPE.skin, -4), collider = createFormCollider(phys, form, s.x, s.y, s.z);
  const turned = new THREE.Matrix4();
  const lowest = [Infinity, -Infinity];
  let slip = 0, jump = 0, rolled = 0, floor = 0, was: { m: THREE.Matrix4; pose: number; x: number; z: number; tilt: number } | null = null, tipped = false;
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  let done = false, drawn: THREE.Vector3[] | null = null;
  for (let tick = 0; tick < 900 && !done; tick++) {
    const run = tick >= 20 && tick < 150, b = (run ? Button.Forward : 0) | (tick === 70 ? Button.Roll : 0);
    stepMovement(phys, collider, s, { buttons: b, yaw: Math.PI, pitch: 0 }, FIXED_DT, form.params);
    const base = s.y + form.centerToBase;
    if (tick === 19) floor = base;
    view.setCopy("me", t.id, s.x, base, s.z, s.heading, s.tiltX, s.tiltZ);
    const now = { m: view.copyEntries.get("me")!.rest.clone(), pose: s.pose, x: s.x, z: s.z, tilt: Math.hypot(s.tiltX, s.tiltZ) };
    if (was && s.pose !== POSE.upright) {
      tipped = true;
      // The middle of the drawn prop can't move further in a tick than its speed and turning allow.
      const mid = v.set(0, t.collision.height / 2, 0).applyMatrix4(now.m).distanceTo(w.set(0, t.collision.height / 2, 0).applyMatrix4(was.m));
      const allowed = (Math.hypot(s.vx, s.vz) + Math.abs(s.vy) + ROLLING.maxFallRate * Math.hypot(pose.radius, t.collision.height)) * FIXED_DT;
      jump = Math.max(jump, mid - allowed);
    }
    if (was && s.pose === POSE.lying && was.pose === POSE.lying) {
      drawn ??= drawnPoints("me");
      const low = drawn.reduce((y, p) => Math.min(y, v.copy(p).applyMatrix4(now.m).y), Infinity) - floor;
      lowest[0] = Math.min(lowest[0]!, low); lowest[1] = Math.max(lowest[1]!, low);
      // The turn since the last tick, as the distance the cylinder's skin covered.
      const turn = new THREE.Quaternion().setFromRotationMatrix(now.m).multiply(new THREE.Quaternion().setFromRotationMatrix(was.m).invert());
      slip += Math.abs(2 * Math.acos(Math.min(1, Math.abs(turn.w))) * pose.radius - Math.hypot(now.x - was.x, now.z - was.z));
      rolled += Math.hypot(now.x - was.x, now.z - was.z);
    }
    if (s.pose === POSE.lying) {
      // Model space to the cylinder's: undo the lean and the spin.
      const lean = new THREE.Quaternion().setFromAxisAngle(v.set(s.tiltX, 0, s.tiltZ).normalize(), now.tilt).multiply(new THREE.Quaternion().setFromAxisAngle(w.set(0, 1, 0), s.heading));
      // The keg's axis is that of its staves, 0.4 m above the cradle's base.
      const middle = w.set(0, t.id === "keg" ? 0.4 : 0, 0).applyMatrix4(now.m).y;
      const at = new THREE.Vector3(0, -t.collision.height / 2, 0).applyQuaternion(lean).add(new THREE.Vector3(s.x, middle, s.z));
      turned.copy(now.m).invert().multiply(new THREE.Matrix4().compose(at, lean, new THREE.Vector3(1, 1, 1)));
    }
    done = tipped && s.pose === POSE.upright && now.tilt === 0;
    was = now;
  }
  view.removeCopy("me");
  if (lowest[1]! > 0.02) thick.push(`${t.id} ${cm(lowest[1]!)} cm`);
  if (lowest[0]! < -0.02) sinks.push(`${t.id} ${cm(-lowest[0]!)} cm`);
  // In the frame of the cylinder it rolls as: round the line through the middle of the lying body.
  const axisUp = new THREE.Matrix4().copy(turned).invert();
  const round = profile((drawn ?? []).map((p) => p.clone().applyMatrix4(axisUp)));
  if (round.off > 0.01 || round.max - round.min > 0.03 || pose.radius - round.mid > 0.03) wobbly.push(`${t.id} off centre ${cm(round.off)}, reach varies ${cm(round.max - round.min)}, ${cm(pose.radius - round.mid)} thinner than its cylinder`);
  const slid = rolled ? slip / rolled : 1;
  if (slid > 0.02) slips.push(`${t.id} ${(slid * 100).toFixed(1)}%`);
  if (jump > 0.005) jumps.push(`${t.id} ${cm(jump)} cm`);
  if (!done || rolled < 1) unfinished.push(`${t.id} rolled ${rolled.toFixed(2)} m`);
  console.log(`${t.id.padEnd(13)} ${pose.radius.toFixed(2)} x ${pose.length.toFixed(2)}   ${cm(pose.radius - m.max).padStart(5)} .. ${cm(pose.radius - m.min).padStart(4)} cm        ${cm(m.off)} cm     | ${cm(pose.radius - kit.max).padStart(4)} .. ${cm(pose.radius - kit.min).padStart(4)} | ${cm(lowest[0]!).padStart(5)} .. ${cm(lowest[1]!).padStart(4)} cm  ${(slid * 100).toFixed(1)}% of ${rolled.toFixed(1)} m  ${cm(Math.max(0, jump))} cm`);
  phys.dispose();
}
check("rollable models are as thick as what rolls (at most 2 cm of air under them)", thick.length === 0, thick.join(", "));
check("nothing on them sinks into the ground through a full turn (2 cm, controller included)", sinks.length === 0, sinks.join(", "));
check("they are round and centred on the roll axis (1 cm off centre, 3 cm of wobble)", wobbly.length === 0, wobbly.join(", "));
check("the drawn spin covers the ground without skating (2%)", slips.length === 0, slips.join(", "));
check("no jump between standing, falling, lying and getting up", jumps.length === 0, jumps.join(", "));
check("each one tips over, rolls, stops and stands up again", unfinished.length === 0, unfinished.join(", "));

console.log("\nLooks round, doesn't roll (a balance decision, not a fault):");
for (const t of PROP_TYPES) {
  if (t.movement.pose!.rollable) continue;
  const p = profile(pointsOf(t));
  if (p.max - p.min < 0.12 * p.max) console.log(`      ${t.id}: reach ${cm(p.min)} to ${cm(p.max)} cm`);
}
process.exit(failures ? 1 : 0);
