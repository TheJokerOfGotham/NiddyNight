/**
 * Prop transformation against a real server (SDK clients, real protocol):
 *   npm run dev:server
 *   npm run test:net-props          (SERVER_URL=ws://localhost:2567 by default)
 *
 * Six clients join one room. They walk up to props, aim at them and click
 * (a transform request on an input frame, exactly like the browser), then
 * check what every client's synchronised state says. A second server with
 * simulated latency is started by this script for the latency check.
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn } from "node:child_process";
import {
  Button, FARM_MAP, MAX_PLAYERS, NO_PROP, PLAYER_SHAPE, RECONNECT_GRACE_SECONDS, ROOM_NAME,
  HUMAN_FORM, POSE, PROP_RULES, formFitsAt, initPhysics, propType, type NetRoomState,
} from "@niddynight/shared";
import { NetBot, seenIn, sleep } from "./support/netBot.js";

const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const LATENCY_PORT = Number(process.env.LATENCY_PORT ?? 2571);
const LATENCY_MS = 100;
await initPhysics();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
async function waitFor(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(25);
  }
  return pred();
}
const propNear = (type: string, x: number, z: number) =>
  FARM_MAP.props.filter((p) => p.type === type).sort((a, b) => Math.hypot(a.pos[0] - x, a.pos[2] - z) - Math.hypot(b.pos[0] - x, b.pos[2] - z))[0]!.id;
type R = Room<any, NetRoomState>;

/**
 * Who is copying which original, as one client sees it. Since Milestone 7 no
 * owner is ever synced: ownership is only knowable from the bodies a client
 * receives (everyone's, in the warm-up lobby these tests run in).
 */
function ownerOf(r: R, prop: number): string {
  let owner = "";
  r.state.bodies?.forEach((b, id) => { if (b.prop === prop) owner = id; });
  return owner;
}
function ownershipView(r: R): string {
  const forms: string[] = [];
  r.state.players.forEach((_, id) => forms.push(`${id}=${seenIn(r, id)?.prop}`));
  return forms.sort().join(",");
}
/** Ownership invariants from one client's state: no original copied by two players. */
function invariantError(r: R): string | null {
  const seen = new Map<number, string>();
  let err: string | null = null;
  r.state.bodies?.forEach((b, id) => {
    if (b.prop === NO_PROP) return;
    if (seen.has(b.prop)) err ??= `prop ${b.prop} copied by ${seen.get(b.prop)} and ${id}`;
    seen.set(b.prop, id);
  });
  let leak = false;
  r.state.props.forEach((p) => { if ("owner" in (p as unknown as object) && (p as unknown as { owner?: string }).owner !== undefined) leak = true; });
  if (leak) err ??= "a prop carries an owner field";
  return err;
}

// ---------------------------------------------------------------- join
const rooms: R[] = [(await new Client(SERVER_URL).create(ROOM_NAME, { name: "P1" })) as R];
for (let i = 2; i <= MAX_PLAYERS; i++) rooms.push((await new Client(SERVER_URL).joinById(rooms[0]!.roomId, { name: `P${i}` })) as R);
const bots = rooms.map((r, i) => new NetBot(`P${i + 1}`, r));
await Promise.all(bots.map((b) => b.init()));
const [A, B, C, D, E, F] = bots as [NetBot, NetBot, NetBot, NetBot, NetBot, NetBot];
check(`${MAX_PLAYERS} clients joined room ${rooms[0]!.roomId}`, rooms[0]!.state.players.size === MAX_PLAYERS);
check("room state carries every prop", rooms.every((r) => r.state.props.length === FARM_MAP.props.length), `${rooms[0]!.state.props.length} props`);

// ---------------------------------------------------------------- transform + simultaneous
section("Transformation and simultaneous requests");
const drum = propNear("drum", -6.5, 3.0);
await Promise.all([A.walk([[-4.6, 1.2]]), B.walk([[-4.6, 4.8]])]);
await Promise.all([A.settle(), B.settle()]);
const aimA = A.aimAt(drum), aimB = B.aimAt(drum);
check("crosshair logic sees the drum as clickable for both players", A.clickTarget(aimA.yaw, aimA.pitch) === drum && B.clickTarget(aimB.yaw, aimB.pitch) === drum);
const [ra, rb] = await Promise.all([A.transform(drum, { aim: aimA }), B.transform(drum, { aim: aimB })]);
const winner = ra.ok ? A : B, loser = ra.ok ? B : A;
const lost = ra.ok ? rb : ra;
check("simultaneous requests for one prop: exactly one succeeds", ra.ok !== rb.ok, `${A.name} ${JSON.stringify(ra)}, ${B.name} ${JSON.stringify(rb)}`);
check("the other is told it is taken", !lost.ok && lost.code === "taken");
await sleep(300);
const views = rooms.map(ownershipView);
check("all clients receive the transformed state", rooms.every((r) => seenIn(r, winner.id)?.prop === drum && ownerOf(r, drum) === winner.id));
check("prop ownership is consistent across all clients", views.every((v) => v === views[0]), views[0]!);
const orig = FARM_MAP.props[drum]!;
{
  // The server picks the spot beside the original; every client receives that same spot.
  const r0 = propType(orig.type).collision.radius;
  const apart = Math.hypot(winner.server.x - orig.pos[0], winner.server.z - orig.pos[2]);
  const maxApart = 2 * r0 + PROP_RULES.copyGap + Math.max(...PROP_RULES.copyRingExtras);
  check("the copy appears beside the original (not on it) with its orientation; the original did not move",
    apart >= 2 * r0 + PROP_RULES.copyGap - 1e-4 && apart <= maxApart + 1e-4 && Math.abs(winner.server.heading - orig.yaw) < 1e-6 &&
    rooms.every((r) => { const p = r.state.props.at(drum)!; return p.x === Math.fround(orig.pos[0]) && p.z === Math.fround(orig.pos[2]); }),
    `copy at (${winner.server.x.toFixed(2)}, ${winner.server.z.toFixed(2)}), original at (${orig.pos[0]}, ${orig.pos[2]}), ${apart.toFixed(2)} m apart`);
  check("every client sees the copy at the server's spot", rooms.every((r) => { const s = seenIn(r, winner.id); return !!s && s.x === winner.server.x && s.z === winner.server.z; }),
    rooms.map((r) => { const s = seenIn(r, winner.id); return s ? `(${s.x.toFixed(3)}, ${s.z.toFixed(3)})` : "none"; }).join(" "));
}

// Rapid repeated clicks from both.
const restBefore = { ...rooms[0]!.state.props.at(drum)! };
for (let i = 0; i < 10; i++) {
  await winner.tick(0, aimA.yaw, aimA.pitch, drum);
  await loser.tick(0, (ra.ok ? aimB : aimA).yaw, (ra.ok ? aimB : aimA).pitch, drum);
}
await Promise.all([winner.settle(), loser.settle()]);
const after = rooms[0]!.state.props.at(drum)!;
check("rapid repeated requests do not duplicate transformations", ownerOf(rooms[0]!, drum) === winner.id && winner.server.prop === drum && loser.server.prop === NO_PROP && invariantError(rooms[0]!) === null, invariantError(rooms[0]!) ?? `loser notices: ${loser.notices.filter((n) => n.code === "taken").length} "taken"`);
check("the original stays put while copied", after.x === restBefore.x && after.z === restBefore.z);

// ---------------------------------------------------------------- invalid / range / obstruction
section("Invalid, occupied and obstructed targets");
const cNotices = C.notices.length;
const rInvalid = await C.transform(4000, { force: true, aim: { yaw: 0, pitch: 0 } });
check("non-existent prop id rejected", !rInvalid.ok && rInvalid.code === "invalid", JSON.stringify(rInvalid));
for (const bad of [[0, 0, 0, "x"], [0, 0, 0, -3], [0, 0, 0, 99999], [0, 0, 0, 1.5]]) await C.tick(0, 0, 0, undefined, bad);
await C.settle();
check("malformed target values are dropped without effect", C.server.prop === NO_PROP && C.server.connected && C.notices.length === cNotices + 1);
const rFar = await C.transform(drum, { force: true });
check("occupied prop rejected for a third player", !rFar.ok && rFar.code === "taken", JSON.stringify(rFar));
// (Range limits are unit-tested in props-unit; here the client and server must agree about walls.)
const tire = propNear("tire", -9.5, -9.0);
const bucket = propNear("bucket", -8.65, 4.65); // kitchen corner, behind the farmhouse's east wall
await D.walk([[-4.0, 6.5], [-6.0, 4.6]]);
await D.settle();
const rWall = await D.transform(bucket, { force: true });
check("target behind a wall rejected (server-side line of sight)", !rWall.ok && rWall.code === "not_visible", JSON.stringify(rWall));
check("client crosshair logic agrees it is not clickable", D.clickTarget(D.aimAt(bucket).yaw, D.aimAt(bucket).pitch) !== bucket);

// ---------------------------------------------------------------- transformed movement
section("Transformed movement");
{
  const w = winner;
  await w.settle(); // adopt any idle settling the server did while this bot was silent
  const x0 = w.server.x, t0 = Date.now();
  const corrBefore = w.corrections;
  for (let i = 0; i < 36; i++) await w.tick(Button.Forward | Button.Sprint, -Math.PI / 2); // east, 1.2 s, sprint ignored
  await w.settle();
  const dx = w.server.x - x0;
  const secs = 1.2;
  check("transformed player moves, slower than a human and sprint has no effect", dx > 2 && dx / secs < 4.5, `${(dx / secs).toFixed(2)} m/s average incl. acceleration (medium prop top speed ${propType("drum").movement.walkSpeed} m/s; ${Date.now() - t0} ms)`);
  await sleep(250);
  let maxView = 0;
  for (const r of rooms) {
    const p = seenIn(r, w.id)!;
    maxView = Math.max(maxView, Math.hypot(p.x - w.server.x, p.z - w.server.z));
  }
  check("transformed movement is synchronised to every client", maxView < 0.01 && rooms.every((r) => seenIn(r, w.id)!.prop === drum), `max difference ${(maxView * 1000).toFixed(1)} mm`);
  check("prediction matched the server while transformed", w.corrections === corrBefore && Math.hypot(w.state.x - w.server.x, w.state.z - w.server.z) < 0.01, `${w.corrections - corrBefore} corrections while moving as a prop`);

  // Into the farmhouse's east wall (solid at z = 9): stops at the drum's own radius.
  // (Via (-6.6, 7.6): the bench at (-4.6, 8.4) is a flat box and can't be slid round head-on like a cylinder.)
  const err = await w.walk([[-6.6, 7.6], [-5.0, 9.0]]);
  for (let i = 0; i < 60; i++) await w.tick(Button.Forward, Math.PI / 2);
  await w.settle();
  const r = propType("drum").collision.radius;
  check("a transformed player cannot move through walls", err === null && w.server.x > -7.875 + r - 0.05 && w.server.x < -7.875 + r + 0.1, `stopped at x=${w.server.x.toFixed(2)} (wall face -7.875, drum radius ${r})${err ? `; walk: ${err}` : ""}`);
}

// ---------------------------------------------------------------- return to normal
section("Return to normal form");
{
  const w = winner;
  const base = { x: w.server.x, z: w.server.z };
  const r = await w.revert(-Math.PI / 2);
  await w.settle();
  await sleep(250);
  const prop = rooms[0]!.state.props.at(drum)!;
  check("player returns to normal form; the copy is gone for everyone", r.ok && rooms.every((rm) => seenIn(rm, w.id)!.prop === NO_PROP && ownerOf(rm, drum) === ""), JSON.stringify(r));
  check("the original drum is still at its own spot", prop.x === Math.fround(FARM_MAP.props[drum]!.pos[0]) && prop.z === Math.fround(FARM_MAP.props[drum]!.pos[2]));
  const s = w.server;
  const fits = formFitsAt(w.phys, HUMAN_FORM, s.x, s.y, s.z);
  check("the player stands where the copy was (nearest spot that fits, clear of the wall)", fits && Math.hypot(s.x - base.x, s.z - base.z) < 1.0 && s.x > -7.875 + PLAYER_SHAPE.radius - 0.01,
    `at (${s.x.toFixed(2)}, ${s.z.toFixed(2)}), copy was at (${base.x.toFixed(2)}, ${base.z.toFixed(2)})`);
  const again = await loser.transform(drum);
  check("the original can now be copied by someone else", again.ok && ownerOf(rooms[0]!, drum) === loser.id, JSON.stringify(again));
}

// ---------------------------------------------------------------- disconnects
section("Disconnect and reconnection");
{
  // Consented leave while transformed.
  await F.walk([[-7.5, -7.4]]);
  await F.settle();
  const tf = await F.transform(tire);
  for (let i = 0; i < 15; i++) await F.tick(Button.Forward, Math.PI); // roll the tyre 0.5 m south
  await F.settle();

  const fid = F.id;
  await F.room.leave(true);
  const released = await waitFor(() => ownerOf(rooms[0]!, tire) === "" && !rooms[0]!.state.players.get(fid), 2000);
  const tp = rooms[0]!.state.props.at(tire)!;
  check("leaving while transformed releases the prop immediately", tf.ok && released, JSON.stringify(tf));
  check("leaving ends the copy; the original tyre never moved", tp.x === Math.fround(FARM_MAP.props[tire]!.pos[0]) && tp.z === Math.fround(FARM_MAP.props[tire]!.pos[2]));

  // Connection drop + automatic reconnection while transformed.
  const sack = propNear("sack", -4.4, -16.2);
  await E.walk([[-4.4, -13.8]]);
  await E.settle();
  const te = await E.transform(sack);
  await E.settle();
  const eid = E.id;
  const playersBefore = rooms[0]!.state.players.size;
  void E.room.leave(false); // non-consented: the server holds the slot, the SDK reconnects (the promise only settles on a final leave)
  const dropped = await waitFor(() => rooms[0]!.state.players.get(eid)?.connected === false, 4000);
  const heldWhileAway = ownerOf(rooms[0]!, sack) === eid;
  const back = await waitFor(() => rooms[0]!.state.players.get(eid)?.connected === true && E.room.connection.isOpen, 8000);
  await sleep(300);
  check("transformed player drops and reconnects with the same session", te.ok && dropped && back && E.id === eid, `dropped ${dropped}, reconnected ${back}`);
  check("the copy is kept (frozen) during the reconnection window", heldWhileAway);
  check("reconnection keeps the same prop: no duplicate player, prop or stale owner", rooms[0]!.state.players.size === playersBefore && seenIn(rooms[0]!, eid)!.prop === sack && ownerOf(rooms[0]!, sack) === eid && invariantError(rooms[0]!) === null, invariantError(rooms[0]!) ?? "");
  const em = { x: E.server.x };
  for (let i = 0; i < 20; i++) await E.tick(Button.Forward, -Math.PI / 2);
  await E.settle();
  check("reconnected prop player can still move", E.server.x - em.x > 0.5, `moved ${(E.server.x - em.x).toFixed(2)} m`);

  // Drop without coming back: released when the reconnection window expires.
  E.room.reconnection.enabled = false;
  void E.room.leave(false);
  const t0 = Date.now();
  const stillHeld = await waitFor(() => rooms[0]!.state.players.get(eid)?.connected === false, 4000) && ownerOf(rooms[0]!, sack) === eid;
  const freed = await waitFor(() => ownerOf(rooms[0]!, sack) === "" && !rooms[0]!.state.players.get(eid), (RECONNECT_GRACE_SECONDS + 4) * 1000);
  const sp = rooms[0]!.state.props.at(sack)!;
  check("abrupt disconnect: prop held during the grace period, then released", stillHeld && freed, `released after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  check("the abandoned copy is gone; the original sack never moved", sp.x === Math.fround(FARM_MAP.props[sack]!.pos[0]) && sp.z === Math.fround(FARM_MAP.props[sack]!.pos[2]));
}

const live = rooms.filter((r) => r.connection.isOpen);
await sleep(300);
const finalViews = live.map(ownershipView);
check("final ownership identical on every client and invariants hold", finalViews.every((v) => v === finalViews[0]) && live.every((r) => invariantError(r) === null));
for (const r of live) await r.leave(true);

// ---------------------------------------------------------------- latency
section(`Transformed movement under ${LATENCY_MS} ms simulated latency`);
{
  const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
    env: { ...process.env, PORT: String(LATENCY_PORT), HOST: "127.0.0.1", SIMULATED_LATENCY_MS: String(LATENCY_MS) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("latency server did not start")), 15000);
    server.stdout.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
  });
  try {
    const room = (await new Client(`ws://127.0.0.1:${LATENCY_PORT}`).create(ROOM_NAME, { name: "Laggy" })) as R;
    const bot = new NetBot("Laggy", room);
    await bot.init();
    const crate = propNear("crate", 8.3, -12.4);
    await bot.walk([[3, -5.5], [10, -6.0], [9.6, -10.6]]);
    await bot.settle();
    const tr = await bot.transform(crate);
    // Weave around the barn for ~4 s with turns (heading is rate-limited).
    const yaws = [Math.PI * 0.9, Math.PI * 0.4, -Math.PI * 0.2, Math.PI];
    for (const y of yaws) {
      for (let i = 0; i < 30; i++) await bot.tick(Button.Forward, y);
      await bot.tick(Button.Forward | Button.Jump, y); // hop: the copy tips on take-off and landing
    }
    await bot.settle(120); // land and come to rest before comparing
    const s = bot.server;
    const err = Math.hypot(s.x - bot.state.x, s.y - bot.state.y, s.z - bot.state.z);
    check("transformed movement stays consistent under latency (prediction == server)", tr.ok && bot.corrections === 0 && err < 0.01 && Math.abs(s.heading - bot.state.heading) < 1e-4, `${JSON.stringify(tr)}, corrections ${bot.corrections}, final error ${(err * 1000).toFixed(2)} mm`);
    check("tipping (pitch/roll) stays identical under latency: no rotation corrections", bot.maxTiltError === 0 && s.tiltX === bot.state.tiltX && s.tiltZ === bot.state.tiltZ, `largest tilt disagreement ${(bot.maxTiltError * 57.3).toFixed(4)}°`);
    // Double jump, watched by a second client.
    const seat = (await new Client(`ws://127.0.0.1:${LATENCY_PORT}`).joinById(room.roomId, { name: "Watcher" })) as R;
    const watcher = new NetBot("Watcher", seat);
    await watcher.init();
    const floor = bot.server.y, dc = bot.corrections;
    let seenTop = 0, again = 0, prevVy = 0;
    const look = () => { const v = watcher.seen(bot.id)!; seenTop = Math.max(seenTop, v.y - floor); if (bot.state.vy > 3 && bot.state.vy > prevVy + 1) again++; prevVy = bot.state.vy; };
    const beat = async (b: number, n: number) => { for (let i = 0; i < n; i++) { await bot.tick(b, Math.PI); look(); } };
    await beat(Button.Jump, 1); await beat(0, 12); await beat(Button.Jump, 1); await beat(0, 5);
    const usedAloft = bot.state.airJumped;
    await beat(Button.Jump, 1); await beat(0, 45);
    await bot.settle(30);
    const v = propType("crate").movement, single = v.jumpSpeed ** 2 / 40, extra = v.airJumpSpeed ** 2 / 40;
    check("double jump: one extra jump, predicted without corrections under latency", again === 2 && usedAloft && !bot.server.airJumped && bot.corrections === dc && Math.abs(bot.server.y - bot.state.y) < 0.001, `${again} jumps, ${bot.corrections - dc} corrections`);
    check("...and other clients see it", seenTop > single + extra * 0.6 && seenTop < single + extra + 0.1, `${seenTop.toFixed(2)} m up (a single jump: ${single.toFixed(2)} m)`);
    await seat.leave(true);
    const rv = await bot.revert();
    check("return to normal works under latency", rv.ok, JSON.stringify(rv));

    // Rolling under latency: a tyre tips over (C), rolls, steers, bumps into things and gets up again,
    // all predicted with the same shared step: no corrections, identical pose and spin.
    const tyre = propNear("tire", 4.6, -11.6);
    const route = await bot.walk([[10, -6.0], [3.5, -6.0], [4.6, -9.1]]);
    if (route) console.log(`      (walk: ${route})`);
    await bot.settle();
    const tt = await bot.transform(tyre);
    const c0 = bot.corrections;
    let lay = 0, maxSp = 0;
    const watch = () => { if (bot.state.pose === POSE.lying) { lay++; maxSp = Math.max(maxSp, Math.hypot(bot.state.vx, bot.state.vz)); } };
    for (let i = 0; i < 12; i++) { await bot.tick(Button.Forward, Math.PI / 2); watch(); }
    await bot.tick(Button.Forward | Button.Roll, Math.PI / 2); watch();
    for (let i = 0; i < 30; i++) { await bot.tick(Button.Forward, Math.PI / 2); watch(); }
    for (let i = 0; i < 20; i++) { await bot.tick(Button.Forward | Button.Left, Math.PI / 2); watch(); }
    for (let i = 0; i < 150 && bot.state.pose !== POSE.upright; i++) { await bot.tick(0, Math.PI / 2); watch(); }
    await bot.settle(300); // a fast roll gets up late: let the wobble die out
    const rs = bot.server;
    const rerr = Math.hypot(rs.x - bot.state.x, rs.y - bot.state.y, rs.z - bot.state.z);
    check("rolling stays consistent under latency: tips over, rolls, gets up, no corrections", tt.ok && lay > 10 && bot.corrections === c0 && rerr < 0.01 && rs.pose === bot.state.pose && rs.pose === POSE.upright,
      `${JSON.stringify(tt)}, lying ${lay} ticks at up to ${maxSp.toFixed(2)} m/s, corrections ${bot.corrections - c0}, final error ${(rerr * 1000).toFixed(2)} mm`);
    check("...orientation identical too (tilt and spin)", bot.maxTiltError === 0 && rs.heading === bot.state.heading && rs.tiltX === bot.state.tiltX && rs.tiltZ === bot.state.tiltZ, `tiltErr ${bot.maxTiltError} heading ${rs.heading} vs ${bot.state.heading} tilt ${rs.tiltX},${rs.tiltZ} vs ${bot.state.tiltX},${bot.state.tiltZ}`);
    await bot.revert();
    await room.leave(true);
  } finally {
    server.kill("SIGTERM");
  }
}

console.log(failures === 0 ? "\nAll prop network checks passed." : `\n${failures} prop network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
