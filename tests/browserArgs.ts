/**
 * Chromium flags for the browser tests. By default the headless browser renders
 * on the real GPU via Vulkan (verified on an Intel Alder Lake iGPU). Set GPU=0 to
 * fall back to SwiftShader software rendering, which is far slower and
 * CPU-bound when several players render at once. GPU=intel uses Direct3D 11, which on a
 * Windows laptop with two GPUs renders on the integrated one (what the performance budgets are for).
 */
export const BROWSER_ARGS =
  process.env.GPU === "0"
    ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
    : process.env.GPU === "intel"
    ? ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"]
    : ["--use-angle=vulkan", "--enable-features=Vulkan", "--enable-gpu", "--ignore-gpu-blocklist"];
