import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, defaultClientConditions, type Plugin } from "vite";

/**
 * Gzips the model bundles in the build (8.3 MB -> 2.9 MB): static hosts rarely compress .glb files.
 * modelLibrary.ts unpacks them. The two kit exports are loaded by AssetLoader and stay as they are.
 */
const gzipModels = (): Plugin => {
  let assets = "";
  return {
    name: "niddynight-gzip-models",
    apply: "build",
    configResolved(c) { assets = join(c.root, c.build.outDir, "assets"); },
    closeBundle() {
      for (const f of readdirSync(assets, { recursive: true, encoding: "utf8" })) {
        if (!f.endsWith(".glb") || /windpump|weathervane/.test(f)) continue;
        const raw = readFileSync(join(assets, f));
        if (raw.readUInt32LE(0) === 0x46546c67) writeFileSync(join(assets, f), gzipSync(raw, { level: 9 }));
      }
    },
  };
};

export default defineConfig({
  plugins: [gzipModels()],
  // `source` makes @niddynight/shared resolve to its TypeScript sources, so
  // shared code hot-reloads in dev and is bundled directly in production builds.
  resolve: { conditions: ["source", ...defaultClientConditions] },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: {
    target: "es2022",
    sourcemap: true,
    // rapier3d-compat inlines its WASM as base64: ~4.3 MB raw / ~1.6 MB gzipped.
    // Expected for now; see README "Known limitations".
    chunkSizeWarningLimit: 4500,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
          rapier: ["@dimforge/rapier3d-compat"],
          colyseus: ["@colyseus/sdk"],
        },
      },
    },
  },
});
