/** Loads the model bundles in Node through the game's own loader (modelLibrary.ts), reading the files instead of the network. */
import { readFileSync } from "node:fs";
import { loadModels, modelGeometry } from "../../client/src/assets/modelLibrary.js";

const g = globalThis as unknown as Record<string, unknown>;
g.window ??= globalThis;
g.self ??= globalThis;
g.ProgressEvent ??= class extends Event {};
const HOST = "http://files/";
const online = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  return url.startsWith(HOST) ? new Response(readFileSync(`client/public/assets/${url.slice(HOST.length)}`)) : online(input, init);
};
await loadModels(HOST);

export { modelGeometry };
