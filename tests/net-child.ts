// Helper for net-integration: joins a room, prints its session id, then waits to be SIGKILLed.
import { Client } from "@colyseus/sdk";
const [endpoint, code] = process.argv.slice(2);
const room = await new Client(endpoint).joinById(code!, { name: "Doomed" });
process.stdout.write(room.sessionId + "\n");
setInterval(() => {}, 1000);
