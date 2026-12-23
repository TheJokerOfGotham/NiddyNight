# Asset inventory

What is drawn, where it comes from and what state it was in before the visual overhaul (December 2026).
"Verdict" is the art review of the old look; the plan is [ASSET_IMPROVEMENT_PLAN.md](ASSET_IMPROVEMENT_PLAN.md).

| Group | Source | How it is drawn | Verdict on the old look |
|---|---|---|---|
| Buildings (farmhouse, barn, stable, sheds, dairy, coop, silos, water tower) | `shared/src/map/farm/*.ts` | One merged map mesh | Good massing; razor edges, bare walls, no trim round openings, no contact shading |
| Ground and paths | `client/src/world/ground.ts` | In the map mesh | Paths are jagged 2 m triangles; flat colour steps |
| Fixed furniture (about 30 kits, 111 placed) | `shared/src/map/furniture.ts` | In the map mesh | Placeholders: bath, toilet, sink, fridge, wardrobe and dresser are plain boxes |
| Props (44 types, moving parts on 7) | `shared/src/props/catalog.ts`, kits in `furniture.ts` | One batch (`PropView`) | Readable, primitive; box and cylinder assemblies |
| Doors | `client/src/world/DoorView.ts` | One instanced mesh | Blank slabs |
| Tractor, pickup, parked tractors | `furniture.ts`, `TractorView`, `TruckView` | One mesh each / map mesh | Recognisable, blocky |
| Round sites (stations, cages, gates) | `shared/src/map/farm/objectives.ts`, `RoundView` | Map mesh + lamps | Functional; cages are good, stations and gates plain |
| Pines, dead trees, grass, weeds, fence grass, corn | `client/src/world/decor.ts` | Instanced | Pines are stacked cones; grass sparse; corn is the strongest |
| Orchard trees | `shared/src/map/farm/orchard.ts` | Map mesh | Look like lampshades |
| Survivor and hunter | `client/src/player/CharacterRig.ts` | One skinned mesh each | Good design and animation, all boxes. Rebuilt twice since; now see [CHARACTER_ANIMATION_OVERHAUL_REPORT](CHARACTER_ANIMATION_OVERHAUL_REPORT.md) |
| Dog, horses, cows | `DogView`, `HorseView`, `CowView` | One skinned mesh each | Boxy, readable. Rebuilt since, same report |
| Wind pump, weather vane | `client/src/assets/kits.ts` | GLB with fallback | Fine in silhouette |
| Sky, moon, stars, moving clouds, fog, ground mist, rain | `sky.ts`, `heightFog.ts`, `Mist.ts`, `Rain.ts`, `weather.ts` | Shader dome (two baked cube maps) and points | Strong mood; clouds close up when it rains |
| Surface patterns (16) | `client/src/render/detailTextures.ts` | One texture array | Good; the wallpaper stain visibly repeats |
| Lamps and lighting | `LightView`, `farmMap.ts` | Up to 6 / 8 / 10 point lights | Best part of the old look |

Shared cost facts: the map is one draw call, every prop another, so models added as skins cost triangles only.
