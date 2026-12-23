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

## After the graphics overhaul (branch `graphics-polish`, December 2026)

What changed: [GRAPHICS_OVERHAUL_REPORT.md](GRAPHICS_OVERHAUL_REPORT.md).

| Scene | Low, Intel UHD: avg / p95 ms | Medium, Intel UHD: avg / p95 ms | High, RTX 3050: avg / p95 ms | Draw calls L / M / H | Triangles L / M / H (k) |
|---|---|---|---|---|---|
| whole farm (overview) | 8.14 / 9.48 | 12.09 / 13.52 | 4.36 / 5.66 | 74 / 76 / 106 | 448 / 602 / 846 |
| cornfield path | 6.52 / 8.04 | 10.64 / 11.62 | 3.19 / 4.16 | 43 / 45 / 69 | 315 / 449 / 668 |
| farmhouse interior (living room) | 6.34 / 7.16 | 10.86 / 11.70 | 3.86 / 4.86 | 26 / 28 / 62 | 191 / 305 / 514 |
| barn interior | 5.71 / 6.84 | 9.78 / 10.84 | 3.37 / 4.80 | 49 / 51 / 86 | 335 / 477 / 735 |
| M8 orchard lane | 4.59 / 5.52 | 8.88 / 9.96 | 2.72 / 3.72 | 38 / 40 / 68 | 216 / 326 / 548 |
| M8 north cornfield clearing | 5.86 / 6.62 | 10.03 / 11.02 | 3.06 / 3.88 | 29 / 31 / 56 | 212 / 308 / 487 |
| M8 stable interior | 4.89 / 5.72 | 8.95 / 9.70 | 3.19 / 4.16 | 27 / 29 / 57 | 163 / 263 / 468 |
| M8 pasture overview | 5.90 / 7.00 | 10.02 / 11.30 | 3.37 / 4.52 | 54 / 56 / 90 | 318 / 455 / 680 |
| M8 whole map (overview) | 7.26 / 8.84 | 11.46 / 12.86 | 4.04 / 5.32 | 74 / 76 / 94 | 449 / 604 / 824 |
| 6-player round (hunter view, 5 moving, 3 disguised) | 6.75 / 7.96 | 11.13 / 12.50 | 3.58 / 5.18 | 68 / 69 / 110 | 376 / 540 / 834 |
| 6-player round + every effect at once | 7.32 / 8.52 | 11.83 / 13.02 | 3.72 / 5.14 | 71 / 72 / 116 | 370 / 536 / 829 |

Mean of all scenes, against `master` `bc7b5a4` measured the same way: Low 6.33 to 6.30 ms, Medium 10.20 to 10.52 ms (+3%),
High 3.15 to 3.50 ms (+11%). Worst p95: 9.5, 13.5 and 5.7 ms, all under 16.7. Not measured on an i3.

## After the character overhaul (December 2026)

People and animals as single skins: [CHARACTER_ANIMATION_OVERHAUL_REPORT.md](CHARACTER_ANIMATION_OVERHAUL_REPORT.md).

| Scene | Low, Intel UHD: avg / p95 ms | Medium, Intel UHD: avg / p95 ms | High, RTX 3050: avg / p95 ms | Draw calls L / M / H | Triangles L / M / H (k) |
|---|---|---|---|---|---|
| whole farm (overview) | 8.04 / 9.26 | 12.34 / 13.58 | 4.43 / 5.80 | 69 / 71 / 101 | 453 / 621 / 892 |
| cornfield path | 6.39 / 7.36 | 10.75 / 11.54 | 3.23 / 4.10 | 42 / 44 / 68 | 317 / 457 / 687 |
| farmhouse interior (living room) | 6.31 / 7.04 | 10.80 / 11.58 | 3.90 / 4.74 | 26 / 28 / 62 | 191 / 305 / 514 |
| barn interior | 5.70 / 6.78 | 10.06 / 11.16 | 3.40 / 4.60 | 44 / 46 / 91 | 341 / 496 / 932 |
| M8 orchard lane | 4.58 / 5.46 | 9.08 / 10.00 | 2.75 / 3.70 | 36 / 38 / 66 | 219 / 337 / 603 |
| M8 north cornfield clearing | 5.78 / 6.48 | 10.04 / 10.76 | 3.04 / 3.88 | 29 / 31 / 56 | 212 / 308 / 487 |
| M8 stable interior | 4.86 / 5.66 | 8.89 / 9.70 | 3.21 / 4.16 | 27 / 29 / 57 | 163 / 263 / 469 |
| M8 pasture overview | 5.93 / 6.96 | 10.23 / 11.36 | 3.39 / 4.56 | 49 / 51 / 85 | 324 / 474 / 726 |
| M8 whole map (overview) | 7.23 / 8.58 | 11.72 / 13.00 | 4.14 / 5.42 | 69 / 71 / 89 | 455 / 623 / 870 |
| 6-player round (hunter view, 5 moving, 3 disguised) | 7.09 / 8.54 | 11.94 / 13.28 | 3.69 / 5.20 | 61 / 63 / 104 | 392 / 589 / 998 |
| 6-player round + every effect at once | 7.31 / 8.56 | 12.05 / 13.58 | 3.78 / 5.26 | 65 / 68 / 110 | 386 / 575 / 961 |

Mean of all scenes, against `master` `c1b0ca2` measured just before: Low 6.25 to 6.29 ms (+0.7%), Medium 10.55 to 10.72 ms (+1.6%),
High 3.48 to 3.54 ms (+1.6%). Worst p95: 9.3, 13.6 and 5.8 ms, all under 16.7. Not measured on an i3.
