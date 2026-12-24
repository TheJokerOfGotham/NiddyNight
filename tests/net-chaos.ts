/**
 * Milestone 6 over the real protocol:  npm run test:net-chaos
 *
 * Starts its own servers with TEST_HOOKS=1 (CHAOS_PORT, default 2575, and
 * CHAOS_PORT+1 with 80 ms latency). Six real clients (SDK bots that predict
 * and reconcile like the browser) in a short-timing room. Bots use the
 * teleport hook to get into position; everything else is the real thing.
 *
 *  A. Six players, every new mechanic: scan (result to the hunter only,
 *     personal warnings), slam (prediction, knockback, damage, range), burst
 *     (prediction agreement), decoys (synced without an owner, hit like a
 *     player, refusals), doors (sync, collision for everyone's prediction,
 *     anti-trap), lights, distractions (delay, who is told), cage camping
 *     (alerts, the hunter's meter, faster rescue), reconnects during active
 *     abilities, the round ending with effects in flight, and leak checks on
 *     everything each client received.
 *  B. The same core abilities with 80 ms latency and 5% of input messages lost.
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn, type ChildProcess } from "node:child_process";
import {
  BALANCE, Button, ClientMessage, FARM_MAP, FAST_TEST_TIMING, NO_PROP, ROOM_NAME, SLAM_SKILL, doorCenter, initPhysics, propType, type NetRoomState, type Vec3,
} from "@niddynight/shared";
import { NetBot, prisonAt, sleep } from "./support/netBot.js";

const PORT = Number(process.env.CHAOS_PORT ?? 2575);
const T = FAST_TEST_TIMING;
const AB = BALANCE.abilities;
const ENV = BALANCE.environment;
const ix = FARM_MAP.interactives;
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

async function startServer(port: number, latency: number): Promise<ChildProcess> {
  const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: String(latency) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 15000);
    server.stdout!.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
  });
  return server;
}

async function room(url: string, n: number): Promise<NetBot[]> {
  const host = (await new Client(url).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, roundSeconds: 420, thunderSeconds: 20 })) as R;
  const bots = [new NetBot("Hunter", host)];
  for (let i = 1; i < n; i++) bots.push(new NetBot(`S${i}`, (await new Client(url).joinById(host.roomId, { name: `S${i}` })) as R));
  await Promise.all(bots.map((b) => b.init()));
  return bots;
}
async function startRound(bots: NetBot[]): Promise<boolean> {
  bots.forEach((b) => b.setReady(true));
  if (!(await waitFor(() => bots.every((b) => b.room.state.phase === "preparation"), 6000))) return false;
  return waitFor(() => bots.every((b) => b.room.state.phase === "active"), (T.preparationTicks / 60) * 1000 + 3000);
}
async function tp(b: NetBot, at: Vec3, dx = 0, dz = 0): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0] + dx, at[1], at[2] + dz]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
async function press(b: NetBot, button: number, yaw = 0, pitch = 0): Promise<void> {
  await b.tick(button, yaw, pitch);
  await b.tick(0, yaw, pitch);
  await b.settle(4);
}
async function disguise(s: NetBot, type: string, near: [number, number]): Promise<boolean> {
  const p = FARM_MAP.props.filter((q) => q.type === type).sort((a, b) => Math.hypot(a.pos[0] - near[0], a.pos[2] - near[1]) - Math.hypot(b.pos[0] - near[0], b.pos[2] - near[1]))[0]!;
  await tp(s, [p.pos[0] + 1.8, 0, p.pos[2]]);
  return (await s.transform(p.id, { force: true })).ok;
}
async function down(h: NetBot, v: NetBot): Promise<void> {
  for (let i = 0; i < 10 && v.server.status === "active"; i++) {
    await tp(h, [v.server.x, 0, v.server.z + 1.6]);
    const aim = h.aimAtPlayer(v.id);
    await h.swing(aim.yaw, aim.pitch);
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
}
/** Pick a downed survivor up, carry them to the barn cage and lock them in. */
async function capture(h: NetBot, v: NetBot): Promise<boolean> {
  await tp(h, [v.server.x, 0, v.server.z + 1.4]);
  const aim = h.aimAtPlayer(v.id);
  for (let i = 0; i < ((T.captureTicks / 60) * 30 + 15) && v.server.status === "downed"; i++) await h.tick(Button.Interact, aim.yaw, aim.pitch);
  await h.tick(0, aim.yaw);
  if (!(await waitFor(() => v.server.status === "carried", 2000))) return false;
  await tp(h, FARM_MAP.round.prisons[0]!.lock.stand);
  for (let i = 0; i < ((T.imprisonTicks / 60) * 30 + 15) && v.server.status === "carried"; i++) await h.tick(Button.Interact, 0, 0);
  await h.tick(0, 0);
  return waitFor(() => v.server.status === "captured", 2000);
}
const dist2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const YARD: Vec3 = [-1, 0, -6];

const servers: ChildProcess[] = [];
try {
  servers.push(await startServer(PORT, 0));
  const URL = `ws://127.0.0.1:${PORT}`;

  // ======================================================================= A
  section("A. Six players: every new mechanic over the protocol");
  const all = await room(URL, 6);
  const [H, S1, S2, S3, S4, S5] = all as [NetBot, NetBot, NetBot, NetBot, NetBot, NetBot];
  const survivors = [S1, S2, S3, S4, S5];
  const live = await startRound(all);
  check("six players: the round is live", live && H.server.role === "hunter");
  check("everyone starts with the round's decoy allowance and ready abilities", survivors.every((s) => s.server.decoysLeft === AB.decoy.maxPerSurvivorPerRound) && H.server.abilityReadyTick === 0);
  const dis = await Promise.all([disguise(S1, "barrel", [13.4, 5.2]), disguise(S2, "drum", [-6.5, 3]), disguise(S3, "crate", [11, 5.4])]);
  check("three survivors disguise (barrel, drum, crate)", dis.every(Boolean), dis.join(","));

  // ---- Prop Scan
  await tp(H, YARD);
  await Promise.all([tp(S1, YARD, 0, -4), tp(S2, YARD, 3.5, 0), tp(S3, [-20, 0, -14]), tp(S4, YARD, -2.5, 0)]);
  await press(H, Button.Ability1, 0);
  const gotScan = await waitFor(() => H.scans.length === 1, 2000);
  const scan = H.scans[0];
  check("scan: the hunter gets only a count and the quarters (front + right here)", gotScan && scan?.count === 2 && scan?.quadrants === 0b0011 && Object.keys(scan ?? {}).sort().join() === "count,quadrants", JSON.stringify(scan));
  await waitFor(() => survivors.every((s) => s.events.some((e) => e.kind === "scanned")), 2000);
  const det = (b: NetBot) => b.events.find((e) => e.kind === "scanned")?.detected;
  check("scan: each survivor is warned; only the detected ones are told they were picked up", det(S1) === true && det(S2) === true && det(S3) === false && det(S4) === false && det(S5) === false);
  check("scan: no survivor ever receives a scan result; the hunter gets no survivor warnings", survivors.every((s) => s.scans.length === 0) && !H.events.some((e) => e.kind === "scanned"));
  check("scan: everyone near the hunter sees the pulse tick (drives the visual)", [H, S1, S2, S4].every((b) => (b.seen(H.id)!.scanTick ?? 0) > 0));
  await press(H, Button.Ability1, 0);
  await sleep(300);
  check("scan: the cooldown holds over the network (no second result)", H.scans.length === 1);

  // ---- Ground Slam
  await Promise.all([tp(S1, YARD, 2.5, 0), tp(S2, YARD, 0, AB.slam.radius + 1)]);
  const s1Before = { x: S1.server.x, z: S1.server.z }, s2Before = { x: S2.server.x, z: S2.server.z };
  H.maxCorrection = 0;
  let stayed = 0;
  const pressedAt = Date.now();
  const landed = waitFor(() => S1.hurts.some((h) => h.damage === AB.slam.damage), 3000).then((ok) => (ok ? Date.now() - pressedAt : Infinity));
  await H.tick(Button.Ability2, 0);
  const heldTicks = H.state.skillTicks, from = { x: H.state.x, z: H.state.z };
  for (let i = 0; i < 40; i++) {
    await H.tick(Button.Forward, 0); // can't walk during the recovery
    if (H.state.skillTicks > 0) stayed = Math.max(stayed, dist2(H.state, from));
  }
  const hit = await waitFor(() => S1.hurts.some((h) => h.damage === AB.slam.damage), 3000);
  await sleep(300);
  // (a bot tick is two frames: the slam started on the first)
  check("slam: the hunter's client predicts the recovery lock exactly", heldTicks === SLAM_SKILL.ticks - 1 && stayed < 0.05 && H.maxCorrection < 0.01, `max correction ${(H.maxCorrection * 1000).toFixed(1)} mm`);
  check("slam: a disguised survivor in range has their disguise worn a little and is pushed (everyone sees it)", hit && survivors.every((b) => b.seen(S1.id)!.propHealth === BALANCE.propHealth.medium - AB.slam.damage && b.seen(S1.id)!.health === BALANCE.survivor.maxHealth) && H.seen(S1.id)!.health === undefined && dist2(S1.server, s1Before) > 0.6, `pushed ${dist2(S1.server, s1Before).toFixed(2)} m`);
  const ms = await landed;
  check("slam: instant, it lands before the recovery is even over (no wind-up to run from)", ms < (SLAM_SKILL.ticks / 60) * 1000, `${ms} ms after the press`);
  check("slam: a survivor outside the radius is untouched", !S2.hurts.length && dist2(S2.server, s2Before) < 0.05);
  check("slam: those near the hunter saw its skill state (drives the shockwave)", [H, S1, S2].every((b) => (b.seen(H.id)!.skillCd ?? 0) > 0));

  // ---- Burst
  await tp(S2, YARD, 0, 2);
  S2.maxCorrection = 0;
  const b0 = S2.server.x;
  await S2.tick(Button.Ability2 | Button.Forward, -Math.PI / 2);
  for (let i = 0; i < 15; i++) await S2.tick(Button.Forward, -Math.PI / 2);
  await S2.settle(4);
  const burstDist = S2.server.x - b0;
  check("burst: predicted by the survivor's client and confirmed by the server", burstDist > 1.8 && S2.maxCorrection < 0.01 && S2.server.skillCd > 0, `${burstDist.toFixed(2)} m, max correction ${(S2.maxCorrection * 1000).toFixed(1)} mm`);

  // ---- Decoys
  await tp(S3, [-6, 0, -12]);
  await press(S3, Button.Ability1, 0);
  // Survivors receive decoys (never their teammates' copies); the hunter gets anonymous entities in sight.
  const placed = await waitFor(() => survivors.every((b) => (b.room.state.entities?.size ?? 0) === 1), 2000);
  let decoyKeys = "";
  let decoyId = "";
  S4.room.state.entities!.forEach((d, id) => { decoyId = id; decoyKeys = Object.keys((d as unknown as { toJSON(): object }).toJSON()).sort().join(); });
  const hunterHasIt = await waitFor(() => !!H.room.state.entities?.get(decoyId), 2000);
  check("decoy: appears for every client (for the hunter, as one more anonymous prop)", placed && hunterHasIt && S3.server.decoysLeft === AB.decoy.maxPerSurvivorPerRound - 1);
  // flags: the prop's own visible state (a cupboard's doors), same field as every copy and original.
  check("decoy: synced as type + pose (+ prop state flags) only (no owner field)", decoyKeys === "flags,heading,tiltX,tiltZ,type,x,y,z", decoyKeys);
  const dpos = S4.room.state.entities!.get(decoyId)!;
  check("decoy: a copy of the survivor's prop, beside them", dpos.type === "crate" && dist2(dpos, S3.server) > 1 && dist2(dpos, S3.server) < 2.6);
  await press(S3, Button.Ability1, 0);
  const refused = await waitFor(() => S3.notices.some((n) => n.code === "cooldown"), 2000);
  check("decoy: a second one right away is refused (to that player only)", refused && survivors.filter((s) => s !== S3).every((s) => !s.notices.some((n) => n.code === "cooldown")));
  // The hunter swings at the decoy: same broadcast as any hit; nobody is told it hurt.
  const hurtsBefore = survivors.map((s) => s.hurts.length);
  const attacksBefore = S4.attacks.length;
  await tp(H, [dpos.x, 0, dpos.z + 1.6]);
  const e = H.eye();
  const d = S4.room.state.entities!.get(decoyId)!;
  const yaw = Math.atan2(-(d.x - e.x), -(d.z - e.z)), pitch = Math.atan2(d.y - 0.1 - e.y, Math.hypot(d.x - e.x, d.z - e.z));
  const before = { x: d.x, z: d.z };
  await H.swing(yaw, pitch);
  await waitFor(() => S4.attacks.length > attacksBefore, 2000);
  await sleep(500);
  const atk = S4.attacks[S4.attacks.length - 1];
  const moved = dist2(S4.room.state.entities!.get(decoyId)!, before);
  check("decoy: a hit looks like any hit (same {by, impact} broadcast), the decoy is knocked back", !!atk && Object.keys(atk).sort().join() === "by,impact" && !!atk.impact && moved > 0.4, `pushed ${moved.toFixed(2)} m`);
  const told = H.hits.at(-1);
  check("decoy: the hunter is told what it has left exactly as for a disguised survivor", told?.target === decoyId && Object.keys(told).sort().join() === "damage,health,max,target" && told.max === BALANCE.propHealth[propType(dpos.type).size] && told.damage === Math.min(told.max, BALANCE.melee.damage) && told.health === told.max - told.damage, JSON.stringify(told));
  check("decoy: no 'hurt' goes to anyone (its owner included)", survivors.every((s, i) => s.hurts.length === hurtsBefore[i]));

  // ---- Doors
  const fi = ix.doors.findIndex((x) => x.id === "house_front");
  const fc = doorCenter(ix.doors[fi]!);
  await tp(S4, [fc[0], fc[1], fc[2] - 1.1]);
  await press(S4, Button.Interact, Math.PI);
  const closed = await waitFor(() => all.every((b) => b.room.state.doors.at(fi)?.open === false), 2000);
  check("doors: E closes the front door for everyone", closed);
  S4.maxCorrection = 0;
  const zBefore = S4.server.z;
  for (let i = 0; i < 40; i++) await S4.tick(Button.Forward, Math.PI);
  await S4.settle(4);
  check("doors: walking into the closed door is blocked, and the client's prediction agrees", S4.server.z < fc[2] - 0.2 && S4.server.z > zBefore && S4.maxCorrection < 0.01, `z ${S4.server.z.toFixed(2)}, max correction ${(S4.maxCorrection * 1000).toFixed(1)} mm`);
  await sleep((ENV.door.toggleCooldownTicks / 60) * 1000 + 100);
  await press(S4, Button.Interact, Math.PI);
  await waitFor(() => all.every((b) => b.room.state.doors.at(fi)?.open === true), 2000);
  await tp(S5, [fc[0] + 0.1, fc[1], fc[2] + 0.1]); // standing in the doorway
  await sleep((ENV.door.toggleCooldownTicks / 60) * 1000 + 100);
  await press(S4, Button.Interact, Math.PI);
  await sleep(300);
  check("doors: nobody can close a door on someone standing in it", all.every((b) => b.room.state.doors.at(fi)?.open === true));

  // ---- Lights and distractions
  const sw = ix.switches.find((s) => s.group === "house")!;
  const g = ix.lightGroups.indexOf("house");
  await tp(S4, sw.stand);
  await press(S4, Button.Interact, 0);
  check("lights: the farmhouse breaker switches the house lights off for everyone (others stay on)", await waitFor(() => all.every((b) => b.room.state.lights.at(g)?.on === false && b.room.state.lights.at(ix.lightGroups.indexOf("barn"))?.on === true), 2000));
  const bi = ix.devices.findIndex((x) => x.kind === "bell");
  await tp(S5, ix.devices[bi]!.stand);
  await press(S5, Button.Interact, 0);
  const rigged = await waitFor(() => S5.events.some((x) => x.kind === "rigged"), 2000);
  const notYet = all.every((b) => (b.room.state.devices.at(bi)?.firedTick ?? 0) === 0);
  const fired = await waitFor(() => all.every((b) => (b.room.state.devices.at(bi)?.firedTick ?? 0) > 0), (ENV.distraction.armDelayTicks / 60) * 1000 + 2000);
  check("distraction: rigging the bell tells only the rigger; it goes off for everyone a moment later", rigged && notYet && fired && all.filter((b) => b !== S5).every((b) => !b.events.some((x) => x.kind === "rigged")));

  // ---- Capture, then a rescue with the hunter waiting at the prison (no anti-camping since Milestone 8)
  await down(H, S1);
  const caught = await capture(H, S1);
  const held = prisonAt(S1.server.x, S1.server.z);
  check("capture still works with the new systems (S1 in a prison)", caught && !!held, held?.site.id ?? "no prison");
  const lockAt = (held ?? { site: FARM_MAP.round.prisons[0]! }).site.lock.stand;
  await tp(H, [lockAt[0] + 2.5, 0, lockAt[2] + 1.5]);
  await sleep(1500);
  check("no camping state or alert: the room has no guarded flags; nobody is told", !("cageGuarded" in (H.room.state as object)) && !all.some((b) => b.events.some((x) => (x.kind as string).endsWith("_guarded"))));
  await tp(S5, lockAt);
  const t0 = Date.now();
  await S5.hold(Math.round((T.rescueTicks / 60) * 30) + 12);
  const rescued = await waitFor(() => S1.server.status === "active", 2000);
  check("a rescue with the hunter waiting nearby takes the normal time", rescued, `${((Date.now() - t0) / 1000).toFixed(1)} s holding (normal ${T.rescueTicks / 60} s)`);

  // ---- Reconnects during abilities
  await tp(S2, YARD, 0, 2);
  await S2.tick(Button.Ability2 | Button.Forward, -Math.PI / 2);
  void S2.room.leave(false);
  await waitFor(() => H.seen(S2.id)?.connected === false, 4000);
  const s2back = await waitFor(() => H.seen(S2.id)?.connected === true, 8000);
  await sleep(300);
  check("reconnect mid-burst: same player, still disguised, skill state synced, no duplicates", s2back && H.room.state.players.size === 6 && S2.server.prop !== NO_PROP && S2.server.skillCd > 0);
  void S3.room.leave(false);
  await waitFor(() => H.seen(S3.id)?.connected === false, 4000);
  const decoyKept = S4.room.state.entities?.size === 1;
  const s3back = await waitFor(() => H.seen(S3.id)?.connected === true, 8000);
  check("reconnect with a decoy out: the decoy stays while they reconnect", decoyKept && s3back && S4.room.state.entities?.size === 1);
  await S3.room.leave(true);
  check("the owner leaving for good takes their decoy with them", await waitFor(() => !H.room.state.entities?.get(decoyId) && survivors.filter((b) => b !== S3).every((b) => (b.room.state.entities?.size ?? 0) === 0), 2000));

  // ---- Destroying a decoy: the hit that empties it takes it away at once
  await tp(S2, YARD, 0, 2);
  await press(S2, Button.Ability1, 0);
  let doomed = "";
  await waitFor(() => { S4.room.state.entities?.forEach((_e, id) => { doomed = id; }); return doomed !== ""; }, 2000);
  const pool = BALANCE.propHealth[propType("drum").size], hitsFrom = H.hits.length;
  const decoyAt = () => S4.room.state.entities?.get(doomed);
  let blows = 0;
  let last = { x: 0, z: 0 };
  for (; decoyAt() && blows < 6; blows++) {
    // From beside it as S2 sees it: neither in the way of the swing nor where the decoy is knocked to.
    let p = decoyAt()!;
    const away = Math.atan2(p.x - S2.server.x, p.z - S2.server.z) + Math.PI / 2;
    await tp(H, [p.x + Math.sin(away) * 1.6, 0, p.z + Math.cos(away) * 1.6]);
    p = decoyAt()!; // it may still have been sliding from the last hit
    last = { x: p.x, z: p.z };
    const eye = H.eye();
    await H.swing(Math.atan2(eye.x - p.x, eye.z - p.z), Math.atan2(p.y - 0.1 - eye.y, Math.hypot(p.x - eye.x, p.z - eye.z)));
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
  const rest = all.filter((b) => b !== S3);
  const goneForAll = doomed !== "" && await waitFor(() => rest.every((b) => !b.room.state.entities?.get(doomed)), 1000);
  check("decoy destroyed: the hit that empties it removes it for everyone, with no capture", goneForAll && blows === Math.ceil(pool / BALANCE.melee.damage), `${blows} hits`);
  const lastHit = H.hits.at(-1);
  check("decoy destroyed: the hunter is still told of the last hit (the bar empties)", H.hits.length - hitsFrom === blows && lastHit?.target === doomed && lastHit.health === 0, JSON.stringify(lastHit));
  const found = (b: NetBot) => b.events.filter((e) => e.kind === "decoy_found");
  await waitFor(() => found(H).length > 0 && found(S2).length > 0, 1000);
  const where = found(H)[0]?.at;
  check("decoy destroyed: only the hunter and its owner are told, with where it stood", found(H).length === 1 && found(S2).length === 1 && [S1, S4, S5].every((b) => found(b).length === 0) && !!where && Math.hypot(where[0] - last.x, where[2] - last.z) < 0.5, `told ${all.filter((b) => found(b).length).map((b) => b.name).join()}, at ${JSON.stringify(where)}, seen at ${last.x.toFixed(2)}, ${last.z.toFixed(2)}`);

  // ---- Thunder: server-timed, the same event to everyone
  const thunders = all.filter((b) => b !== S3).map((b) => b.events.filter((x) => x.kind === "thunder").map((x) => x.seed));
  check("thunder: every client got the same thunder events (same seeds, server-timed)", thunders[0]!.length >= 1 && thunders.every((t) => JSON.stringify(t.slice(-2)) === JSON.stringify(thunders[0]!.slice(-2))), `${thunders[0]!.length} rolls`);

  // ---- Leak checks (everything every client received during the round)
  const survivorOnly = new Set(["downed", "got_up", "scanned", "rigged", "decoy_gone", "cage_guarded", "cage_unguarded", "gate_guarded", "gate_unguarded"]);
  const hunterTypes = new Set(H.received.map((r) => r.type));
  check("leaks: the hunter never receives survivor-only events or 'hurt'", !H.events.some((x) => survivorOnly.has(x.kind)) && !hunterTypes.has("hurt"), [...hunterTypes].join(","));
  check("leaks: survivors never receive scan results or camping meters", survivors.every((s) => s.received.every((r) => r.type !== "scan" && r.type !== "camp")));
  const positional = H.received.filter((r) => r.type === "event" || r.type === "scan" || r.type === "camp").filter((r) => /"(x|y|z|pos|who)"/.test(JSON.stringify(r.msg)) && !/"who":"/.test(JSON.stringify(r.msg)));
  const hunterWho = H.events.filter((x) => x.who && !["picked_up", "captured", "rescued", "eliminated", "escaped", "jump_rescue", "wriggled_free", "put_down"].includes(x.kind));
  check("leaks: no message to the hunter carries a position; 'who' only on public outcomes (captured, rescued...)", positional.length === 0 && hunterWho.length === 0);

  // ---- The round ends with effects in flight
  await tp(S4, [-6, 0, -12]);
  await disguise(S4, "drum", [-6.5, 3]);
  await tp(S4, [-6, 0, -12]);
  await press(S4, Button.Ability1, 0);
  await waitFor(() => (S5.room.state.entities?.size ?? 0) === 1, 2000);
  const sw2 = ix.switches.find((s) => s.group === "barn")!;
  await tp(S5, sw2.stand);
  await press(S5, Button.Interact, 0);
  await tp(S5, [fc[0], fc[1], fc[2] - 1.1]);
  await sleep((ENV.door.toggleCooldownTicks / 60) * 1000);
  await press(S5, Button.Interact, Math.PI);
  await waitFor(() => H.room.state.doors.at(fi)?.open === false, 2000);
  await H.room.leave(true); // the hunter leaves: the round ends
  const ended = await waitFor(() => S4.room.state.phase === "ended", 3000);
  check("round end: decoys vanish with the round", ended && (S4.room.state.entities?.size ?? 0) === 0);
  const lobby = await waitFor(() => S4.room.state.phase === "lobby", (T.endedHoldTicks / 60) * 1000 + 3000);
  let reset = true;
  S4.room.state.doors.forEach((x) => { if (!x.open) reset = false; });
  S4.room.state.lights.forEach((x) => { if (!x.on) reset = false; });
  check("back in the lobby: doors open, lights on, abilities reset", lobby && reset && (S4.room.state.entities?.size ?? 0) === 0);
  for (const b of [S1, S2, S4, S5]) await b.room.leave(true);

  // ======================================================================= B
  section("B. 80 ms latency, 5% of input messages lost");
  servers.push(await startServer(PORT + 1, 80));
  {
    const b = await room(`ws://127.0.0.1:${PORT + 1}`, 4);
    const [h, x, y, z] = b as [NetBot, NetBot, NetBot, NetBot];
    await startRound(b);
    await Promise.all([disguise(x, "barrel", [13.4, 5.2]), disguise(y, "drum", [-6.5, 3])]);
    for (const s of [h, x, y, z]) s.dropRate = 0.05;
    await Promise.all([tp(h, YARD), tp(x, YARD, 2.5, 0), tp(y, [-6, 0, -12]), tp(z, YARD, -3, 0)]);
    await press(h, Button.Ability1, 0);
    await sleep(500);
    for (let i = 0; i < 3 && h.scans.length === 0; i++) { await sleep(400); await press(h, Button.Ability1, 0); }
    check("scan works under latency and loss", h.scans.length >= 1 && h.scans[0]!.count >= 1, JSON.stringify(h.scans[0]));
    h.maxCorrection = 0;
    for (let i = 0; i < 3 && h.server.skillCd === 0; i++) await press(h, Button.Ability2, 0);
    const slammed = await waitFor(() => x.hurts.some((k) => k.damage === AB.slam.damage), 3000);
    check("slam works under latency and loss", slammed);
    y.maxCorrection = 0;
    const y0 = y.server.x;
    await y.tick(Button.Ability2 | Button.Forward, -Math.PI / 2);
    for (let i = 0; i < 15; i++) await y.tick(Button.Forward, -Math.PI / 2);
    y.dropRate = 0;
    await y.settle(6);
    check("burst works under latency and loss (lost frames corrected, small corrections)", y.server.x - y0 > 1.5 && y.maxCorrection < 1.0, `${(y.server.x - y0).toFixed(2)} m, max correction ${(y.maxCorrection * 100).toFixed(1)} cm`);
    y.dropRate = 0.05;
    for (let i = 0; i < 3 && y.server.decoysLeft === AB.decoy.maxPerSurvivorPerRound; i++) await press(y, Button.Ability1, 0);
    check("decoy works under latency and loss", await waitFor(() => [x, z].every((q) => (q.room.state.entities?.size ?? 0) === 1), 3000));
    await tp(z, [fc[0], fc[1], fc[2] - 1.1]);
    for (let i = 0; i < 3 && h.room.state.doors.at(fi)?.open !== false; i++) { await press(z, Button.Interact, Math.PI); await sleep(600); }
    check("doors work under latency and loss", await waitFor(() => b.every((q) => q.room.state.doors.at(fi)?.open === false), 3000));
    for (const s of b) await s.room.leave(true);
  }
} finally {
  for (const s of servers) s.kill("SIGTERM");
}

console.log(failures === 0 ? "\nAll chaos network checks passed." : `\n${failures} chaos network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
