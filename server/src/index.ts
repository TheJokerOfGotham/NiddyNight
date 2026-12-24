import { Server, matchMaker } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { initPhysics, ROOM_NAME, VOICE } from "@niddynight/shared";
import { config } from "./config.js";
import { NiddyRoom } from "./rooms/NiddyRoom.js";

async function main(): Promise<void> {
  // Rapier's WASM must be loaded before any room builds a physics world.
  await initPhysics();

  const server = new Server({
    transport: new WebSocketTransport({
      // Detect dead sockets (closed laptop lid, yanked cable) in ~6-9 s.
      pingInterval: 3000,
      pingMaxRetries: 2,
      // Largest client message: a WebRTC voice offer/answer (VOICE.maxSdp characters) plus framing. The transport's
      // 4 KB default is below a typical browser SDP; everything else stays tiny and is validated per message.
      maxPayload: VOICE.maxSdp + 4 * 1024,
    }),
    greet: false,
  });

  // "No such room" as a 404 instead of Colyseus's own 522: Cloudflare (in front of the host) takes 52x for
  // an unreachable server and replaces the answer, so a mistyped code looked like a dead server.
  matchMaker.controller.standardHttpStatus = true;

  server.define(ROOM_NAME, NiddyRoom);

  if (config.simulatedLatencyMs > 0) {
    server.simulateLatency(config.simulatedLatencyMs);
    console.log(`Simulating ${config.simulatedLatencyMs} ms latency`);
  }

  await server.listen(config.port, config.host);
  console.log(`NiddyNight server listening on ws://${config.host}:${config.port}`);
}

main().catch((err: unknown) => {
  console.error("Fatal server error:", err);
  process.exit(1);
});
