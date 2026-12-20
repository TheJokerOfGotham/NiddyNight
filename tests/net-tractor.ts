/**
 * The tractor over the real protocol:  npm run test:net-tractor
 *
 * Needs a running server with TEST_HOOKS=1 (SERVER_URL, default ws://localhost:2567).
 * A survivor gets on with E, drives out of the barn (their own prediction must match
 * the server: the body is the tractor on both sides), teammates see it driven, gets off
 * and can't get back on; a teammate takes it from where it was left; one hunter hit
 * knocks them off for 45 damage; the round's end puts it back home.
 */
import { Client, type Room } from "@colyseus/sdk";
import { BALANCE, Button, ClientMessage, HUMAN_FORM, ROOM_NAME, TRACTOR, TRACTOR_FORM, findFreeSpot, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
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

const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true })) as R;
const bots = [new NetBot("Hunter", host)];
for (const name of ["Ann", "Ben"]) bots.push(new NetBot(name, (await new Client(URL).joinById(host.roomId, { name })) as R));
await Promise.all(bots.map((b) => b.init()));
const [H, A, B] = bots as [NetBot, NetBot, NetBot];
const st = () => A.room.state;
const pose = () => ({ x: st().tractorX ?? 0, y: st().tractorY ?? 0, z: st().tractorZ ?? 0, heading: st().tractorHeading ?? 0 });

async function tp(b: NetBot, at: Vec3): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
/** Feet of a free spot within reach of the parked tractor. */
function beside(b: NetBot): Vec3 {
  const t = pose();
  for (let a = 0; a < Math.PI * 2; a += 0.15) {
    const c = findFreeSpot(b.phys, HUMAN_FORM, { x: t.x + Math.cos(a) * 2.4, y: t.y - HUMAN_FORM.centerToBase + 0.2, z: t.z + Math.sin(a) * 2.4 }, 0);
    if (c && Math.hypot(c.x - t.x, c.z - t.z) <= BALANCE.tractor.mountRange - 0.15) return [c.x, c.y + HUMAN_FORM.centerToBase, c.z];
  }
  throw new Error("no free spot beside the tractor");
}
async function pressE(b: NetBot): Promise<void> {
  await b.tick(Button.Interact, b.server.yaw ?? 0);
  await b.tick(0, b.server.yaw ?? 0);
}

H.pickRole("hunter");
A.pickRole("survivor");
B.pickRole("survivor");
await sleep(200);

// --- Warm-up (lobby): drive as often as you like.
A.room.send(ClientMessage.Lineup, false); // onto the farm
await sleep(200);
await tp(A, beside(A));
await pressE(A);
check("warm-up: E next to the tractor gets Ann on", await waitFor(() => A.server.driving === true && st().tractorDriver === A.id, 2000));
for (let i = 0; i < 40; i++) await A.tick(Button.Forward, pose().heading);
await pressE(A);
check("warm-up: E gets her off", await waitFor(() => A.server.driving === false && !st().tractorDriver, 2000));
await tp(A, beside(A));
await pressE(A);
check("warm-up: she can get straight back on (no limit), and it isn't her round's ride", await waitFor(() => A.server.driving === true, 2000) && A.server.tractorUsed === false);
await pressE(A);
await waitFor(() => A.server.driving === false, 2000);

bots.forEach((b) => b.setReady(true));
check("the round starts", await waitFor(() => bots.every((b) => b.room.state.phase === "preparation"), 8000));
check("the round starts with the tractor parked back in the barn", await waitFor(() => Math.hypot(pose().x - TRACTOR.home.x, pose().z - TRACTOR.home.z) < 1e-3 && !st().tractorDriver, 2000));

// --- Get on and drive.
await tp(A, beside(A));
await pressE(A);
check("E next to it: Ann is driving", await waitFor(() => A.server.driving === true && st().tractorDriver === A.id, 2000));
// The bot reconciles when the server acknowledges new input, so keep sending idle frames.
for (let i = 0; i < 60 && A.form.key !== "tractor"; i++) await A.tick(0, pose().heading);
check("Ann's own client runs the tractor form", A.form.key === "tractor");
check("teammates see her driving", await waitFor(() => B.seen(A.id)?.driving === true, 2000));
check("her fuel is full and her ride is used", A.server.tractorUsed === true && (A.server.tractorFuel ?? 0) > BALANCE.tractor.fuelTicks - 120);
A.corrections = 0;
A.maxCorrection = 0;
const start = pose();
const yaw = start.heading; // camera yaw 0 faces -Z, like heading 0
let top = 0;
for (let i = 0; i < 150; i++) {
  // Straight out of the barn, then a left and a right swerve, a brake and a short reverse.
  const steer = i >= 70 && i < 95 ? Button.Left : i >= 95 && i < 115 ? Button.Right : 0;
  await A.tick(i < 130 ? Button.Forward | steer : Button.Back | Button.Left, yaw);
  top = Math.max(top, Math.hypot(A.state.vx, A.state.vz));
}
await A.settle(10);
const moved = Math.hypot(A.server.x - start.x, A.server.z - start.z);
check("the public tractor pose stays where she got on while she drives", Math.hypot(pose().x - start.x, pose().z - start.z) < 0.05);
check("it drives (her body is the tractor)", moved > 4, `${moved.toFixed(1)} m, top ${top.toFixed(1)} m/s`);
check("her prediction matches the server while driving", A.maxCorrection < 0.05, `${A.corrections} corrections, max ${(A.maxCorrection * 1000).toFixed(1)} mm`);

// Analog controls, as from a controller: half throttle and part steering, then the brake.
A.corrections = 0;
A.maxCorrection = 0;
const rev0 = A.server.steer;
A.drive = { throttle: 50, steer: 35 };
let analogTop = 0, analogSteer = 0;
for (let i = 0; i < 60; i++) { await A.tick(0, yaw); analogTop = Math.max(analogTop, Math.hypot(A.server.vx, A.server.vz)); analogSteer = Math.max(analogSteer, A.server.steer); }
A.drive = { throttle: -100, steer: 0 };
for (let i = 0; i < 15; i++) await A.tick(0, yaw);
A.drive = undefined;
await A.settle(10);
check("analog throttle and steering drive it on the server", analogTop > 1 && analogTop < BALANCE.tractor.maxSpeed * 0.55 && analogSteer > 0.05, `top ${analogTop.toFixed(1)} m/s, steer ${rev0.toFixed(2)} -> ${analogSteer.toFixed(2)}`);
check("her prediction matches with analog controls too", A.maxCorrection < 0.05, `${A.corrections} corrections, max ${(A.maxCorrection * 1000).toFixed(1)} mm`);

// --- Get off: can't get back on.
await pressE(A);
for (let i = 0; i < 60 && A.form.key !== "human"; i++) await A.tick(0, yaw); // idle frames: the bot reconciles only then
check("E again: she gets off, in normal form", await waitFor(() => A.server.driving === false && !st().tractorDriver && A.form.key === "human", 2000));
check("the feed says she got off", A.events.some((e) => e.kind === "tractor_off" && e.who === A.id && e.reason === "left"));
const left = pose();
check("the tractor stays where she left it", Math.hypot(left.x - TRACTOR.home.x, left.z - TRACTOR.home.z) > 3);
await tp(A, beside(A));
await pressE(A);
await sleep(300);
check("once per round: she can't get back on", A.server.driving === false && !st().tractorDriver);

// --- A teammate takes it; the hunter hits it.
await tp(B, beside(B));
await pressE(B);
check("Ben (no ride yet) takes it from where it was left", await waitFor(() => B.server.driving === true && st().tractorDriver === B.id, 2000));
check("the round goes live", await waitFor(() => bots.every((b) => b.room.state.phase === "active"), 15000));
const hp0 = B.server.health;
let hit = false;
for (let i = 0; i < 6 && !hit; i++) {
  const t = { x: B.server.x, y: B.server.y + TRACTOR_FORM.centerToBase, z: B.server.z };
  const c = findFreeSpot(H.phys, HUMAN_FORM, { x: t.x + Math.cos(i) * 2.5, y: t.y - HUMAN_FORM.centerToBase + 0.3, z: t.z + Math.sin(i) * 2.5 }, 0);
  if (!c) continue;
  await tp(H, [c.x, c.y + HUMAN_FORM.centerToBase, c.z]);
  const aim = H.aimAtPlayer(B.id);
  await H.swing(aim.yaw, aim.pitch);
  hit = await waitFor(() => B.server.driving === false, 600);
  if (!hit) await sleep((BALANCE.melee.cooldownTicks / 60) * 1000);
}
check(`one hunter hit knocks the driver off for ${BALANCE.tractor.knockOffDamage} damage`, hit && hp0 - B.server.health === BALANCE.tractor.knockOffDamage, `health ${hp0} -> ${B.server.health}`);
check("everyone hears he was knocked off", await waitFor(() => A.events.some((e) => e.kind === "tractor_off" && e.who === B.id && e.reason === "hit"), 1000));

for (const b of bots) await b.room.leave();
console.log(failures === 0 ? "\nAll tractor network checks passed." : `\n${failures} tractor network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
