/**
 * The broken pickup over the real protocol:  npm run test:net-truck
 *
 * Needs a running server with TEST_HOOKS=1 (SERVER_URL, default ws://localhost:2567).
 * In the lobby a player gets on, drives (their own prediction must match the server), the
 * engine dies after its 30 s and can be cranked again after a rest; the round starts with a
 * fresh truck at home, the hunter knocks its driver off, and then it is dead for everyone.
 */
import { Client, type Room } from "@colyseus/sdk";
import { BALANCE, Button, ClientMessage, HUMAN_FORM, ROOM_NAME, TRUCK, TRUCK_FORM, findFreeSpot, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const URL = process.env.SERVER_URL ?? "ws://localhost:2567";
await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
async function waitFor(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(25);
  }
  return pred();
}
type R = Room<any, NetRoomState>;
const T = BALANCE.truck;

const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true })) as R;
const bots = [new NetBot("Hunter", host)];
for (const name of ["Ann", "Ben"]) bots.push(new NetBot(name, (await new Client(URL).joinById(host.roomId, { name })) as R));
await Promise.all(bots.map((b) => b.init()));
const [H, A, B] = bots as [NetBot, NetBot, NetBot];
const st = () => A.room.state;
const pose = () => ({ x: st().truckX ?? 0, y: st().truckY ?? 0, z: st().truckZ ?? 0, heading: st().truckHeading ?? 0 });

async function tp(b: NetBot, at: Vec3): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
/** Feet of a free spot within reach of the parked truck. */
function beside(b: NetBot): Vec3 {
  const t = pose();
  for (let a = 0; a < Math.PI * 2; a += 0.15) {
    const c = findFreeSpot(b.phys, HUMAN_FORM, { x: t.x + Math.cos(a) * 2.4, y: t.y + 0.05, z: t.z + Math.sin(a) * 2.4 }, 0);
    if (c && Math.hypot(c.x - t.x, c.z - t.z) <= T.mountRange - 0.15) return [c.x, c.y + HUMAN_FORM.centerToBase, c.z];
  }
  throw new Error("no free spot beside the truck");
}
async function pressE(b: NetBot): Promise<void> {
  await b.tick(Button.Interact, b.server.yaw ?? 0);
  await b.tick(0, b.server.yaw ?? 0);
}
const said = (b: NetBot, kind: string, reason?: string) => b.events.some((e) => e.kind === kind && (!reason || e.reason === reason));

H.pickRole("hunter");
A.pickRole("survivor");
B.pickRole("survivor");
await sleep(200);

// --- Lobby: the whole life of the engine.
check("it waits in the lobby, by the backyard", Math.hypot(pose().x - TRUCK.home.x, pose().z - TRUCK.home.z) < 1e-3 && st().truckDead === false);
A.room.send(ClientMessage.Lineup, false); // onto the farm
await sleep(200);
await tp(A, beside(A));
await pressE(A);
const t0 = Date.now();
check("lobby: E next to it gets Ann driving it", await waitFor(() => A.server.driving === true && A.server.truck === true && st().truckDriver === A.id, 2000));
check("everyone hears it start", await waitFor(() => bots.every((b) => said(b, "truck_on")), 1000));
for (let i = 0; i < 60 && A.form.key !== "truck"; i++) await A.tick(0, pose().heading);
check("her own client runs the truck form", A.form === TRUCK_FORM);
check("the others see her driving the truck, not the tractor", await waitFor(() => B.seen(A.id)?.truck === true && !st().tractorDriver, 2000));
A.corrections = 0;
A.maxCorrection = 0;
const start = pose();
for (let i = 0; i < 150; i++) {
  const steer = i >= 60 && i < 85 ? Button.Right : i >= 85 && i < 105 ? Button.Left : 0;
  await A.tick(i < 125 ? Button.Forward | steer : Button.Back | Button.Left, start.heading);
}
await A.settle(10);
const moved = Math.hypot(A.server.x - start.x, A.server.z - start.z);
check("it drives", moved > 6, `${moved.toFixed(1)} m`);
check("her prediction matches the server while driving", A.maxCorrection < 0.05, `${A.corrections} corrections, max ${(A.maxCorrection * 1000).toFixed(1)} mm`);
while (A.server.driving && Date.now() - t0 < 40000) await A.tick(0, start.heading);
const lived = (Date.now() - t0) / 1000;
check(`the engine dies after ${T.fuelTicks / 60} s`, Math.abs(lived - T.fuelTicks / 60) < 2 && st().truckDead === true, `${lived.toFixed(1)} s`);
check("everyone hears it die, with where it stands", await waitFor(() => bots.every((b) => b.events.some((e) => e.kind === "truck_off" && e.reason === "fuel" && !!e.at)), 1000));
await tp(A, beside(A));
await pressE(A);
await sleep(300);
check("dead: E does nothing", !st().truckDriver);
check(`lobby: it can be cranked again after ${T.warmupRestTicks / 60} s`, await waitFor(() => st().truckDead === false, T.warmupRestTicks / 60 * 1000 + 2000));
await pressE(A);
check("...and driven again", await waitFor(() => st().truckDriver === A.id, 2000));

// --- The round: a fresh truck, once.
bots.forEach((b) => b.setReady(true));
check("the round starts", await waitFor(() => bots.every((b) => b.room.state.phase === "preparation"), 8000));
check("...with the truck back home and running", await waitFor(() => Math.hypot(pose().x - TRUCK.home.x, pose().z - TRUCK.home.z) < 1e-3 && !st().truckDriver && st().truckDead === false, 2000));
check("the round goes live", await waitFor(() => bots.every((b) => b.room.state.phase === "active"), 15000));
await tp(B, beside(B));
await pressE(B);
check("Ben takes it", await waitFor(() => B.server.truck === true && st().truckDriver === B.id, 2000));
const hp0 = B.server.health;
let hit = false;
for (let i = 0; i < 6 && !hit; i++) {
  const c = findFreeSpot(H.phys, HUMAN_FORM, { x: B.server.x + Math.cos(i) * 2.5, y: B.server.y + TRUCK_FORM.centerToBase + 0.05, z: B.server.z + Math.sin(i) * 2.5 }, 0);
  if (!c) continue;
  await tp(H, [c.x, c.y + HUMAN_FORM.centerToBase, c.z]);
  const aim = H.aimAtPlayer(B.id);
  await H.swing(aim.yaw, aim.pitch);
  hit = await waitFor(() => B.server.driving === false, 600);
  if (!hit) await sleep((BALANCE.melee.cooldownTicks / 60) * 1000);
}
check(`a hunter's hit knocks him off for ${BALANCE.tractor.knockOffDamage} damage and the engine dies`, hit && hp0 - B.server.health === BALANCE.tractor.knockOffDamage && B.server.truck === false && await waitFor(() => st().truckDead === true, 1000), `health ${hp0} -> ${B.server.health}`);
await tp(A, beside(A));
await pressE(A);
await sleep(300);
check("once per round: Ann, who never drove it this round, can't either", !st().truckDriver && A.server.driving === false);

for (const b of bots) await b.room.leave();
console.log(failures === 0 ? "\nAll truck network checks passed." : `\n${failures} truck network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
