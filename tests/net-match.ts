/**
 * A whole match over the real protocol, six SDK clients:  npm run test:net-match
 *
 * Starts its own server with TEST_HOOKS=1 (port MATCH_PORT, default 2572) so
 * one bot picks Hunter on joining (players choose their roles). Covers the
 * ready/start flow, role assignment seen identically by every client, spawns,
 * hunter attacks judged by the server (hit, cooldown, out of range, ordinary
 * prop, survivor trying to attack), health and elimination sync, tip state
 * prediction, and disconnects (survivor, then hunter ending the match).
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn } from "node:child_process";
import {
  BALANCE, Button, ClientMessage, FARM_MAP, FAST_TEST_TIMING, MAX_PLAYERS, NO_PROP, ROOM_NAME, initPhysics, type NetRoomState, type Vec3,
} from "@niddynight/shared";
import { NetBot, seenIn, sleep } from "./support/netBot.js";

const PORT = Number(process.env.MATCH_PORT ?? 2572);
const URL = `ws://127.0.0.1:${PORT}`;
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

const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
const serverLog: string[] = [];
server.stdout.on("data", (d: Buffer) => serverLog.push(d.toString()));
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("server did not start")), 15000);
  server.stdout.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
});

try {
  // ------------------------------------------------------------ lobby
  section("Lobby and match start");
  const join = async (name: string, preferHunter = false, code?: string) =>
    (code ? await new Client(URL).joinById(code, { name, preferHunter }) : await new Client(URL).create(ROOM_NAME, { name, preferHunter, fastRound: true })) as R;
  const host = await join("Hunter", true);
  const rooms: R[] = [host];
  const bots = [new NetBot("Hunter", host)];
  await bots[0]!.init();
  bots[0]!.setReady(true);
  await sleep(600);
  check(`fewer than ${BALANCE.match.minPlayers} ready players can't start a match`, host.state.phase === "lobby", `phase ${host.state.phase}`);
  for (const n of ["S1", "S2", "S3", "S4", "S5"]) {
    const r = await join(n, false, host.roomId);
    rooms.push(r);
    bots.push(new NetBot(n, r));
  }
  await Promise.all(bots.slice(1).map((b) => b.init()));
  check(`${MAX_PLAYERS} players in the room`, host.state.players.size === MAX_PLAYERS);
  const lobbySpots = (who: NetBot[]) => new Set(who.map((b) => FARM_MAP.spawnPoints.findIndex((sp) => Math.hypot(b.server.x - sp[0], b.server.z - sp[2]) < 0.05)));
  const joined = lobbySpots(bots);
  check("everyone joining gets a lobby spawn point of their own", joined.size === MAX_PLAYERS && !joined.has(-1), [...joined].join());
  bots.slice(1, 5).forEach((b) => b.setReady(true));
  await sleep(600);
  check("not everyone ready: still no match", host.state.phase === "lobby");
  bots[5]!.setReady(true);
  const counting = await waitFor(() => host.state.phase === "countdown", 2000);
  const prep = await waitFor(() => rooms.every((r) => r.state.phase === "preparation"), (BALANCE.match.countdownTicks / 60) * 1000 + 3000);
  // The hunter is held during the survivors' head start.
  const heldAt = { x: bots[0]!.server.x, z: bots[0]!.server.z };
  for (let i = 0; i < 20; i++) await bots[0]!.tick(Button.Forward | Button.Sprint, 0);
  const held = Math.hypot(bots[0]!.server.x - heldAt.x, bots[0]!.server.z - heldAt.z) < 0.05 && host.state.phase === "preparation";
  const started = await waitFor(() => rooms.every((r) => r.state.phase === "active"), (FAST_TEST_TIMING.preparationTicks / 60) * 1000 + 3000);
  check("all ready: countdown, head start (hunter held), then the round goes live for everyone", counting && prep && held && started);
  const H = bots[0]!;
  const roleViews = rooms.map((r) => { const roles: string[] = []; r.state.players.forEach((p, id) => roles.push(`${id}:${p.role}`)); return roles.sort().join(","); });
  const hunters: string[] = [];
  host.state.players.forEach((p, id) => { if (p.role === "hunter") hunters.push(id); });
  check("exactly one hunter; all other players are survivors", hunters.length === 1 && hunters[0] === H.id && [...bots].filter((b) => b !== H).every((b) => host.state.players.get(b.id)!.role === "survivor"));
  check("every client sees the same roles", roleViews.every((v) => v === roleViews[0]));
  await Promise.all(bots.map((b) => b.settle(10)));
  const at = (b: NetBot, pool: Vec3[]) => pool.findIndex((sp) => Math.hypot(b.server.x - sp[0], b.server.z - sp[2]) < 0.05);
  const pools = FARM_MAP.roleSpawns, taken = bots.slice(1).map((b) => at(b, pools.survivor));
  check("the hunter starts at a hunter spawn, every survivor at a survivor spawn of their own", at(H, pools.hunter) >= 0 && !taken.includes(-1) && new Set(taken).size === taken.length, `hunter ${at(H, pools.hunter)}, survivors ${taken.join()}`);
  const nearest = Math.min(...bots.slice(1).map((b) => Math.hypot(b.server.x - H.server.x, b.server.z - H.server.z)));
  check(`no survivor starts within ${BALANCE.spawn.hunterDistance} m of the hunter`, nearest >= BALANCE.spawn.hunterDistance, `${nearest.toFixed(1)} m`);
  check("everyone starts with full health", bots.slice(1).every((b) => b.server.health === BALANCE.survivor.maxHealth && b.server.alive));

  // Starts are random: from here on everyone stands where the scenes below need them. The hunter in the
  // silo yard, S1 in the yard, the others spread over the farm.
  const place = async (b: NetBot, p: Vec3) => {
    const seq = b.server.spawnSeq;
    b.room.send(ClientMessage.TestTeleport, p);
    const t0 = Date.now();
    while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
    await b.settle(8);
  };
  await Promise.all([place(H, pools.hunter[0]!), ...bots.slice(1).map((b, i) => place(b, pools.survivor[i]!))]);
  const [S1, S2, S3] = bots.slice(1) as [NetBot, NetBot, NetBot];

  // ------------------------------------------------------------ disguise + tipping sync
  section("Disguise, tipping and the hunter's approach");
  const drum = FARM_MAP.props.find((p) => p.type === "drum" && p.pos[0] === -6.5)!.id;
  // S1 starts in the yard; walk up to the yard drum, copy it, walk the copy out and hop.
  await S1.walk([[-4.6, 1.2]]);
  await S1.settle();
  const t = await S1.transform(drum);
  check("a survivor transforms with the existing system during the match", t.ok, JSON.stringify(t));
  const corrBefore = S1.corrections;
  for (let i = 0; i < 20; i++) await S1.tick(Button.Forward, -Math.PI / 2); // east, out of the original
  await S1.tick(Button.Forward | Button.Jump, -Math.PI / 2);
  for (let i = 0; i < 25; i++) await S1.tick(Button.Forward, -Math.PI / 2);
  await S1.settle(40);
  check("tip (pitch/roll) prediction matches the server exactly", S1.corrections === corrBefore && S1.maxTiltError === 0, `corrections ${S1.corrections - corrBefore}, largest tilt disagreement ${(S1.maxTiltError * 57.3).toFixed(4)}°`);
  // The hunter can't transform.
  const hunterTransform = await H.transform(FARM_MAP.props.find((p) => p.type === "barrel" && p.pos[0] === 23.6)!.id, { force: true, aim: { yaw: 0, pitch: -0.3 } });
  check("the hunter cannot transform", !hunterTransform.ok && H.server.prop === NO_PROP, JSON.stringify(hunterTransform));
  // S2 (human) tries to attack: nothing happens.
  const attacksBefore = H.attacks.length;
  await S2.swing(0, 0);
  await sleep(400);
  check("survivors cannot attack", H.attacks.length === attacksBefore);
  // Hunter walks from the silo yard to the yard.
  const route: Array<[number, number]> = [[12, -19], [4, -18], [3, -12], [-1, -5], [S1.server.x + 0.2, S1.server.z - 1.7]];
  const walked = await H.walk(route, Button.Forward | Button.Sprint);
  check("the hunter can navigate the farm (silo yard to the yard)", walked === null, walked ?? "");

  // ------------------------------------------------------------ combat
  section("Combat");
  const victimId = S1.id;
  // Health is team information: survivors receive it, the hunter never does.
  const hpOn = (r: R) => seenIn(r, victimId)!.health;
  const survivorRooms = rooms.filter((r) => r !== host);
  let aim = H.aimAtPlayer(victimId);
  const worn = BALANCE.propHealth.medium - BALANCE.melee.damage; // a drum
  const before = { x: S1.server.x, z: S1.server.z };
  // The swing broadcast reaches whoever can see or hear the hunter (the victim, here); far, out-of-sight players get nothing.
  const nAttacks = S1.attacks.length;
  const farBefore = [S2, S3].map((b) => b.attacks.length);
  await H.swing(aim.yaw, aim.pitch);
  const hit = await waitFor(() => survivorRooms.every((r) => seenIn(r, victimId)!.propHealth === worn), 2000);
  await sleep(300);
  check("a valid swing wears the disguise only: every survivor sees human health untouched, the hunter is never sent either", hit && survivorRooms.every((r) => hpOn(r) === BALANCE.survivor.maxHealth) && !seenIn(host, victimId)!.hasTeam && hpOn(host) === undefined, rooms.map(hpOn).join(","));
  const farOut = [S2, S3].filter((b) => !b.seen(H.id)!.hasBody && Math.hypot(b.server.x - H.server.x, b.server.z - H.server.z) > 25);
  check("clients that can see (or hear) the hunter are told about the swing; far, out-of-sight ones are not", S1.attacks.length === nAttacks + 1 && S1.attacks.at(-1)!.impact !== null && farOut.every((b) => b.attacks.length === farBefore[[S2, S3].indexOf(b)]), `${farOut.length} far survivor(s) got nothing`);
  const told = H.hits[0];
  check("only the hunter is told what the disguise they hit has left, named by the anonymous entity (never who it is)",
    H.hits.length === 1 && bots.every((b) => b === H || b.hits.length === 0) && !!told && !!H.room.state.entities?.get(told.target) && !bots.some((b) => b.id === told.target) &&
    Object.keys(told).sort().join() === "damage,health,max,target" && told.health === worn && told.max === BALANCE.propHealth.medium && told.damage === BALANCE.melee.damage, JSON.stringify(H.hits));
  check("only the victim is told it was hurt", S1.hurts.length === 1 && S2.hurts.length === 0 && S1.hurts[0]!.health === BALANCE.survivor.maxHealth);
  check("the disguise's health is team-only like human health", S1.hurts[0]!.propHealth === worn && !S1.hurts[0]!.disguiseBroken && seenIn(host, victimId)!.propHealth === undefined,
    rooms.map((r) => seenIn(r, victimId)!.propHealth).join(","));
  await S1.settle(20);
  const knocked = Math.hypot(S1.server.x - before.x, S1.server.z - before.z);
  // Survivors draw their teammate from its body; the hunter only gets an anonymous moving prop there.
  let hunterCopy = Infinity;
  host.state.entities?.forEach((e) => { hunterCopy = Math.min(hunterCopy, Math.hypot(e.x - S1.server.x, e.z - S1.server.z)); });
  check("knockback moves the copy, consistently for every client (the hunter sees it only as an anonymous prop)", knocked > 0.5 && survivorRooms.every((r) => Math.abs(seenIn(r, victimId)!.x - S1.server.x) < 0.01) && !seenIn(host, victimId)!.hasBody && hunterCopy < 0.01, `pushed ${knocked.toFixed(2)} m`);
  // Spam: three swings in a row, only cooldown-separated ones count.
  const spamFrom = S1.attacks.length;
  for (let i = 0; i < 3; i++) await H.swing(aim.yaw, aim.pitch);
  await sleep(300);
  check("the server enforces the cooldown (spammed swings don't count)", S1.attacks.length - spamFrom <= 1, `${S1.attacks.length - spamFrom} swing(s) accepted of 3 sent within ${(3 * 2 / 60).toFixed(2)} s`);
  await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 100);
  // An ordinary prop: the same kind of swing event, no damage, nothing about players.
  const dr = FARM_MAP.props[drum]!;
  const e = H.eye();
  const dx = dr.pos[0] - e.x, dz = dr.pos[2] - e.z;
  const healthBefore = bots.slice(1).map((b) => b.server.health).join();
  const plain = S1.attacks.length;
  if (Math.hypot(dx, dz) < BALANCE.melee.range) {
    await H.swing(Math.atan2(-dx, -dz), Math.atan2(0.45 - e.y, Math.hypot(dx, dz)));
  } else {
    await H.walk([[dr.pos[0] + 1.3, dr.pos[2] - 0.2]]);
    const e2 = H.eye();
    await H.swing(Math.atan2(-(dr.pos[0] - e2.x), -(dr.pos[2] - e2.z)), Math.atan2(0.45 - e2.y, Math.hypot(dr.pos[0] - e2.x, dr.pos[2] - e2.z)));
  }
  await sleep(400);
  const ev = S1.attacks.at(-1);
  check("hitting an ordinary prop: same swing event, no damage, nobody hurt", S1.attacks.length === plain + 1 && !!ev && Object.keys(ev).sort().join() === "by,impact" && ev.impact !== null &&
    bots.slice(1).map((b) => b.server.health).join() === healthBefore && S1.hurts.length === 1 && H.hits.length === 1);
  // Out of range: S3 is somewhere else on the farm.
  await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 100);
  const s3hp = S3.server.health;
  const far = H.aimAtPlayer(S3.id);
  await H.swing(far.yaw, far.pitch);
  await sleep(300);
  check("out of range: no damage", S3.server.health === s3hp, `${Math.hypot(S3.server.x - H.server.x, S3.server.z - H.server.z).toFixed(1)} m away`);

  // Finish S1 off: re-approach and swing until downed (each hit knocks it back).
  let brokeAt = -1;
  for (let i = 0; i < 9 && S1.server.status === "active"; i++) {
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 50);
    await H.walk([[S1.server.x + 0.2, S1.server.z - 1.6]], Button.Forward);
    aim = H.aimAtPlayer(victimId);
    await H.swing(aim.yaw, aim.pitch);
    await sleep(250);
    if (brokeAt < 0 && S1.server.prop === NO_PROP) brokeAt = S1.server.health;
  }
  const gone = await waitFor(() => survivorRooms.every((r) => seenIn(r, victimId)!.status === "downed"), 2000);
  const M = BALANCE.survivor.maxHealth, broken = S1.hurts.find((h) => h.disguiseBroken);
  check("the disguise breaks first, for a fixed price in human health", brokeAt === M - BALANCE.propHealth.breakPenalty && broken?.health === brokeAt && broken.propHealth === 0, `${brokeAt} health`);
  const human = H.hits.filter((h) => h.target === victimId && h.max === M);
  check("then the hunter is told the health of the human they hit", human[0]?.health === brokeAt - BALANCE.melee.damage && human.at(-1)?.health === 0, JSON.stringify(human));
  check("health reaches zero: the survivor is downed for their team; the hunter only knows they're still in play", gone && survivorRooms.every((r) => hpOn(r) === 0) && seenIn(host, victimId)!.publicStatus === "in_play" && seenIn(host, victimId)!.status === undefined, rooms.map(hpOn).join(","));
  check("the downed survivor is in human form", await waitFor(() => S1.server.prop === NO_PROP, 1000) && S1.server.alive);
  check("the match goes on while survivors remain", host.state.phase === "active");

  // ------------------------------------------------------------ disconnects
  section("Disconnects");
  const s2id = S2.id;
  await S2.room.leave(true);
  const s2gone = await waitFor(() => !host.state.players.get(s2id), 2000);
  const stale = !!host.state.bodies?.get(s2id) || !!host.state.teams?.get(s2id) || survivorRooms.filter((r) => r !== S2.room).some((r) => !!r.state.bodies?.get(s2id));
  check("a survivor leaving mid-match leaves no stale player or prop state", s2gone && !stale && host.state.phase === "active");
  const watchers = rooms.filter((r) => r !== host && r !== S2.room);
  await H.room.leave(true);
  const ended = await waitFor(() => watchers.every((r) => r.state.phase === "ended" && r.state.result === "hunter_left"), 3000);
  check("the hunter leaving ends the match for everyone", ended, watchers.map((r) => `${r.state.phase}/${r.state.result}`).join(" "));
  const backToLobby = await waitFor(() => watchers.every((r) => r.state.phase === "lobby"), (BALANCE.match.endedHoldTicks / 60) * 1000 + 3000);
  let reset = true;
  watchers[0]!.state.players.forEach((p, id) => { if (p.role !== "none" || !p.alive || p.ready || seenIn(watchers[0]!, id)!.prop !== NO_PROP) reset = false; });
  check("after the result the room returns to the lobby with everyone reset", backToLobby && reset);
  const back = lobbySpots(bots.filter((b) => watchers.includes(b.room)));
  check("back in the lobby each of them has a spawn point of their own again", back.size === watchers.length && !back.has(-1), [...back].join());
  // Picks persist across matches; the hunter's slot was freed when they left, so it's open and nobody holds it.
  let hunterFree = true;
  watchers[0]!.state.players.forEach((p) => { if (p.pick === "hunter") hunterFree = false; });
  check("the departed hunter's slot is free; everyone kept their survivor pick", hunterFree);
  const left = bots.filter((b) => watchers.includes(b.room));
  left[0]!.pickRole("hunter");
  await waitFor(() => watchers.every((r) => r.state.players.get(left[0]!.id)?.pick === "hunter"), 2000);
  left.forEach((b) => b.setReady(true));
  const again = await waitFor(() => watchers[0]!.state.phase === "countdown" || watchers[0]!.state.phase === "active", 3000);
  check("the room is still usable: the 4 remaining players start another round", watchers.length === 4 && again, watchers[0]!.state.phase);
  for (const r of watchers) await r.leave(true);
} finally {
  server.kill("SIGTERM");
}

console.log(failures === 0 ? "\nAll match network checks passed." : `\n${failures} match network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
