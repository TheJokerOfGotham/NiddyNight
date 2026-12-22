# Asset improvement plan

Priorities for the visual overhaul, by how often a player sees the thing and how weak it was
([ASSET_INVENTORY.md](ASSET_INVENTORY.md)). Results are in [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md).

| Priority | Work | Made with |
|---|---|---|
| 1 | All 44 props, since players stare at them and hide as them | Blender bundles `props-house`, `props-yard` |
| 1 | Paths, ground, pines, orchard trees, grass | `ground.ts`, `decor.ts`, Blender bundle `nature` |
| 1 | Building edges, trim, contact shading; the repeating wallpaper stain | `staticGeometry.ts`, `detailTextures.ts` |
| 2 | Fixed furniture and doors | Blender bundle `interior` |
| 2 | Tractors, pickup, stations, cages, gates | Blender bundle `machinery` |
| 2 | Survivor, hunter, dog, horses, cows | `CharacterRig.ts` and the animal views, Blender where it helps |
| 3 | Sky, light and per-preset quality (High spends more) | `Environment.ts`, `PostFX.ts`, `quality.ts` |

Not in scope: collision, balance, networking, the interface, sounds.
