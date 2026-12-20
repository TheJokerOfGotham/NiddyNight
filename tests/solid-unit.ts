/**
 * Collision shapes that follow what is seen:
 *   npm run test:solid
 *
 *  - props falling over, lying, rolling and getting up: the collider is the prop as it is drawn, on the
 *    ground and out of walls, for every type; the body push uses the same shape;
 *  - nobody stays on a tree canopy or on the corn, in any form, and nobody gets caught on one;
 *  - the tractor and the pickup are driven as the boxes they are parked as;
 *  - the dog and the horses stop people, moving copies and vehicles, and don't walk into people.
 */
import {
  Button, CORN_GRID, DOG, FARM_MAP, FIXED_DT, HORSES, HUMAN_FORM, HUNTER_FORM, HorseMode, PLAYER_SHAPE, POSE, PROP_TYPES, TRACTOR, TRACTOR_FORM, TRUCK, TRUCK_FORM,
  cornCellCenter, createMoveState, dogBody, formFitsAt, formSpec, hipHeight, horseBody, horsePoint, initPhysics, knockOver, posedCollider, pushBodyAt, rotateByQuat, shapeVertices,
  type FormSpec, type MoveState, type PropInstance, type PushBody,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { DogSystem } from "../server/src/systems/DogSystem.js";
import { HorseSystem } from "../server/src/systems/HorseSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const PROPS: PropInstance[] = PROP_TYPES.map((t, i) => ({ id: i, type: t.id, pos: [0, 0, 0], yaw: 0 }));
const FORMS = PROPS.map((p) => formSpec(PROPS, p.id));
const body = (): PushBody => ({ x: 0, z: 0, bottom: 0, top: 0, radius: 0 });
const press = (buttons: number, yaw = 0) => ({ buttons, yaw, pitch: 0 });
const bodies = new PlayerBodies();
bodies.spawn("a", 0);
const A = bodies.get("a")!, phys = bodies.phys;
const put = (f: FormSpec, x: number, base: number, z: number, heading = 0): MoveState => {
  const s = createMoveState(Math.fround(x), Math.fround(base - f.centerToBase), Math.fround(z));
  s.heading = Math.fround(heading);
  bodies.setForm("a", f, s, 0);
  return A.state;
};
const step = (buttons: number, yaw = 0) => bodies.step("a", press(buttons, yaw), FIXED_DT);
/** An open patch of the horses' field. */
const OPEN = { x: 6, z: -34 };

section("falling over, lying and getting up");
{
  /** Lowest point of the prop as it is drawn (yaw, then lean), and of its collider. */
  const lowest = (s: MoveState, f: FormSpec): [number, number] => {
    const l = posedCollider(f.params.pose, s)!, p = f.params.pose!, y0 = s.y + l.offset.y;
    let drawn = Infinity, solid = Infinity;
    for (const sh of f.type!.shapes) for (const [x, y, z] of shapeVertices(sh)) drawn = Math.min(drawn, y0 + rotateByQuat(l.rotation, x, y - f.type!.collision.height / 2, z)[1]);
    const { hx, hz } = p.lieBox ?? { hx: p.radius, hz: p.radius };
    for (const x of [-hx, hx]) for (const z of [-hz, hz]) solid = Math.min(solid, y0 + rotateByQuat(l.rotation, x, 0, z)[1]);
    return [drawn, p.lieBox ? solid : y0 - p.radius];
  };
  let sunk = 0, floating = 0, off = 0, badEnd = "";
  for (const f of FORMS) {
    for (const way of [0, 0.9]) {
      const s = put(f, OPEN.x, 0.02, OPEN.z, 0.4);
      for (let t = 0; t < 10; t++) step(0);
      const floor = s.y + f.centerToBase;
      knockOver(s, Math.sin(way), Math.cos(way));
      for (let t = 0; t < 240; t++) {
        step(0);
        const l = posedCollider(f.params.pose, s);
        const c = A.collider.translation();
        if (l) off = Math.max(off, Math.hypot(c.x - s.x - l.offset.x, c.y - s.y - l.offset.y, c.z - s.z - l.offset.z));
        if (s.pose !== POSE.lying || f.params.pose!.rollable) continue;
        const [drawn, solid] = lowest(s, f);
        sunk = Math.min(sunk, drawn - floor);
        floating = Math.max(floating, solid - floor - PLAYER_SHAPE.skin);
      }
      if (s.pose !== POSE.upright || Math.abs(s.y + f.centerToBase - floor) > 0.02) badEnd += ` ${f.type!.id}`;
    }
  }
  check("the collider is where the state says, tick for tick", off < 1e-5, `${off.toExponential(1)} m off`);
  check("lying on its side it rests on the ground, and is never drawn in it", sunk > -0.01 && floating < 0.01, `${(sunk * 100).toFixed(1)} cm in, ${(floating * 100).toFixed(1)} cm above`);
  check(`all ${FORMS.length} types get up again where the floor is`, badEnd === "", badEnd);
}
{
  // Round ones that aren't quite round (a tap, handles): they roll on their body, not on the circle round all of it.
  const rows: string[] = [];
  let ok = true;
  for (const f of FORMS.filter((x) => x.params.pose!.rollable)) {
    const p = f.params.pose!;
    const s = put(f, OPEN.x, 0.02, OPEN.z);
    for (let t = 0; t < 10; t++) step(0);
    const floor = s.y + f.centerToBase;
    for (let t = 0; t < 40; t++) step(Button.Forward);
    let lay = 0, push = body();
    for (let t = 0; t < 120; t++) {
      step(Button.Forward | (t < 60 ? Button.Roll : 0));
      if (s.pose !== POSE.lying) continue;
      lay++;
      pushBodyAt(f, s.x, s.y, s.z, push, s);
      const bottom = push.bottom - floor, top = push.top - floor;
      // (Resting bodies float by the controller's skin, 2 cm.)
      if (Math.abs(bottom - PLAYER_SHAPE.skin) > 0.02 || Math.abs(top - bottom - 2 * p.radius) > 1e-4) ok = false;
    }
    const across = push.radius + Math.hypot(push.ax!, push.az!);
    if (lay < 30 || Math.abs(across - Math.max(p.radius, p.length / 2)) > 1e-3) ok = false;
    rows.push(`${f.type!.id} r ${p.radius}`);
  }
  check("rolling, what others bump into is the prop on its side: as long as it is tall, as high as it is thick", ok, rows.join(", "));
}
{
  // Bumped while rolling: it stays on the floor (it used to be pushed as if it stood there upright).
  const f = FORMS.find((x) => x.type!.id === "barrel")!;
  const s = put(f, OPEN.x, 0.02, OPEN.z);
  for (let t = 0; t < 30; t++) step(Button.Forward);
  while (s.pose !== POSE.lying) step(Button.Forward | Button.Roll);
  for (let t = 0; t < 5; t++) step(Button.Forward | Button.Roll);
  const y = s.y;
  bodies.spawn("b", 1);
  let moved = 0, dy = 0;
  for (let t = 0; t < 20; t++) {
    bodies.setForm("b", HUMAN_FORM, createMoveState(s.x - 0.5, 0.92, s.z + 0.1), 0);
    const x = s.x;
    bodies.separate(["a", "b"]);
    moved += s.x - x;
    dy = Math.max(dy, Math.abs(s.y - y));
  }
  bodies.despawn("b");
  check("someone bumping into a rolling barrel moves it along the floor, not into it", moved > 0.1 && dy < 0.01, `${moved.toFixed(2)} m along, ${dy.toFixed(4)} m up or down`);
}
{
  // Against a wall (the barn's south side, z 4.15): the top never goes through it.
  let through = 0, stuck = "";
  for (const id of ["barrel", "drum", "ladder", "crate", "milk_can", "scarecrow", "round_bale"]) {
    const f = FORMS.find((x) => x.type!.id === id)!;
    const sh = f.shape, reach = sh.radius;
    const s = put(f, 16, 0.02, 4.15 + reach + 0.03);
    for (let t = 0; t < 10; t++) step(0);
    knockOver(s, 0, -1);
    const start = s.pose;
    for (let t = 0; t < 400; t++) {
      step(0);
      const b = pushBodyAt(f, s.x, s.y, s.z, body(), s);
      const pr = f.params.pose!;
      if (s.pose !== POSE.upright) through = Math.max(through, 4.15 - (b.z - Math.abs(b.az!) - (pr.lieBox ? Math.min(b.radius, pr.length / 2) : b.radius)));
    }
    if (start !== POSE.falling || s.pose !== POSE.upright) stuck += ` ${id}`;
  }
  check("falling against a wall, it stays on its side of it and gets up", through < 0.12 && stuck === "", `${(through * 100).toFixed(0)} cm at most${stuck}`);
}

section("nobody stays on a tree or on the corn");
{
  const tops = FARM_MAP.shapes.filter((s) => s.slippery);
  const trees = tops.filter((s) => s.kind === "cylinder"), corn = tops.filter((s) => s.kind === "hip");
  check("the orchard's canopies and the corn are slippery", trees.length > 40 && corn.length > 50, `${trees.length} and ${corn.length} shapes`);
  const top = (x: number, z: number) => corn.reduce((h, s) => Math.max(h, hipHeight(s, x, z)), 0);
  let bad = 0;
  for (const c of FARM_MAP.decor.corn) {
    const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
    if (top(x, z) < FARM_MAP.decor.cornHeight + 0.49 || top(c.minX + 1e-6, z) < FARM_MAP.decor.cornHeight) bad++;
  }
  let open = 0;
  CORN_GRID.forEach((line, row) => [...line].forEach((ch, col) => { const c = cornCellCenter(col, row); if (ch !== "#" && top(c.x, c.z) > 0) open++; }));
  check("the corn's blocks cover every cell of it, rising to a peak or ridge, and no path", bad === 0 && open === 0, `${bad} cells short, ${open} paths covered`);

  // Every tree and every cell of corn, all forms in turn: dropped on top, idle or pushing up or sideways.
  const forms = [HUMAN_FORM, HUNTER_FORM, ...FORMS];
  const drops = [
    ...trees.flatMap((s) => s.kind !== "cylinder" ? [] : Array.from({ length: 5 }, (_, i) => {
      const a = random() * Math.PI * 2, r = i === 0 ? 0 : random() * s.radius * 0.9;
      return { on: "tree", cx: s.pos[0], cz: s.pos[2], x: s.pos[0] + Math.sin(a) * r, z: s.pos[2] + Math.cos(a) * r, y: s.pos[1] + s.height / 2 + 0.6, from: s.pos[1] - s.height / 2 };
    })),
    // The middle, the middle of an edge, a corner, and two anywhere.
    ...FARM_MAP.decor.corn.flatMap((c) => [[0.5, 0.5], [1, 0.5], [1, 1], [random(), random()], [random(), random()]].map(([u, v]) => {
      const x = c.minX + 2 * u!, z = c.minZ + 2 * v!;
      return { on: "corn", cx: (c.minX + c.maxX) / 2, cz: (c.minZ + c.maxZ) / 2, x, z, y: top(x, z) || FARM_MAP.decor.cornHeight, from: FARM_MAP.decor.cornHeight };
    })),
  ];
  let longest = 0, where = "", tries = 0;
  const caught: string[] = [];
  drops.forEach((d, i) => {
    const f = forms[i % forms.length]!, mode = (i >> 2) % 4;
    if (!formFitsAt(phys, f, d.x, d.y + 0.3 - f.centerToBase, d.z)) return;
    tries++;
    const s = put(f, d.x, d.y + 0.3, d.z, random() * 6), yaw = random() * Math.PI * 2;
    let t = 0, up = true;
    for (; t < 60 * 8 && up; t++) {
      // 0 nothing held, 1 walking back up, 2 jumping all the time, 3 one way.
      const to = Math.atan2(-(d.cx - s.x), -(d.cz - s.z));
      step(mode === 0 ? 0 : mode === 1 ? Button.Forward : mode === 2 ? Button.Forward | Button.Jump : Button.Forward, mode === 3 ? yaw : to);
      up = s.y + f.centerToBase > d.from - 0.05 && !(s.grounded && !onSlippery(s, f));
    }
    const name = `${f.type?.id ?? f.key}, mode ${mode}, ${d.on} ${d.cx.toFixed(1)},${d.cz.toFixed(1)}`;
    if (up) caught.push(`${name} at ${s.x.toFixed(2)},${(s.y + f.centerToBase).toFixed(2)},${s.z.toFixed(2)}`);
    else if (t > longest) { longest = t; where = name; }
  });
  check("whoever comes down on either slides off, whatever they do", caught.length === 0, caught.length ? `${caught.length} of ${tries}: ${caught.slice(0, 12).join("; ")}` : `${tries} tries, at most ${(longest / 60).toFixed(1)} s (${where})`);
}
/** Only a slippery shape under it. */
function onSlippery(s: MoveState, f: FormSpec): boolean {
  const hit = phys.world.castRay(new phys.rapier.Ray({ x: s.x, y: s.y, z: s.z }, { x: 0, y: -1, z: 0 }), -f.centerToBase + 0.15, true, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  return !!hit && phys.slippery.has(hit.collider.handle);
}
{
  // From a path the corn is a wall: you stay on the ground, can still jump there, and never get onto it.
  let high = 0, jumped = 0, over = 0;
  const from = cornCellCenter(1, 15); // the long path along the old north edge, corn on its north side
  for (const f of [HUMAN_FORM, HUNTER_FORM, ...FORMS]) {
    const s = put(f, from.x + 8, 0.02, from.z), yaw = 0;
    for (let t = 0; t < 60; t++) { step(Button.Forward, yaw); high = Math.max(high, s.y + f.centerToBase); }
    let top = 0;
    for (let t = 0; t < 120; t++) { step(Button.Forward | Button.Jump, yaw); top = Math.max(top, s.y + f.centerToBase); }
    if (top > 0.4) jumped++;
    if (s.z < from.z - 1) over++;
  }
  check("walking into the corn you stay on the ground, and can still jump there, but not over it", high < 0.15 && jumped === FORMS.length + 2 && over === 0, `${high.toFixed(2)} m up, ${jumped} of ${FORMS.length + 2} jumped, ${over} got over`);
}

section("vehicles");
for (const [name, form, half, home] of [["tractor", TRACTOR_FORM, TRACTOR.half, TRACTOR.home], ["truck", TRUCK_FORM, TRUCK.boxes[0]!.half, TRUCK.home]] as const) {
  const sh = form.shape;
  check(`${name}: driven, it is the box it is parked as`, sh.kind === "box" && sh.hx === half.x && sh.hz === half.z && Math.abs(form.centerToBase + sh.halfHeight) < 0.03);
  const s = put(form, home.x, 0.02, home.z, home.heading);
  let turned = 0, overlap = 0, slow = 0, last = s.heading;
  const t0 = performance.now();
  for (let t = 0; t < 60 * 60; t++) {
    const left = Math.floor(t / 97) % 3, back = Math.floor(t / 211) % 4 === 3;
    step((back ? Button.Back : Button.Forward) | (left === 0 ? Button.Left : left === 1 ? Button.Right : 0));
    const q = A.collider.rotation();
    if (Math.abs(Math.atan2(Math.sin(2 * Math.atan2(q.y, q.w) - s.heading), Math.cos(2 * Math.atan2(q.y, q.w) - s.heading))) > 1e-4) overlap += 1000;
    turned += Math.abs(Math.atan2(Math.sin(s.heading - last), Math.cos(s.heading - last)));
    last = s.heading;
    // Clear of everything it can't roll over.
    let hit = false;
    const probe = new phys.rapier.Cuboid(half.x - 0.06, sh.halfHeight - 0.3, half.z - 0.06);
    phys.world.intersectionsWithShape({ x: s.x, y: s.y + 0.25, z: s.z }, q, probe, () => { hit = true; return false; }, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
    if (hit) overlap++;
  }
  slow = (performance.now() - t0) / 3600;
  check(`${name}: a minute's drive about the farm: the box turns with it and is never in anything`, overlap === 0 && turned > 5, `${overlap} ticks in something, turned ${turned.toFixed(1)} rad, ${slow.toFixed(2)} ms a tick, ends at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
}

section("the dog and the horses");
const clearOf = (b: PushBody, s: MoveState, r: number) => {
  // Distance from a point to the animal's line, less both widths.
  const ax = b.ax!, az = b.az!, l2 = ax * ax + az * az, t = Math.max(-1, Math.min(1, ((s.x - b.x) * ax + (s.z - b.z) * az) / l2));
  return Math.hypot(s.x - b.x - ax * t, s.z - b.z - az * t) - b.radius - r;
};
{
  const at = { x: OPEN.x, y: 0, z: OPEN.z, heading: 0.6 };
  for (const [name, make] of [["dog", dogBody], ["horse", horseBody]] as const) {
    const animal = make(at, body());
    const crate = FORMS.find((x) => x.type!.id === "crate")!, bucket = FORMS.find((x) => x.type!.id === "bucket")!;
    let deepest = 0, past = 0;
    for (const f of [HUMAN_FORM, HUNTER_FORM, crate, bucket]) for (const run of [0, Button.Sprint]) for (let a = 0; a < 6; a++) {
      const yaw = a * 1.05, s = put(f, at.x + Math.sin(yaw) * 3, 0.02, at.z + Math.cos(yaw) * 3);
      const r = pushBodyAt(f, 0, 0, 0, body(), s).radius;
      let t = 0;
      for (; t < 150; t++) {
        step(Button.Forward | run, yaw);
        bodies.blockByAnimals(["a"], [animal]);
        deepest = Math.min(deepest, clearOf(animal, s, r));
      }
      if (deepest < -0.02) past++;
    }
    check(`nobody gets into the ${name}, walking, sprinting or as a prop`, deepest > -0.02, `${(-deepest * 100).toFixed(1)} cm at the deepest, ${past} of 48`);
    // A vehicle at speed.
    const s = put(TRACTOR_FORM, at.x, 0.02, at.z + 12);
    let in_ = 0, fast = 0;
    for (let t = 0; t < 240; t++) {
      step(Button.Forward);
      bodies.blockByAnimals(["a"], [animal]);
      fast = Math.max(fast, Math.hypot(s.vx, s.vz));
      const v = pushBodyAt(TRACTOR_FORM, s.x, s.y, s.z, body(), s);
      if (Math.hypot(v.x - animal.x, v.z - animal.z) < 0.6) in_++;
    }
    check(`the tractor doesn't drive through the ${name}`, in_ === 0 && fast > 5, `up to ${fast.toFixed(1)} m/s, ends ${(s.z - at.z).toFixed(1)} m before it`);
  }
  // A rider thrown off flies out over its back, not sideways.
  const h = new HorseSystem(0, random);
  const seat = horsePoint(h, HORSES.seat);
  const s = put(HUMAN_FORM, seat.x, HORSES.saddle + 0.3, seat.z, h.heading);
  s.stun = 48; s.vy = 4; s.vx = Math.sin(h.heading) * 5.5; s.vz = Math.cos(h.heading) * 5.5;
  let side = 0;
  for (let t = 0; t < 48; t++) { step(0); bodies.blockByAnimals(["a"], [horseBody(h, body())]); side = Math.max(side, Math.abs((s.x - h.x) * Math.cos(h.heading) - (s.z - h.z) * Math.sin(h.heading))); }
  check("a thrown rider isn't knocked off course by the horse", side < 0.05, `${side.toFixed(2)} m to the side`);
}
{
  // They don't walk into people, so they never shove anyone who stands still.
  const dog = new DogSystem(random), horse = new HorseSystem(0, random);
  dog.reset(0); horse.reset(0);
  let dogNear = Infinity, horseNear = Infinity, dogWalked = 0, horseWalked = 0;
  const man = { x: DOG.yard.x + 4, z: DOG.yard.z + 5 }, rider = { x: HORSES.home[0].x + 4, z: HORSES.home[0].z + 4, speed: 0 };
  for (let t = 1; t < 60 * 60 * 5; t++) {
    const dx = dog.x, dz = dog.z, hx = horse.x, hz = horse.z;
    dog.update(t, new Map(), [man], () => []);
    if (horse.mode !== HorseMode.Buck) horse.update(t, [rider], () => []);
    dogWalked += Math.hypot(dog.x - dx, dog.z - dz); horseWalked += Math.hypot(horse.x - hx, horse.z - hz);
    dogNear = Math.min(dogNear, Math.hypot(dog.x - man.x, dog.z - man.z)); horseNear = Math.min(horseNear, Math.hypot(horse.x - rider.x, horse.z - rider.z));
  }
  check("left to themselves for five minutes, neither walks into someone standing there", dogNear > DOG.body.reach + DOG.body.radius + 0.34 && horseNear > HORSES.body.reach + HORSES.body.radius + 0.34 && dogWalked > 50 && horseWalked > 50,
    `dog ${dogNear.toFixed(2)} m, horse ${horseNear.toFixed(2)} m at the closest`);
}

console.log(failures === 0 ? "\nAll solid checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
