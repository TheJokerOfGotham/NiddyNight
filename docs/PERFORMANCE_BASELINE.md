# Performance: before and after the visual overhaul

Measured with `npm run test:perf-m7` at 1920x1080 on one laptop (i5-12450H, Intel UHD, RTX 3050 Laptop).
Average is pipelined frame cost; p95 is a deliberately pessimistic GPU-synced figure. 16.7 ms is 60 fps.
Targets: [ASSET_PIPELINE.md](ASSET_PIPELINE.md#performance-targets).

## Before (master `06b661a`)

| Scene | Low, Intel UHD: avg / p95 ms | Medium, Intel UHD: avg / p95 ms | High, RTX 3050: avg / p95 ms | Draw calls L / M / H | Triangles L / M / H (k) |
|---|---|---|---|---|---|
| whole farm (overview) | 6.07 / 7.32 | 10.48 / 11.56 | 1.55 / 2.40 | 56 / 57 / 70 | 221 / 268 / 307 |
| cornfield path | 5.53 / 6.56 | 9.42 / 10.14 | 1.50 / 2.20 | 28 / 29 / 42 | 198 / 246 / 285 |
| farmhouse interior (living room) | 5.96 / 6.62 | 10.79 / 11.58 | 1.70 / 2.32 | 14 / 15 / 28 | 125 / 172 / 212 |
| barn interior | 5.21 / 6.04 | 9.59 / 10.72 | 1.49 / 2.18 | 38 / 39 / 52 | 143 / 190 / 229 |
| M8 orchard lane | 3.80 / 4.52 | 7.94 / 9.28 | 1.17 / 1.80 | 26 / 27 / 40 | 154 / 202 / 241 |
| M8 north cornfield clearing | 5.43 / 6.04 | 9.31 / 10.22 | 1.48 / 2.06 | 18 / 19 / 32 | 178 / 225 / 264 |
| M8 stable interior | 4.68 / 5.52 | 9.09 / 10.02 | 1.41 / 2.04 | 16 / 17 / 30 | 127 / 175 / 214 |
| M8 pasture overview | 4.59 / 5.48 | 8.92 / 11.40 | 1.37 / 2.08 | 41 / 42 / 55 | 167 / 214 / 254 |
| M8 whole map (overview) | 5.23 / 6.26 | 9.24 / 10.58 | 1.37 / 2.22 | 56 / 57 / 70 | 221 / 268 / 308 |
| 6-player round (hunter view, 5 moving, 3 disguised) | 6.61 / 8.30 | 11.10 / 13.30 | 1.77 / 3.16 | 58 / 59 / 72 | 203 / 252 / 293 |
| 6-player round + every effect at once | 8.07 / 10.58 | 13.75 / 15.52 | 1.75 / 3.18 | 58 / 61 / 72 | 203 / 253 / 293 |

## After (branch `asset-update`, December 2026)

| Scene | Low, Intel UHD: avg / p95 ms | Medium, Intel UHD: avg / p95 ms | High, RTX 3050: avg / p95 ms | Draw calls L / M / H | Triangles L / M / H (k) |
|---|---|---|---|---|---|
| whole farm (overview) | 7.70 / 9.02 | 11.78 / 13.18 | 3.78 / 4.88 | 72 / 73 / 103 | 420 / 545 / 726 |
| cornfield path | 6.04 / 6.84 | 10.10 / 12.74 | 2.83 / 3.68 | 41 / 42 / 60 | 294 / 400 / 553 |
| farmhouse interior (living room) | 6.33 / 7.10 | 10.59 / 11.40 | 3.77 / 5.22 | 24 / 25 / 54 | 172 / 262 / 417 |
| barn interior | 5.75 / 6.76 | 10.63 / 12.62 | 3.12 / 4.22 | 47 / 48 / 78 | 310 / 432 / 625 |
| M8 orchard lane | 4.56 / 5.48 | 9.16 / 10.36 | 2.48 / 3.36 | 36 / 37 / 58 | 203 / 290 / 444 |
| M8 north cornfield clearing | 5.52 / 6.26 | 9.62 / 10.56 | 2.77 / 3.54 | 27 / 28 / 46 | 202 / 273 / 394 |
| M8 stable interior | 5.12 / 5.82 | 9.23 / 10.16 | 2.99 / 3.88 | 25 / 26 / 45 | 153 / 235 / 376 |
| M8 pasture overview | 5.62 / 6.62 | 9.71 / 11.04 | 2.96 / 3.96 | 52 / 53 / 82 | 298 / 405 / 561 |
| M8 whole map (overview) | 6.91 / 8.26 | 10.73 / 12.64 | 3.49 / 4.48 | 72 / 73 / 91 | 422 / 547 / 704 |
| 6-player round (hunter view, 5 moving, 3 disguised) | 6.56 / 7.66 | 10.89 / 13.60 | 3.07 / 4.26 | 66 / 66 / 100 | 348 / 482 / 703 |
| 6-player round + every effect at once | 7.49 / 8.60 | 11.69 / 12.88 | 3.20 / 4.38 | 69 / 68 / 103 | 341 / 474 / 694 |

Mean of all scenes: Low 5.6 to 6.1 ms, Medium 10.0 to 10.4 ms, High 1.5 to 3.1 ms.
Worst p95: 9.0, 13.6 and 5.2 ms, all under 16.7. Not measured on an i3.
