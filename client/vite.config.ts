import { defineConfig, defaultClientConditions } from "vite";

export default defineConfig({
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
