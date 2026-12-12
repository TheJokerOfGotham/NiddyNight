/**
 * Headless multiplayer integration test against a running server.
 *   npm run dev:server        (or npm run start:server)
 *   npm run test:net
 *
 * Uses the real Colyseus SDK, so it exercises the same protocol as the browser client.
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn } from "node:child_process";
import {
  Button,
  ClientMessage,
  MAX_PLAYERS,
  RECONNECT_GRACE_SECONDS,
  ROOM_NAME,
  isValidRoomCode,
  type InputFrame,
  type NetRoomState,
} from "@niddynight/shared";

const ENDPOINT = process.env.SERVER_URL ?? "ws://localhost:2567";
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean, timeoutMs: number): Promise<boolean> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(20);
  }
  return pred();
}
type R = Room<any, NetRoomState>;
const players = (r: R) => r.state.players;

async function main() {
  const client = new Client(ENDPOINT);

  // --- Test 1: room creation + code ---
  const host = (await client.create(ROOM_NAME, { name: "Host" })) as R;
  const code = host.roomId;
  check("room created with valid code", isValidRoomCode(code), `code=${code}`);
  await waitFor(() => players(host)?.size === 1, 2000);
  check("host sees self in state", players(host).get(host.sessionId)?.name === "Host");

  // --- Test 2 & 6: fill to six, unique identities, seventh rejected ---
  const rooms: R[] = [host];
  for (let i = 2; i <= MAX_PLAYERS; i++) {
    rooms.push((await new Client(ENDPOINT).joinById(code, { name: `P${i}` })) as R);
  }
  const allSee6 = await waitFor(() => rooms.every((r) => players(r)?.size === MAX_PLAYERS), 3000);
  check(`all ${MAX_PLAYERS} clients see ${MAX_PLAYERS} players`, allSee6, rooms.map((r) => players(r)?.size).join(","));
  const ids = new Set(rooms.map((r) => r.sessionId));
  check("session ids unique", ids.size === MAX_PLAYERS);
  const colors = new Set<number>();
  players(host).forEach((p) => colors.add(p.colorIndex));
  check("colours unique", colors.size === MAX_PLAYERS, [...colors].join(","));

  let seventhError = "";
  try {
    const r = await new Client(ENDPOINT).joinById(code, { name: "Seventh" });
    await r.leave();
  } catch (e) {
    seventhError = e instanceof Error ? e.message : String(e);
  }
  check("seventh player rejected", seventhError !== "", `error="${seventhError}"`);
  await sleep(200);
  check("room still has six after rejection", players(host).size === MAX_PLAYERS);

  // --- Bad code ---
  let badCodeError = "";
  try {
    await new Client(ENDPOINT).joinById("ZZZZZ", { name: "Lost" });
  } catch (e) {
    badCodeError = e instanceof Error ? e.message : String(e);
  }
  check("unknown room code rejected", badCodeError !== "", `error="${badCodeError}"`);

  // --- Test 3: server-simulated movement from inputs ---
  const mover = rooms[1]!;
  const me = () => players(host).get(mover.sessionId)!;
  const start = { x: me().x, z: me().z };
  let seq = 0;
  // 1 s of "forward" (yaw PI => +Z) at 30 msgs/s, 2 frames each.
  for (let i = 0; i < 30; i++) {
    const frames: InputFrame[] = [
      [++seq, Button.Forward, Math.PI, 0],
      [++seq, Button.Forward, Math.PI, 0],
    ];
    mover.send(ClientMessage.Input, frames);
    await sleep(1000 / 30);
  }
  await waitFor(() => me().ack === seq, 2000);
  const dz = me().z - start.z;
  check("movement simulated by server", dz > 3 && dz < 5, `dz=${dz.toFixed(2)} m for 60 walk ticks, ack=${me().ack}`);
  check("other clients see the move", Math.abs(players(rooms[3]!).get(mover.sessionId)!.z - me().z) < 0.5);

  // Speed hack: 120 frames in 4 messages instantly must NOT move ~4x faster.
  const before = me().z;
  for (let m = 0; m < 15; m++) {
    const frames: InputFrame[] = [];
    for (let k = 0; k < 8; k++) frames.push([++seq, Button.Forward | Button.Sprint, Math.PI, 0]);
    mover.send(ClientMessage.Input, frames);
  }
  await sleep(300);
  const burstDz = me().z - before;
  // 300 ms of real time at 7.5 m/s ≈ 2.25 m; allow budget headroom, but far below 120 ticks (15 m).
  check("input flood is rate-limited", burstDz < 4, `moved ${burstDz.toFixed(2)} m in 300 ms after 120 queued frames`);
  await sleep(800);

  // Validation: malformed + replayed (old seq) frames are ignored.
  const pos = { x: me().x, z: me().z };
  mover.send(ClientMessage.Input, [[1, Button.Forward, 0, 0]]); // old seq (duplicate)
  mover.send(ClientMessage.Input, [[++seq, 9999, 0, 0]]); // invalid button bits
  mover.send(ClientMessage.Input, [["x", 1, 0, 0]]); // bad type
  mover.send(ClientMessage.Input, { teleport: [0, 50, 0] }); // not an input array
  await sleep(400);
  const drift = Math.hypot(me().x - pos.x, me().z - pos.z);
  check("invalid/duplicate inputs ignored", drift < 0.05, `drift=${drift.toFixed(3)}`);
  check("player still connected after bad input", me().connected === true);

  // Jump: y rises above standing height then returns.
  const standY = me().y;
  let maxY = standY;
  for (let i = 0; i < 30; i++) {
    mover.send(ClientMessage.Input, [
      [++seq, i === 0 ? Button.Jump : 0, Math.PI, 0],
      [++seq, 0, Math.PI, 0],
    ]);
    await sleep(1000 / 30);
    maxY = Math.max(maxY, me().y);
  }
  await sleep(300);
  check("jump visible to others", maxY - standY > 0.6, `apex +${(maxY - standY).toFixed(2)} m`);
  check("landed after jump", Math.abs(me().y - standY) < 0.05 && me().grounded);

  // --- Test 5a: consented leave removes immediately ---
  const leaver = rooms.pop()!;
  const leaverId = leaver.sessionId;
  await leaver.leave(true);
  const goneFast = await waitFor(() => !players(host).get(leaverId), 1500);
  check("consented leave removes player immediately", goneFast);

  // Room should accept a new player again now there is a free slot.
  const late = (await new Client(ENDPOINT).joinById(code, { name: "Late" })) as R;
  rooms.push(late);
  check("free slot can be re-filled", await waitFor(() => players(host).size === MAX_PLAYERS, 2000));
  await late.leave(true);
  rooms.pop();

  // --- Test 5b: abrupt disconnect (process killed, no close frame) ---
  const child = spawn(process.execPath, ["--import", "tsx", "tests/net-child.ts", ENDPOINT, code], { stdio: ["ignore", "pipe", "inherit"] });
  const childId: string = await new Promise((resolve, reject) => {
    child.stdout.on("data", (d: Buffer) => resolve(d.toString().trim()));
    child.on("exit", () => reject(new Error("child exited early")));
  });
  await waitFor(() => !!players(host).get(childId), 2000);
  check("abrupt-disconnect client joined", !!players(host).get(childId));
  child.kill("SIGKILL");
  const markedDisconnected = await waitFor(() => players(host).get(childId)?.connected === false, 12000);
  check("killed client marked disconnected", markedDisconnected);
  const removed = await waitFor(() => !players(host).get(childId), (RECONNECT_GRACE_SECONDS + 3) * 1000);
  check("killed client removed after grace period", removed);
  check("room still operational", players(host).size === rooms.length && host.connection.isOpen);

  for (const r of rooms) await r.leave(true);
  console.log(failures === 0 ? "\nAll network checks passed." : `\n${failures} network check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
