/**
 * The cows over the real protocol:  npm run test:net-cow
 *
 * Needs a running server with TEST_HOOKS=1 (SERVER_URL, default ws://localhost:2567).
 * Survivors milk a cow: held on the stool, interrupted and started again, the milk's extra health,
 * once each; hay; the tap; and what the hunter is and isn't sent about any of it.
 */
import { Client, type Room } from "@colyseus/sdk";
import { BALANCE, Button, COWS, ClientMessage, CowMode, FARM_MAP, ROOM_NAME, cowStool, cowTrough, initPhysics, type NetCow, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const URL = process.env.SERVER_URL ?? "ws://localhost:2567";
await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
type R = Room<any, NetRoomState>;
const M = BALANCE.milk;

const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, calmDog: true, layoutSeed: 7 })) as R;
const bots = [new NetBot("Hunter", host)];
for (const name of ["Ann", "Ben"]) bots.push(new NetBot(name, (await new Client(URL).joinById(host.roomId, { name })) as R));
await Promise.all(bots.map((b) => b.init()));
const [H, A, C] = bots as [NetBot, NetBot, NetBot];
const cow = (b: NetBot, i: number): NetCow | undefined => b.room.state.cows?.get(`cow${i}`);
const known = (b: NetBot) => COWS.filter((_, i) => cow(b, i)).length;
async function until(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end && !pred()) await Promise.all(bots.map((b) => b.tick(0, 0)));
  return pred();
}
async function tp(b: NetBot, at: Vec3): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
  await until(() => b.server.spawnSeq !== seq, 3000);
  await until(() => false, 250);
}
const press = async (b: NetBot, buttons: number = Button.Interact) => { await b.tick(buttons, 0); await b.tick(0, 0); };
/** Standing a step from the stool. */
const beside = (i: number): Vec3 => { const s = cowStool(COWS[i]!); return [s.x + 0.1, 0, s.z + (COWS[i]!.heading === 0 ? 0.5 : -0.5)]; };
const far: Vec3 = [60, 0, 3.5];

check("everyone hears about all five in the lobby", await until(() => known(A) === 5, 3000));
H.pickRole("hunter"); A.pickRole("survivor"); C.pickRole("survivor");
await sleep(200);
for (const b of bots) b.room.send(ClientMessage.Ready, true);
check("the round goes live", await until(() => H.room.state.phase === "active", 25000));
// Starts are random: Ann may have been standing where the hunter goes, who would then still be sent her for a while.
await tp(A, FARM_MAP.roleSpawns.survivor[0]!); await tp(H, far); await tp(C, far);
check("in a round, far from the barn, nobody is told about the cows", await until(() => known(H) === 0 && known(C) === 0, 2000));
await tp(A, beside(1));
check("in the milking room she is", await until(() => !!cow(A, 1), 1500));

// Milking, and getting up early.
const s1 = cowStool(COWS[1]!), seated = () => Math.hypot(A.server.x - s1.x, A.server.z - s1.z) < 0.02;
A.corrections = 0;
await press(A);
check("E beside a cow: she sits down at it", await until(() => A.server.milking === 2 && seated(), 1500));
check("her teammate sees it, however far", await until(() => C.seen(A.id)?.milking === 2, 800));
check("the hunter, out of earshot, isn't sent her", H.seen(A.id)?.hasBody === false);
// Two rooms away, well inside 15 m but walled off.
await tp(H, [s1.x + 12, 2.6, -78]);
check("within earshot the hunter is", await until(() => H.seen(A.id)?.milking === 2, 1500));
check("but not how far along she is, nor her health", H.seen(A.id)?.hasTeam === false);
await tp(H, far);
check("and out of earshot no longer", await until(() => H.seen(A.id)?.hasBody === false, 4000));
check("she is held there, the milk coming along", A.server.milking === 2 && A.server.milkProgress > 0.05 && A.server.milkProgress < 1, `${Math.round(A.server.milkProgress * 100)}%`);
await tp(C, beside(1));
await press(C);
await until(() => false, 300);
check("one milker to a cow", C.server.milking === 0);
await press(A, Button.Forward);
check("a movement key gets her up, without the milk", await until(() => A.server.milking === 0, 1000) && A.server.milkHealth === 0 && !A.server.milked);
await until(() => false, 300);
check("her own client agrees where she is", Math.hypot(A.state.x - A.server.x, A.state.z - A.server.z) < 0.02, `${A.corrections} corrections`);

// The whole thing.
await tp(A, beside(1));
await press(A);
await until(() => A.server.milking === 2, 1500);
const t0 = Date.now();
check("after the milking she drinks", await until(() => A.server.drinking, (M.milkTicks / 60) * 1000 + 2000));
check("and then has the extra health", await until(() => A.server.milked && A.server.milking === 0, 4000) && A.server.milkHealth === M.health && A.server.health === 100, `${((Date.now() - t0) / 1000).toFixed(1)} s, +${A.server.milkHealth}`);
await tp(A, beside(0));
await press(A);
await until(() => false, 400);
check("a second time: no", A.server.milking === 0 && A.server.milkHealth === M.health);

// Hit while milking: up, and a hit costs milk first.
await tp(A, far);
await tp(C, beside(0));
await press(C);
await until(() => C.server.milking === 1, 1500);
const s0 = cowStool(COWS[0]!);
await tp(H, [s0.x + 0.3, 0, s0.z + 1.6]);
// Facing north: at him, on the stool.
for (let i = 0; i < 4 && C.server.health === 100; i++) { await H.tick(Button.Attack, 0); await until(() => false, 700); }
check("a hit gets him up, and he hasn't had his milk", C.server.health < 100 && C.server.milking === 0 && !C.server.milked, `${C.server.health} health`);
check("the cow beside the hunter is restless", await until(() => cow(H, 0)?.mode === CowMode.Restless, 1500));
const milkLeft = async () => { const was = A.server.health + A.server.milkHealth; for (let i = 0; i < 4 && A.server.health + A.server.milkHealth === was; i++) { await H.tick(Button.Attack, 0); await until(() => false, 700); } };
await tp(C, far);
await tp(A, [s0.x + 0.3, 0, s0.z]);
await milkLeft();
check("a hit takes the milk first, then health", A.server.milkHealth === 0 && A.server.health === 100 - (BALANCE.melee.damage - M.health), `${A.server.health} health`);
const told = H.hits.at(-1);
check("the hunter is told what it would have cost without milk", told?.target === A.id && told.damage === BALANCE.melee.damage && told.health === 100 - BALANCE.melee.damage, JSON.stringify(told));

// Hay: only those near hear it; the cow eats and is quiet with the hunter next to it.
await tp(H, far);
const t3 = cowTrough(COWS[3]!);
await tp(A, [t3.x + 0.75, 0, t3.z - 0.6]);
const hay = (b: NetBot) => b.events.filter((e) => e.kind === "hay").length;
await press(A);
check("E at a trough: the cow has hay", await until(() => hay(A) === 1 && cow(A, 3)?.mode === CowMode.Eat, 1500));
check("nobody far away is told", hay(H) === 0 && hay(C) === 0);
await tp(H, [COWS[3]!.x, 0, COWS[3]!.z - 3.5]);
const moos = cow(A, 3)!.moos;
await until(() => false, 2000);
check("the hunter close by doesn't disturb it", cow(H, 3)?.mode === CowMode.Eat && cow(A, 3)!.moos === moos);
check("the hunter can't feed or milk one", await (async () => { await tp(H, beside(4)); await press(H); await until(() => false, 300); return H.server.milking === 0; })());

// The tap.
const ti = FARM_MAP.interactives.devices.findIndex((d) => d.kind === "tap"), tap = FARM_MAP.interactives.devices[ti]!;
await tp(C, tap.stand);
const before = C.room.state.devices.at(ti)!.firedTick;
await press(C);
check("E at the wash station runs the tap at once", await until(() => C.room.state.devices.at(ti)!.firedTick !== before, 700));

await Promise.all(bots.map((b) => b.room.leave()));
console.log(failures === 0 ? "\nAll net-cow checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
