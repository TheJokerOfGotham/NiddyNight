import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import { initPhysics, ROOM_NAME } from "@niddynight/shared";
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
    }),
    greet: false,
  });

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
