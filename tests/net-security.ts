/**
 * Milestone 7, Phase 1: what each client is actually sent.   npm run test:net-security
 *
 * Starts its own server (TEST_HOOKS=1, port SECURITY_PORT, default 2577).
 * Every client records the state it decodes after EVERY patch (the decoder
 * only materialises what the server encoded for that client, so this is the
 * transmitted information), and every message. Then the history is checked:
 *
 *  - the hunter never holds a survivor's team details (health, exact status,
 *    action, cooldowns), never the body (position, prop id) of a survivor
 *    while disguised, never "downed" anywhere;
 *  - no client ever holds an owner for any prop; copies and decoys are the
 *    same anonymous entity type with random keys (re-keyed on every
 *    transform), never a session id;
 *  - survivors never receive their teammates' copies as entities (only decoys);
 *  - a human-form survivor hidden in the cellar is not sent to the hunter
 *    until the hunter is near (culling), and arrives when they are;
 *  - private messages (scan, camp, hurt, notices, targeted events) reach only
 *    their recipients;
 *  - a late-joining spectator gets the hunter's view: the hunter, no team
 *    details, no disguised bodies, the current doors / lights / objectives;
 *  - reconnection mid-round restores the right view: while disguised, during
 *    objective work, after doors and lights changed, while captured;
 *  - a driven tractor's position reaches the hunter only with the driver's body
 *    (in sight or in earshot), never through the public room state; the same for the
 *    broken pickup, whose earshot is much longer;
 *  - cupboard and birdhouse events from a copy reach the hunter only if the
 *    hunter is being sent that copy.
 */
import { Client, type Room } from "@colyseus/sdk";
import { ENGINE_EARSHOT } from "../server/src/systems/VisibilitySystem.js";
import { spawn, type ChildProcess } from "node:child_process";
import {
  BALANCE, Button, ClientMessage, FARM_MAP, FAST_TEST_TIMING, HUMAN_FORM, NO_PROP, ROOM_NAME, TRACTOR, TRUCK, doorCenter, findFreeSpot, initPhysics, type NetRoomState, type Vec3,
} from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const PORT = Number(process.env.SECURITY_PORT ?? 2577);
const T = FAST_TEST_TIMING;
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

/** One decoded patch as a client holds it. */
interface Rec {
  tick: number;
  phase: string;
  bodies: Map<string, { prop: number; x: number; z: number }>;
  teams: Map<string, string>;
  entities: Map<string, string>;
  propKeys: string[];
  publicStatus: string[];
}
const history = new Map<NetBot, Rec[]>();
function record(b: NetBot): void {
  const recs: Rec[] = [];
  history.set(b, recs);
  b.room.onStateChange((st: NetRoomState) => {
    const r: Rec = { tick: st.tick, phase: st.phase, bodies: new Map(), teams: new Map(), entities: new Map(), propKeys: [], publicStatus: [] };
    st.bodies?.forEach((v, k) => r.bodies.set(k, { prop: v.prop, x: v.x, z: v.z }));
    st.teams?.forEach((v, k) => r.teams.set(k, v.status));
    st.entities?.forEach((v, k) => r.entities.set(k, Object.keys((v as unknown as { toJSON(): object }).toJSON()).sort().join()));
    const p0 = st.props.at(0) as unknown as { toJSON(): object } | undefined;
    if (p0) r.propKeys = Object.keys(p0.toJSON()).sort();
    st.players.forEach((p) => r.publicStatus.push(p.publicStatus));
    recs.push(r);
  });
}

async function startServer(port: number): Promise<ChildProcess> {
  const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TEST_HOOKS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 15000);
    server.stdout!.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
  });
  return server;
}
async function tp(b: NetBot, at: Vec3, dx = 0, dz = 0): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0] + dx, at[1], at[2] + dz]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
async function press(b: NetBot, button: number, yaw = 0): Promise<void> {
  await b.tick(button, yaw);
  await b.tick(0, yaw);
  await b.settle(4);
}
async function disguise(s: NetBot, type: string, near: [number, number]): Promise<boolean> {
  const p = FARM_MAP.props.filter((q) => q.type === type).sort((a, b) => Math.hypot(a.pos[0] - near[0], a.pos[2] - near[1]) - Math.hypot(b.pos[0] - near[0], b.pos[2] - near[1]))[0]!;
  await tp(s, [p.pos[0] + 1.8, 0, p.pos[2]]);
  return (await s.transform(p.id, { force: true })).ok;
}
/** Keeps a bot's connection busy (idle inputs) while others act. */
function idle(bots: NetBot[]): { stop(): Promise<void> } {
  let go = true;
  const loops = bots.map(async (b) => { while (go) await b.tick(0, 0); });
  return { stop: async () => { go = false; await Promise.all(loops); } };
}
async function reconnect(b: NetBot, watcher: NetBot): Promise<boolean> {
  void b.room.leave(false);
  await waitFor(() => watcher.seen(b.id)?.connected === false, 4000);
  const back = await waitFor(() => watcher.seen(b.id)?.connected === true && b.room.connection.isOpen, 8000);
  await sleep(400);
  return back;
}

/** Things added after Milestone 7 that carry positions: the drivable tractor, cupboards and birdhouses. */
async function laterFeatures(URL: string): Promise<void> {
  const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, roundSeconds: 400 })) as R;
  const bots = [new NetBot("Hunter", host)];
  for (const name of ["Driver", "Mate"]) bots.push(new NetBot(name, (await new Client(URL).joinById(host.roomId, { name })) as R));
  await Promise.all(bots.map((b) => b.init()));
  const [H, D, M] = bots as [NetBot, NetBot, NetBot];
  H.pickRole("hunter");
  D.pickRole("survivor");
  M.pickRole("survivor");
  await sleep(300);
  bots.forEach((b) => b.setReady(true));
  await waitFor(() => bots.every((b) => b.room.state.phase === "active"), 20000);
  const wait = async (ms: number) => {
    const bg = idle(bots);
    await sleep(ms);
    await bg.stop();
  };
  const cellar = FARM_MAP.round.objectives[3]!.stand;
  const hide = () => tp(H, cellar, -1.0, 0.5);

  section("The tractor");
  // The engine is heard up to ENGINE_EARSHOT through walls: the hunter waits at the far irrigation pump.
  const far = FARM_MAP.round.objectives[4]!.stand;
  await tp(H, far, -1.0, 0.5);
  await tp(M, [-6, 0, -12]);
  const home = TRACTOR.home;
  let spot: Vec3 | null = null;
  for (let a = 0; a < Math.PI * 2 && !spot; a += 0.15) {
    const c = findFreeSpot(D.phys, HUMAN_FORM, { x: home.x + Math.cos(a) * 2.4, y: home.y - HUMAN_FORM.centerToBase + 0.2, z: home.z + Math.sin(a) * 2.4 }, 0);
    if (c && Math.hypot(c.x - home.x, c.z - home.z) <= BALANCE.tractor.mountRange - 0.15) spot = [c.x, c.y + HUMAN_FORM.centerToBase, c.z];
  }
  await tp(D, spot!);
  await wait(1500);
  const seen: Array<{ x: number; z: number; body: boolean }> = [];
  let watching = false;
  H.room.onStateChange((st: NetRoomState) => {
    if (watching && st.tractorDriver === D.id) seen.push({ x: st.tractorX ?? 0, z: st.tractorZ ?? 0, body: !!st.bodies?.get(D.id) });
  });
  watching = true;
  await press(D, Button.Interact);
  const mounted = await waitFor(() => D.room.state.tractorDriver === D.id, 2500);
  for (let i = 0; i < 75; i++) await D.tick(Button.Forward, home.heading);
  await D.settle(10);
  await wait(500);
  watching = false;
  const moved = Math.hypot(D.server.x - home.x, D.server.z - home.z);
  check("(setup) a survivor drives the tractor away from where it was parked", mounted && moved > 3, `${moved.toFixed(1)} m`);
  const gap = Math.min(Math.hypot(H.server.x - home.x, H.server.z - home.z), Math.hypot(H.server.x - D.server.x, H.server.z - D.server.z));
  check(`(setup) the hunter stays beyond the engine's earshot (${ENGINE_EARSHOT} m)`, gap > ENGINE_EARSHOT + 5, `${gap.toFixed(1)} m`);
  check("hunter out of sight and earshot: not sent the driver's body", seen.length > 0 && seen.every((r) => !r.body), `${seen.length} patches`);
  const drift = Math.max(0, ...seen.map((r) => Math.hypot(r.x - home.x, r.z - home.z)));
  check("...and the public tractor position doesn't follow the driver", seen.length > 0 && drift < 0.05, `drifted ${drift.toFixed(2)} m from where it was parked`);
  check("the driver's teammate is sent the driver's body", !!M.room.state.bodies?.get(D.id));
  await tp(H, [D.server.x, 0, D.server.z + 5]);
  check("hunter close by: sent the driver's body (to draw and hear the tractor)", await waitFor(() => !!H.room.state.bodies?.get(D.id), 3000));
  await press(D, Button.Interact);
  const parked = await waitFor(() => !H.room.state.tractorDriver && Math.hypot((H.room.state.tractorX ?? 0) - home.x, (H.room.state.tractorZ ?? 0) - home.z) > 2, 2500);
  check("once it is parked again, its new position is public", parked);

  section("The broken pickup");
  // Nearly the whole farm hears it (BALANCE.truck.earshot): only the far corner of the pasture is out of range.
  const corner: Vec3 = [84, 0, -80];
  await tp(H, corner, -1.0, 0.5);
  const tk = TRUCK.home;
  let by: Vec3 | null = null;
  for (let a = 0; a < Math.PI * 2 && !by; a += 0.15) {
    const c = findFreeSpot(D.phys, HUMAN_FORM, { x: tk.x + Math.cos(a) * 2.4, y: tk.y - HUMAN_FORM.centerToBase + 0.2, z: tk.z + Math.sin(a) * 2.4 }, 0);
    if (c && Math.hypot(c.x - tk.x, c.z - tk.z) <= BALANCE.truck.mountRange - 0.15) by = [c.x, c.y + HUMAN_FORM.centerToBase, c.z];
  }
  await tp(D, by!);
  await wait(1500);
  const truckSeen: Array<{ x: number; z: number; body: boolean }> = [];
  let watchingTruck = true;
  H.room.onStateChange((st: NetRoomState) => {
    if (watchingTruck && st.truckDriver === D.id) truckSeen.push({ x: st.truckX ?? 0, z: st.truckZ ?? 0, body: !!st.bodies?.get(D.id) });
  });
  await press(D, Button.Interact);
  const inTruck = await waitFor(() => D.room.state.truckDriver === D.id, 2500);
  for (let i = 0; i < 65; i++) await D.tick(Button.Forward, tk.heading);
  await D.settle(10);
  watchingTruck = false;
  const apart = Math.hypot(H.server.x - D.server.x, H.server.z - D.server.z);
  check(`(setup) it is driven beyond its earshot (${BALANCE.truck.earshot} m) of the hunter`, inTruck && apart > BALANCE.truck.earshot + 2 && Math.hypot(D.server.x - tk.x, D.server.z - tk.z) > 3, `${apart.toFixed(0)} m`);
  check("hunter out of earshot: not sent the driver's body", truckSeen.length > 0 && truckSeen.every((r) => !r.body), `${truckSeen.length} patches`);
  check("...and its public position doesn't follow the driver", truckSeen.length > 0 && truckSeen.every((r) => Math.hypot(r.x - tk.x, r.z - tk.z) < 0.05));
  await tp(H, far, -1.0, 0.5);
  const heardAt = Math.hypot(H.server.x - D.server.x, H.server.z - D.server.z);
  check("hunter in its earshot, out of sight: sent the driver's body (to hear where it is)", heardAt > ENGINE_EARSHOT && heardAt < BALANCE.truck.earshot && await waitFor(() => !!H.room.state.bodies?.get(D.id), 3000), `${heardAt.toFixed(0)} m`);
  await press(D, Button.Interact);
  check("once its engine is dead, the hunter stops being sent the driver", await waitFor(() => H.room.state.truckDead === true && !H.room.state.bodies?.get(D.id), 4000));

  for (const kind of ["cupboard", "birdhouse"] as const) {
    const event = kind === "cupboard" ? "cupboard" : "birds";
    const count = (b: NetBot) => b.events.filter((e) => e.kind === event).length;
    section(`A ${kind} copy`);
    await hide();
    const near: [number, number] = kind === "cupboard" ? [-10.4, 4.6] : [-24.5, 19.5];
    const ok = await disguise(D, kind, near);
    await tp(D, [-1, 0, -12]);
    await D.settle(20);
    await tp(M, [D.server.x + 1.1, 0, D.server.z]);
    await wait(2500);
    const h0 = count(H), m0 = count(M);
    await press(M, Button.Interact, Math.PI / 2);
    check(`(setup) E by the ${kind} copy reaches the teammate`, ok && await waitFor(() => count(M) > m0, 2500));
    await wait(500);
    check(`hunter out of sight: not told where the ${kind} copy is`, count(H) === h0, JSON.stringify(H.events.filter((e) => e.kind === event)));
    if (kind === "cupboard") {
      await tp(H, [D.server.x, 0, D.server.z + 4]);
      await wait(1500);
      const h1 = count(H);
      await press(M, Button.Interact, Math.PI / 2);
      check("hunter close enough to be sent the copy: gets the creak", await waitFor(() => count(H) > h1, 2500));
    }
    await D.revert();
    await D.settle(10);
  }

  section("An original birdhouse stays public");
  await hide();
  const bird = FARM_MAP.props.find((p) => p.type === "birdhouse")!;
  const pose = M.room.state.props.at(bird.id)!;
  await tp(M, [pose.x + 1.0, pose.y, pose.z]);
  const before = H.events.filter((e) => e.kind === "birds").length;
  await press(M, Button.Interact, Math.PI / 2);
  check("birds from an original reach the hunter wherever they are", await waitFor(() => H.events.filter((e) => e.kind === "birds").length > before, 2500));
  for (const b of bots) if (b.room.connection.isOpen) await b.room.leave(true);
}

const servers: ChildProcess[] = [];
try {
  servers.push(await startServer(PORT));
  const URL = `ws://127.0.0.1:${PORT}`;
  const host = (await new Client(URL).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, roundSeconds: 400 })) as R;
  const all = [new NetBot("Hunter", host)];
  for (let i = 1; i <= 5; i++) all.push(new NetBot(`S${i}`, (await new Client(URL).joinById(host.roomId, { name: `S${i}` })) as R));
  await Promise.all(all.map((b) => b.init()));
  all.forEach(record);
  const [H, S1, S2, S3, S4, S5] = all as [NetBot, NetBot, NetBot, NetBot, NetBot, NetBot];
  const survivors = [S1, S2, S3, S4, S5];
  // Truth (from each survivor's own view): their prop over time, by tick.
  const propAt = new Map<string, Array<[number, number]>>();
  for (const s of survivors) {
    propAt.set(s.id, []);
    s.room.onStateChange((st: NetRoomState) => { const b = st.bodies?.get(s.id); if (b) propAt.get(s.id)!.push([st.tick, b.prop]); });
  }

  section("Lobby: no hidden information yet, everyone sees everyone");
  await sleep(500);
  check("in the lobby every client receives every body and every team entry", all.every((b) => { const r = history.get(b)!.at(-1)!; return r.bodies.size === 6 && r.teams.size === 6; }));

  section("Round: six players, every role combination");
  all.forEach((b) => b.setReady(true));
  await waitFor(() => all.every((b) => b.room.state.phase === "active"), 12000);
  const dis = await Promise.all([disguise(S1, "drum", [-6.5, 3]), disguise(S2, "barrel", [13.4, 5.2]), disguise(S5, "crate", [11, 5.4])]);
  check("three survivors disguise; one hides in the cellar in human form; one stays human near the hunter", dis.every(Boolean), dis.join(","));
  const cellar = FARM_MAP.round.objectives[3]!.stand; // the cellar pump room
  await tp(S3, cellar, 1.5, -1.0);
  await tp(S5, [-6, 0, -12]);
  await press(S5, Button.Ability1);
  await tp(H, [-1, 0, -6]);
  await Promise.all([tp(S1, [-1, 0, -9.5]), tp(S4, [2, 0, -6])]);
  const bg = idle([H, S1, S2, S3, S4, S5]);
  await sleep(1500);
  await bg.stop();
  const hNow = history.get(H)!.at(-1)!;
  check("the hunter receives the human-form survivor nearby, but not the disguised ones' bodies", hNow.bodies.has(S4.id) && !hNow.bodies.has(S1.id) && !hNow.bodies.has(S5.id));
  check("near the yard the hunter gets two anonymous moving props (S1's copy and S5's decoy) and nothing links them to anyone", hNow.entities.size >= 2 && [...hNow.entities.keys()].every((k) => !all.some((b) => k.includes(b.id))));
  check("culling: the survivor hiding in the cellar (human form) is not sent to the hunter", !hNow.bodies.has(S3.id));
  // The hunter walks down into the cellar: S3 arrives once potentially visible.
  await tp(H, cellar, -1.0, 0.5);
  const arrives = await waitFor(() => !!H.room.state.bodies?.get(S3.id), 3000);
  check("…and arrives once the hunter could actually see them", arrives);
  await tp(H, [-1, 0, -6]);

  // Down S2 (disguised) and capture: the hunter must never learn "downed".
  const v = S2;
  for (let i = 0; i < 9 && v.server.status === "active"; i++) {
    await tp(H, [v.server.x, 0, v.server.z + 1.6]);
    const aim = H.aimAtPlayer(v.id);
    await H.swing(aim.yaw, aim.pitch);
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
  await waitFor(() => v.server.status === "downed", 2000);
  const aim = H.aimAtPlayer(v.id);
  await tp(H, [v.server.x, 0, v.server.z + 1.4]);
  for (let i = 0; i < (T.captureTicks / 60) * 30 + 15 && v.server.status === "downed"; i++) await H.tick(Button.Interact, aim.yaw, aim.pitch);
  await H.tick(0, 0);
  // Picked up and carried; locked in the barn cage at its lock.
  await waitFor(() => v.server.status === "carried", 2500);
  await tp(H, FARM_MAP.round.prisons[0]!.lock.stand);
  for (let i = 0; i < (T.imprisonTicks / 60) * 30 + 15 && v.server.status === "carried"; i++) await H.tick(Button.Interact, 0, 0);
  await H.tick(0, 0);
  const caught = await waitFor(() => v.server.status === "captured", 2500);
  check("S2 downed and captured (survivors saw 'downed'; the hunter only ever 'in play' then 'captured')", caught && history.get(S1)!.some((r) => r.teams.get(S2.id) === "downed") && H.seen(S2.id)!.publicStatus === "captured");

  // S1 switches disguise: its anonymous entity must get a new key.
  const keysBefore = new Set(H.room.state.entities ? [...(H.room.state.entities as unknown as Map<string, unknown>).keys()] : []);
  await tp(H, [-1, 0, -6]);
  const ok2 = await disguise(S1, "tire", [-9.5, -9]);
  await tp(S1, [-1, 0, -9.5]);
  const bg2 = idle([H, S1]);
  await sleep(1200);
  await bg2.stop();
  const keysAfter = H.room.state.entities ? [...(H.room.state.entities as unknown as Map<string, unknown>).keys()] : [];
  check("switching disguise re-keys the copy: the hunter can't follow an entity across disguises", ok2 && keysAfter.some((k) => !keysBefore.has(k)) && history.get(H)!.at(-1)!.entities.size >= 1);

  section("Reconnection mid-round");
  // While disguised.
  const back1 = await reconnect(S1, S4);
  check("reconnect while disguised: still disguised; the hunter still gets no body for them", back1 && S1.server.prop !== NO_PROP && S1.server.status === "active" && !H.room.state.bodies?.get(S1.id));
  // During objective work.
  const fuse = FARM_MAP.round.objectives[0]!;
  await tp(S4, fuse.stand);
  await S4.hold(30);
  await S4.tick(0, 0);
  await S4.settle(4);
  await sleep(250);
  const progress = S4.room.state.objectives.at(0)!.progress;
  const back2 = await reconnect(S4, S1);
  await sleep(300);
  check("reconnect during objective work: the channel stops, the station keeps its progress, the client gets it back", back2 && S4.server.action === "" && Math.abs(S4.room.state.objectives.at(0)!.progress - progress) < 0.05 && progress > 0.1, `${(progress * 100).toFixed(0)}% -> ${((S4.room.state.objectives.at(0)?.progress ?? -1) * 100).toFixed(0)}%, back ${back2}, action "${S4.server.action}"`);
  // After doors and lights changed.
  const fi = ix.doors.findIndex((d) => d.id === "house_front");
  const fc = doorCenter(ix.doors[fi]!);
  await tp(S4, [fc[0], fc[1], fc[2] - 1.1]);
  await press(S4, Button.Interact, Math.PI);
  const sw = ix.switches.find((s) => s.group === "barn")!;
  await tp(S4, sw.stand);
  await press(S4, Button.Interact);
  await waitFor(() => S1.room.state.doors.at(fi)?.open === false && S1.room.state.lights.at(ix.lightGroups.indexOf("barn"))?.on === false, 2000);
  const back3 = await reconnect(S3, S1);
  check("reconnect after environmental changes: the door is closed and the barn lights off for the returning client too", back3 && S3.room.state.doors.at(fi)?.open === false && S3.room.state.lights.at(ix.lightGroups.indexOf("barn"))?.on === false,
    `back ${back3}, door open ${S3.room.state.doors.at(fi)?.open} (S1 ${S1.room.state.doors.at(fi)?.open}), barn lights ${S3.room.state.lights.at(ix.lightGroups.indexOf("barn"))?.on} (S1 ${S1.room.state.lights.at(ix.lightGroups.indexOf("barn"))?.on})`);
  // While captured.
  const back4 = await reconnect(S2, S1);
  check("reconnect while captured: still captured, sees their team in full", back4 && S2.server.status === "captured" && S2.seen(S1.id)!.hasTeam && S2.seen(S1.id)!.hasBody);

  section("Late-joining spectator");
  await S5.room.leave(true); // frees a slot (and takes S5's decoy with it)
  const spectator = new NetBot("Spec", (await new Client(URL).joinById(host.roomId, { name: "Spec" })) as R);
  await spectator.init();
  record(spectator);
  const bg3 = idle([H, S1, S3, S4, spectator]);
  await sleep(1500);
  await bg3.stop();
  const sp = history.get(spectator)!.at(-1)!;
  check("the spectator is a spectator and receives the hunter's body (they watch the hunt)", spectator.server.role === "spectator" && sp.bodies.has(H.id));
  check("the spectator receives no team details but their own", [...sp.teams.keys()].every((k) => k === spectator.id));
  check("the spectator never receives a disguised survivor's body", !sp.bodies.has(S1.id));
  check("the spectator is in sync with the world: doors, lights, objectives", spectator.room.state.doors.at(fi)?.open === false && spectator.room.state.lights.at(ix.lightGroups.indexOf("barn"))?.on === false && Math.abs(spectator.room.state.objectives.at(0)!.progress - S1.room.state.objectives.at(0)!.progress) < 0.02);

  section("The whole history: every patch every client decoded");
  const hRecs = history.get(H)!.filter((r) => r.phase === "active" || r.phase === "preparation");
  const truthProp = (id: string, tick: number) => {
    const arr = propAt.get(id) ?? [];
    let best: [number, number] | undefined;
    for (const e of arr) if (e[0] <= tick) best = e;
    return best?.[1] ?? NO_PROP;
  };
  let teamLeak = 0, bodyLeak = 0, downedLeak = 0;
  for (const r of hRecs) {
    for (const s of survivors) {
      if (r.teams.has(s.id)) teamLeak++;
      const b = r.bodies.get(s.id);
      // A body the hunter holds must be human form, and agree with the truth (a tick of slack for patch timing).
      if (b && (b.prop !== NO_PROP || (truthProp(s.id, r.tick) !== NO_PROP && truthProp(s.id, r.tick - 4) !== NO_PROP))) bodyLeak++;
    }
    if (r.publicStatus.includes("downed")) downedLeak++;
  }
  check(`hunter, ${hRecs.length} patches: never a survivor's team details`, teamLeak === 0, `${teamLeak} leaks`);
  check("hunter: never a disguised survivor's body (position or prop id)", bodyLeak === 0, `${bodyLeak} leaks`);
  check("hunter: never 'downed' anywhere in public state", downedLeak === 0);
  const allRecs = [...history.values()].flat();
  check("no client ever received an owner on any prop (prop fields are the resting pose and its door flags only)", allRecs.every((r) => r.propKeys.length === 0 || r.propKeys.join() === "flags,x,y,yaw,z"), allRecs.find((r) => r.propKeys.length)?.propKeys.join());
  const entityShapes = new Set(allRecs.flatMap((r) => [...r.entities.values()]));
  check("copies and decoys are one indistinguishable entity type (type, pose, tilt, prop flags; nothing else)", entityShapes.size === 1 && [...entityShapes][0] === "flags,heading,tiltX,tiltZ,type,x,y,z", [...entityShapes].join(" | "));
  const entityKeys = new Set(allRecs.flatMap((r) => [...r.entities.keys()]));
  check("entity keys are random, never a session id", [...entityKeys].every((k) => k.length >= 6 && !all.some((b) => b.id === k)), `${entityKeys.size} keys`);
  const survivorEntityLeak = [S1, S3, S4].flatMap((s) => history.get(s)!).filter((r) => r.phase === "active" && r.entities.size > 1).length;
  check("survivors never receive their teammates' copies as entities (only decoys: at most one was ever out)", survivorEntityLeak === 0);
  check("private messages: only the hunter ever received scan or camp messages; nobody but the victim a 'hurt'",
    survivors.every((s) => s.received.every((m) => m.type !== "scan" && m.type !== "camp")) && !H.received.some((m) => m.type === "hurt") && !S1.received.some((m) => m.type === "hurt"));
  check("private messages: only the hunter ever received a target's health ('hit')", all.every((b) => b === H || !b.received.some((m) => m.type === "hit")) && !spectator.received.some((m) => m.type === "hit"));
  // A survivor is downed while the spectator watches: team-only events must not reach the spectator.
  const evBefore = spectator.events.length;
  await tp(S4, [-6, 0, -12]);
  await disguise(S4, "drum", [-6.5, 3]);
  for (let i = 0; i < 9 && S4.server.status === "active"; i++) {
    await tp(H, [S4.server.x, 0, S4.server.z + 1.6]);
    const a = H.aimAtPlayer(S4.id);
    await H.swing(a.yaw, a.pitch);
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
  await waitFor(() => S4.server.status === "downed", 2000);
  await sleep(400);
  const teamOnly = new Set(["downed", "got_up", "scanned", "rigged", "decoy_gone", "cage_guarded", "cage_unguarded", "gate_guarded", "gate_unguarded"]);
  check("the spectator and the hunter never receive team-only events (e.g. 'X is down')", S1.events.some((e) => e.kind === "downed" && e.who === S4.id) &&
    !spectator.events.slice(evBefore).some((e) => teamOnly.has(e.kind)) && !H.events.some((e) => teamOnly.has(e.kind)));
  for (const b of [H, S1, S2, S3, S4, spectator]) if (b.room.connection.isOpen) await b.room.leave(true);
  await laterFeatures(URL);
} finally {
  for (const s of servers) s.kill("SIGTERM");
}

console.log(failures === 0 ? "\nAll security checks passed." : `\n${failures} security check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
