/**
 * Prop interactions against a real server (SDK clients, real protocol):
 *   TEST_HOOKS=1 npm run dev:server
 *   npm run test:net-prop-variety      (SERVER_URL=ws://localhost:2567 by default)
 *
 * Cupboard doors (E) on an original and on a disguised survivor's copy, as
 * every client sees them: the original's door flag in the prop state, the
 * copy's in its body (teammates) and in the anonymous entity (the hunter,
 * with nothing else to tell it apart); a creak event for everyone. Birdhouse
 * birds on E, then the cooldown. Uses the teleport test hook.
 */
import { Client, type Room } from "@colyseus/sdk";
import {
  BALANCE, Button, ClientMessage, FARM_MAP, FAST_TEST_TIMING, PROP_FLAG, ROOM_NAME, initPhysics, propType, type NetRoomState,
} from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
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
type R = Room<any, NetRoomState>;
type Vec3 = readonly [number, number, number];
const T = FAST_TEST_TIMING;

async function tp(b: NetBot, at: Vec3): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
/** One E press (rising edge), then release. */
async function pressE(b: NetBot, yaw = 0): Promise<void> {
  await b.tick(Button.Interact, yaw);
  await b.tick(0, yaw);
  await b.settle(4);
}
const idOf = (type: string, x: number, z: number) => FARM_MAP.props.filter((p) => p.type === type).sort((a, b) => Math.hypot(a.pos[0] - x, a.pos[2] - z) - Math.hypot(b.pos[0] - x, b.pos[2] - z))[0]!.id;
const eventsOf = (b: NetBot, kind: string) => b.events.filter((e) => e.kind === kind);

const host = (await new Client(SERVER_URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true })) as R;
const bots = [new NetBot("Hunter", host)];
for (const name of ["S1", "S2", "S3"]) bots.push(new NetBot(name, (await new Client(SERVER_URL).joinById(host.roomId, { name })) as R));
await Promise.all(bots.map((b) => b.init()));
const [H, S1, S2] = bots as [NetBot, NetBot, NetBot, NetBot];

try {
  section("Cupboard doors on an original");
  const cup = idOf("cupboard", -10.4, 4.6);
  const pose = host.state.props.at(cup)!;
  const r = propType("cupboard").collision.radius;
  const yaw = FARM_MAP.props[cup]!.yaw;
  // In front of it (its front faces local -Z).
  const front: Vec3 = [pose.x - Math.sin(yaw) * (r + 0.6), pose.y, pose.z - Math.cos(yaw) * (r + 0.6)];
  await tp(S1, front);
  const ev0 = eventsOf(H, "cupboard").length;
  await pressE(S1);
  const opened = await waitFor(() => bots.every((b) => ((b.room.state.props.at(cup)?.flags ?? 0) & PROP_FLAG.doorsOpen) !== 0), 2000);
  const heard = await waitFor(() => bots.every((b) => eventsOf(b, "cupboard").length > 0) && eventsOf(H, "cupboard").length > ev0, 2000);
  const e = eventsOf(H, "cupboard").at(-1);
  check("E by a cupboard opens its doors for every client (prop flag synced)", opened, bots.map((b) => b.room.state.props.at(cup)?.flags).join("/"));
  check("...and everyone gets the creak event at the cupboard (open)", heard && e?.open === true && !!e.at && Math.hypot(e.at[0] - pose.x, e.at[2] - pose.z) < 0.1, JSON.stringify(e));
  await pressE(S1);
  check("pressing again inside the cooldown does nothing", (host.state.props.at(cup)!.flags & PROP_FLAG.doorsOpen) !== 0);
  await sleep((BALANCE.propActions.doorCooldownTicks / 60) * 1000 + 100);
  await pressE(S1);
  const shut = await waitFor(() => bots.every((b) => (b.room.state.props.at(cup)?.flags ?? 0) === 0), 2000);
  check("after the cooldown, E shuts them again for everyone", shut && eventsOf(H, "cupboard").at(-1)?.open === false);

  section("Birdhouse");
  const bh = idOf("birdhouse", -24.5, 19.5);
  const bp = host.state.props.at(bh)!;
  await tp(S2, [bp.x + 1.0, bp.y, bp.z]);
  const b0 = eventsOf(H, "birds").length;
  await pressE(S2, Math.PI / 2);
  const birds = await waitFor(() => bots.every((b) => eventsOf(b, "birds").length > 0) && eventsOf(H, "birds").length > b0, 2000);
  const be = eventsOf(H, "birds").at(-1);
  check("E by a birdhouse: birds burst out, every client (hunter too) is told where", birds && !!be?.at && Math.hypot(be.at[0] - bp.x, be.at[2] - bp.z) < 0.1, JSON.stringify(be));
  await sleep(300);
  const b1 = eventsOf(H, "birds").length;
  await pressE(S2, Math.PI / 2);
  await sleep(400);
  check("...not again until they come back (cooldown)", eventsOf(H, "birds").length === b1);

  section("A disguised survivor's cupboard copy (in a round)");
  bots.forEach((b) => b.setReady(true));
  check("(setup) the round starts", await waitFor(() => bots.every((b) => b.room.state.phase === "preparation"), 6000));
  await tp(S2, front);
  const t2 = await S2.transform(cup, { force: true });
  check("(setup) a survivor disguises as the kitchen cupboard", t2.ok && S2.server.prop === cup, JSON.stringify(t2));
  check("(setup) the round goes live", await waitFor(() => bots.every((b) => b.room.state.phase === "active"), (T.preparationTicks / 60) * 1000 + 4000));
  await S2.settle(20);
  const c = S2.server;
  // Stand on the far side of the copy from the original, so the copy is the nearest cupboard.
  const ox = c.x - pose.x, oz = c.z - pose.z, ol = Math.hypot(ox, oz) || 1;
  await tp(S1, [c.x + (ox / ol) * (r + 0.55), pose.y, c.z + (oz / ol) * (r + 0.55)]);
  await tp(H, [c.x + (ox / ol) * (r + 2.0), pose.y, c.z + (oz / ol) * (r + 2.0)]);
  const s1d = Math.hypot(S1.server.x - c.x, S1.server.z - c.z), s1o = Math.hypot(S1.server.x - pose.x, S1.server.z - pose.z);
  await pressE(S1, Math.atan2(-(c.x - S1.server.x), -(c.z - S1.server.z)));
  const copyOpen = await waitFor(() => ((S1.seen(S2.id)?.flags ?? 0) & PROP_FLAG.doorsOpen) !== 0, 2000);
  check("E by the copy opens the copy's doors (teammates see the flag on its body)", copyOpen && (host.state.props.at(cup)!.flags & PROP_FLAG.doorsOpen) === 0,
    `copy ${s1d.toFixed(2)} m, original ${s1o.toFixed(2)} m away; body flags ${S1.seen(S2.id)?.flags}, original ${host.state.props.at(cup)!.flags}`);
  const ent = await waitFor(() => { let f = -1; H.room.state.entities?.forEach((en) => { if (en.type === "cupboard") f = en.flags; }); return f === PROP_FLAG.doorsOpen; }, 2000);
  let keys = "";
  H.room.state.entities?.forEach((en) => { if (en.type === "cupboard") keys = Object.keys((en as unknown as { toJSON(): object }).toJSON()).sort().join(); });
  check("the hunter sees the copy's doors open on the anonymous entity (same fields as any copy or decoy)", ent && keys === "flags,heading,tiltX,tiltZ,type,x,y,z", keys);
  check("the hunter is never told who it is", !H.seen(S2.id)?.hasBody);
  const rev = await S2.revert();
  await S2.settle(10);
  check("changing form resets the copy's doors", rev.ok && (S1.seen(S2.id)?.flags ?? 0) === 0, JSON.stringify(rev));
} finally {
  for (const b of bots) await b.room.leave(true).catch(() => {});
}

console.log(failures === 0 ? "\nAll prop variety network checks passed." : `\n${failures} prop variety network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
