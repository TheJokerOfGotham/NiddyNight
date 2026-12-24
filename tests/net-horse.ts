/**
 * The horses over the real protocol:  npm run test:net-horse
 *
 * Needs a running server with TEST_HOOKS=1 (SERVER_URL, default ws://localhost:2567).
 * A survivor and then the hunter try to ride: held on the bucking horse for a few seconds, then
 * thrown off (which costs a survivor health, the hunter none), and the client's own prediction keeps up; the horse bolts; a prop can't; and the hunter is only sent
 * the horses in earshot or in sight.
 */
import { Client, type Room } from "@colyseus/sdk";
import { BALANCE, Button, ClientMessage, FARM_MAP, HORSES, HorseMode, ROOM_NAME, initPhysics, type NetHorse, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const URL = process.env.SERVER_URL ?? "ws://localhost:2567";
await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
type R = Room<any, NetRoomState>;

const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, calmDog: true, layoutSeed: 7 })) as R;
const bots = [new NetBot("Hunter", host)];
for (const name of ["Ann", "Ben"]) bots.push(new NetBot(name, (await new Client(URL).joinById(host.roomId, { name })) as R));
await Promise.all(bots.map((b) => b.init()));
const [H, A, C] = bots as [NetBot, NetBot, NetBot];
const horses = (b: NetBot): NetHorse[] => [0, 1].map((i) => b.room.state.horses?.get(`horse${i}`)).filter((h): h is NetHorse => !!h);
const threw = (b: NetBot, who: NetBot) => b.events.filter((e) => e.kind === "horse_threw" && e.who === who.id).length;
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
/** Beside horse `i`, at its flank. */
const flank = (i: number): Vec3 => { const h = horses(A)[i]!; return [h.x + Math.cos(h.heading) * 1.2, 0, h.z - Math.sin(h.heading) * 1.2]; };
async function pressE(b: NetBot): Promise<void> {
  await b.tick(Button.Interact, 0);
  await b.tick(0, 0);
}

check("both horses are in the field in the lobby", await until(() => horses(A).length === 2, 3000) && horses(A).every((h) => h.x >= HORSES.field.minX - 1 && h.x <= HORSES.field.maxX + 1 && h.z >= HORSES.field.minZ - 1 && h.z <= HORSES.field.maxZ + 1));
H.pickRole("hunter");
A.pickRole("survivor");
C.pickRole("survivor");
await sleep(200);
for (const b of bots) b.room.send(ClientMessage.Ready, true);
check("the round goes live", await until(() => H.room.state.phase === "active", 25000));
await tp(C, [60, 0, 3.5]);
await tp(H, [75, 0, 15]);
check("far away and out of sight the hunter is sent neither", await until(() => horses(H).length === 0, 4000));

await tp(A, flank(0));
A.corrections = 0; A.maxCorrection = 0;
const h0 = { x: horses(A)[0]!.x, z: horses(A)[0]!.z, neighs: horses(A)[0]!.neighs };
await pressE(A);
check("E beside it: she is on its back, it neighs and bucks", await until(() => A.server.riding === 1 && horses(A)[0]!.mode === HorseMode.Buck && horses(A)[0]!.neighs !== h0.neighs, 1500));
const on = Date.now();
check("a teammate sees her up there", await until(() => C.seen(A.id)?.riding === 1, 500));
let off = 0, loose = 0;
for (let i = 0; i < 40; i++) {
  // Struggling doesn't help: running, jumping and E change nothing.
  await Promise.all([A.tick(Button.Forward | Button.Jump | (i % 2 ? Button.Interact : 0), 1), C.tick(0, 0), H.tick(0, 0)]);
  const h = horses(A)[0]!;
  loose = Math.max(loose, Math.hypot(A.server.x - h.x, A.server.z - h.z), Math.abs(A.server.y - 0.92 - HORSES.saddle));
}
check("she stays on it whatever she presses", A.server.riding === 1 && loose < 0.3, `${loose.toFixed(2)} m at most`);
check("after 2 to 3 seconds it throws her", await until(() => { if (!off && A.server.riding === 0) off = Date.now() - on; return off > 0; }, 4000) && off > 2000 && off < 3300, `${off} ms`);
check("she is told it threw her, and so is who can see her", await until(() => threw(A, A) === 1 && threw(C, A) === 1, 500));
check("but not the far hunter", threw(H, A) === 0);
h0.x = horses(A)[0]!.x; h0.z = horses(A)[0]!.z;
await until(() => (A.server.stun ?? 0) === 0, 2500);
const d = Math.hypot(A.server.x - h0.x, A.server.z - h0.z);
check(`she lands a little way off, ${BALANCE.horse.throwDamage} health down and free to move`, d > 1 && d < 5 && A.server.health === BALANCE.survivor.maxHealth - BALANCE.horse.throwDamage && A.server.status === "active" && Math.abs(A.server.y - 0.92) < 0.15, `${d.toFixed(1)} m, ${A.server.health} health`);
check("then it bolts", await until(() => horses(A)[0]!.mode === HorseMode.Bolt, 2500));
check("and settles some way off", await until(() => horses(A)[0]!.mode !== HorseMode.Bolt, 6000) && Math.hypot(horses(A)[0]!.x - h0.x, horses(A)[0]!.z - h0.z) > 4, `${Math.hypot(horses(A)[0]!.x - h0.x, horses(A)[0]!.z - h0.z).toFixed(1)} m`);
await until(() => false, 300);
check("her own client agrees with the server afterwards", Math.hypot(A.state.x - A.server.x, A.state.z - A.server.z) < 0.02);

// As a prop: no.
const from = (p: { pos: Vec3 }) => Math.hypot(p.pos[0] - 13.4, p.pos[2] - 5.2);
const prop = FARM_MAP.props.filter((p) => p.type === "barrel").sort((a, b) => from(a) - from(b))[0]!;
await tp(A, [prop.pos[0] + 1.8, 0, prop.pos[2]]);
const copy = await A.transform(prop.id, { force: true });
check("she copies a barrel", copy.ok, copy.code);
await tp(A, flank(1));
const neighs = horses(A)[1]!.neighs;
await pressE(A);
await until(() => false, 400);
check("a prop can't try", horses(A)[1]!.neighs === neighs && threw(A, A) === 1);

// The hunter gets the same treatment.
await tp(H, flank(1));
check("close to them the hunter is sent the horses", await until(() => horses(H).length === 2, 1500));
const hunterHealth = H.server.health;
await pressE(H);
check("the hunter is thrown off too", await until(() => threw(H, H) === 1 && (H.server.stun ?? 0) > 0, 4500));
check("which costs the hunter no health", H.server.health === hunterHealth, `${H.server.health} health`);

// Teleported away mid-ride (as at a round's start): free at once.
await until(() => horses(A)[1]!.mode !== HorseMode.Bolt && horses(A)[1]!.mode !== HorseMode.Rear, 6000);
await tp(C, flank(1));
await pressE(C);
const up = await until(() => C.server.riding === 2, 1500);
await tp(C, [60, 0, 3.5]);
check("taken off it by the game, a rider is free and isn't thrown", up && C.server.riding === 0 && Math.abs(C.server.x - 60) < 0.5 && threw(C, C) === 0);

await Promise.all(bots.map((b) => b.room.leave()));
console.log(failures === 0 ? "\nAll net-horse checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
