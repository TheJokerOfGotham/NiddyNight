/**
 * Six players explore the farm together on a real server.
 *   npm run dev:server
 *   npm run test:explore            (SERVER_URL=ws://localhost:2567 by default)
 *
 * Six SDK clients join one room. Each behaves like the real game client
 * (tests/support/netBot.ts): it predicts its own movement locally with the
 * shared movement code, reconciles against the server's acknowledged state,
 * sends its inputs (2 frames per message, ~30 msg/s), and steers by its
 * predicted position. The farm's props are solid for everyone, as in the game. Each bot walks a
 * different route through the map at the same time. At every floor checkpoint
 * (stairs, attic, cellar, loft) the bot stops, keeps sending idle input until the
 * server has acknowledged everything, then checks the SERVER's authoritative
 * position: on the expected floor, and equal to the bot's own prediction.
 */
import { Client, type Room } from "@colyseus/sdk";
import { MAX_PLAYERS, ROOM_NAME, initPhysics, type NetRoomState } from "@niddynight/shared";
import { ROUTES } from "./routes.js";
import { NetBot, seenIn, sleep, type Waypoint } from "./support/netBot.js";

const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
await initPhysics();

const route = (prefix: string) => ROUTES.find((r) => r.name.startsWith(prefix))!.points;
const cellarAtoC = route("Root cellar: yard stairwell A");
/** Six itineraries, each starting from the spawn ring. */
const PLANS: Array<{ name: string; points: Waypoint[] }> = [
  { name: "farmhouse rooms + attic", points: [...route("Farmhouse: porch"), [-9.0, 11.7], ...route("Farmhouse: hallway stairs")] },
  { name: "barn + hayloft", points: route("Barn:") },
  // Milestone 8: on through the orchard (its route reversed joins the silo route at the shed).
  { name: "silo yard -> orchard", points: [[4, -18], [9.5, -18.5], ...route("Silo yard:").slice(0, 5), ...[...route("Orchard")].reverse()] },
  { name: "cellar A -> kitchen (C) -> A", points: [[-20, -1], [-28.5, -1], [-28.5, 11.2], [-27.5, 11.2, 0], ...cellarAtoC, ...[...cellarAtoC].reverse().slice(1)] },
  { name: "cellar A -> B -> cornfield", points: [[-20, -1], [-28.5, -1], [-28.5, 6], [-30.25, 6], [-30.25, 4.6, 0], [-30.25, -2.2], [-30.25, -5.5, -2.8], ...route("Root cellar: room 1"), ...route("Cornfield")] },
  // Milestone 8: south of the barn's pen to the stable, pasture, east gate and machine shed.
  { name: "pasture + stable", points: [[3, 12], [27, 12], [28, 2], ...route("Pasture")] },
];

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

const host = (await new Client(SERVER_URL).create(ROOM_NAME, { name: "Explorer1" })) as Room<any, NetRoomState>;
const rooms = [host];
for (let i = 2; i <= MAX_PLAYERS; i++) rooms.push((await new Client(SERVER_URL).joinById(host.roomId, { name: `Explorer${i}` })) as Room<any, NetRoomState>);
const bots = rooms.map((r, i) => new NetBot(PLANS[i]!.name, r));
await Promise.all(bots.map((b) => b.init()));
check(`${MAX_PLAYERS} explorers joined room ${host.roomId}`, host.state.players.size === MAX_PLAYERS);

const t0 = Date.now();
const results = await Promise.all(bots.map((b, i) => b.walk(PLANS[i]!.points).then((err) => ({ b, err, s: (Date.now() - t0) / 1000 }))));
for (const { b, err, s } of results) {
  check(`Explorer "${b.name}"`, err === null, err ?? `${b.checkpoints} floor checkpoints confirmed by server, ${s.toFixed(0)} s; prediction corrections >1 mm: ${b.corrections} (largest ${(b.maxCorrection * 100).toFixed(1)} cm)`);
}

// Everyone sees everyone else's final position.
await sleep(300);
let maxView = 0;
for (const viewer of rooms) {
  viewer.state.players.forEach((_, id) => {
    // Lobby (no round): everyone receives everyone's body.
    const p = seenIn(viewer, id)!;
    const truth = seenIn(rooms.find((r) => r.sessionId === id)!, id)!;
    maxView = Math.max(maxView, Math.hypot(p.x - truth.x, p.y - truth.y, p.z - truth.z));
  });
}
check("all 6 clients see the same positions for everyone", maxView < 0.05, `max difference ${(maxView * 1000).toFixed(1)} mm`);
check("all explorers still connected", [...Array(MAX_PLAYERS)].every((_, i) => host.state.players.get(rooms[i]!.sessionId)?.connected === true));

for (const r of rooms) await r.leave(true);
console.log(failures === 0 ? "\nAll exploration checks passed." : `\n${failures} exploration check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
