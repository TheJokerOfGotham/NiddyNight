/**
 * The farm dog over the real protocol:  npm run test:net-dog
 *
 * Needs a running server with TEST_HOOKS=1 (SERVER_URL, default ws://localhost:2567).
 * It leaves the hunter alone, goes for one survivor, bites a little and never downs them, tells
 * nobody else, and the hunter is only sent it in earshot or in sight.
 */
import { Client, type Room } from "@colyseus/sdk";
import { BALANCE, ClientMessage, DOG, DogMode, ROOM_NAME, initPhysics, type HurtMessage, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const URL = process.env.SERVER_URL ?? "ws://localhost:2567";
await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
type R = Room<any, NetRoomState>;
const D = BALANCE.dog;

const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, layoutSeed: 7 })) as R;
const bots = [new NetBot("Hunter", host)];
for (const name of ["Ann", "Ben"]) bots.push(new NetBot(name, (await new Client(URL).joinById(host.roomId, { name })) as R));
await Promise.all(bots.map((b) => b.init()));
const [H, A, B] = bots as [NetBot, NetBot, NetBot];
const hurts = new Map<NetBot, HurtMessage[]>(bots.map((b) => [b, []]));
for (const b of bots) b.room.onMessage("hurt", (m: HurtMessage) => hurts.get(b)!.push(m));
const dog = (b: NetBot) => b.room.state.dogs?.get(DOG.key);
const said = (b: NetBot, kind: string) => b.events.filter((e) => e.kind === kind).length;
const health = (b: NetBot) => b.room.state.teams?.get(b.id)?.health ?? -1;
/** Everyone stands still (but keeps sending input) until something happens. */
async function until(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end && !pred()) await Promise.all(bots.map((b) => b.tick(0, 0)));
  return pred();
}
async function tp(b: NetBot, at: Vec3): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
  await until(() => b.server.spawnSeq !== seq, 3000);
}

check("the dog is in the lobby, at its kennel", await until(() => !!dog(A), 3000) && Math.hypot(dog(A)!.x - DOG.yard.x, dog(A)!.z - DOG.yard.z) < 20);
H.pickRole("hunter");
A.pickRole("survivor");
B.pickRole("survivor");
await sleep(200);
for (const b of bots) b.room.send(ClientMessage.Ready, true);
check("the round starts", await until(() => H.room.state.phase === "preparation", 15000));
// Out of everyone's way: Ben in the stable, Ann behind the silo, the hunter at the far side.
await tp(A, [40, 0, -60]);
await tp(B, [60, 0, 3.5]);
await until(() => H.room.state.phase === "active", 10000);

await tp(H, [-31, -2.8, -6]); // the root cellar: near enough to hear it
await until(() => !!dog(H), 1500);
check("the hunter in earshot is sent the dog", !!dog(H));
await tp(H, [60, 0, -60]);
await until(() => !dog(H), 3000);
check("far away and out of sight the hunter is not", !dog(H));
check("survivors always are", !!dog(A) && !!dog(B));

const spot = (): Vec3 => [dog(B)!.x, 0, dog(B)!.z - 2];
await tp(H, spot());
await until(() => false, 3000);
check("the hunter right beside it is left alone", hurts.get(H)!.length === 0 && dog(B)!.mode !== DogMode.Chase && dog(B)!.mode !== DogMode.Alert);

await tp(H, [60, 0, -60]);
await tp(A, spot());
check("a survivor beside it is told it is coming", await until(() => said(A, "dog_chase") === 1, 4000));
check("and bitten", await until(() => hurts.get(A)!.length > 0, 8000));
const first = hurts.get(A)![0];
check("the bite says it was the dog, and costs a little", first?.by === "dog" && first.damage === D.biteDamage && first.health === 100 - D.biteDamage, JSON.stringify(first));
check("its bite and bark counters move", await until(() => dog(A)!.bites > 0 && dog(A)!.barks > 0, 3000));
check("nobody else is told", said(B, "dog_chase") === 0 && said(H, "dog_chase") === 0 && hurts.get(B)!.length === 0);
check("the far hunter is still not sent it", !dog(H));
check("it stops before anyone goes down", await until(() => said(A, "dog_lost") === 1, 40000) && health(A) >= D.minHealth && A.room.state.teams?.get(A.id)?.status === "active", `${health(A)} health`);
const bitten = hurts.get(A)!;
check("every bite costs the same, down to the floor", bitten.length > 1 && bitten.every((m, i) => {
  const before = i ? bitten[i - 1]!.health : 100;
  return m.by === "dog" && m.damage === Math.min(D.biteDamage, before - D.minHealth) && m.health === before - m.damage;
}), `${bitten.length} bites: ${bitten.map((m) => m.health).join(" ")}`);
check("and goes home", await until(() => dog(A)!.mode === DogMode.Lie && Math.hypot(dog(A)!.x - DOG.bed.x, dog(A)!.z - DOG.bed.z) < 1, 25000));

await Promise.all(bots.map((b) => b.room.leave()));
console.log(failures === 0 ? "\nAll net-dog checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
