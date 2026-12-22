# Asset pipeline

How a modelled asset gets from Blender into the game. The look is in [ART_DIRECTION.md](ART_DIRECTION.md);
origins and licences are in [ASSETS.md](ASSETS.md).

```
blender/scripts/models/<bundle>.py ──► client/public/assets/<category>/<bundle>.glb ──► modelLibrary.ts
        (source, uses niddy.py)    └─► blender/source/<category>/<bundle>.blend          ├─ prop batch (PropView)
                                                                                          ├─ map mesh (skinned kits)
                                                                                          └─ views (tractor, animals…)
```

The Python script is the source of truth. The `.blend` is a generated copy to open and inspect; edits
made there are lost at the next build.

## Building

```sh
blender -b --factory-startup -P blender/scripts/models/<bundle>.py    # Blender 5.x; writes the .glb and .blend
npm run test:models                                                   # bounds, budgets, completeness
```

The same scripts run in an open Blender through the Blender MCP server: put `blender/scripts` on
`sys.path` and import. One session at a time may use a live Blender; headless runs are independent.

## Rules for a model

- Game coordinates: metres, +Y up, front to -Z, base at y = 0, origin where the kit it replaces has it.
- Colours from the palette, surfaces from `detailTextures.ts`. No textures, no materials.
- **It replaces how something looks, never its collision.** The kit in `shared/` stays the collider and the fallback.
- Prop: named by its type id (`chair`), moving parts `<type>.<part>` (`wheelbarrow.wheel`), built in the
  body's space where the part's kit is. Within +2 / -4 cm of the kit's bounds.
- Fixture in the map: `skinned("<model>", [...shapes])` on its kit. Merged into the map mesh, so no draw call.
  Emissive shapes in a kit stay shapes (light switches control them), so leave their space free.
- The map material is single-sided: give thin sheets both windings.
- No two faces in one plane (they flicker). `Model.drop_hidden()` removes faces nobody can see; `test:models`
  checks every model and the whole map, and names may only ever leave its `FLICKER` list.
- Shapes already in world coordinates (`objectives.ts`) take a model with `skinnedAt()`.
- Characters and animals: one model per moving part around the pivots of its view. A surface name is a tint slot
  (`fabric` = the player's colour; see the head of `people.py` and `animals.py`), and `client/src/player/figure.ts`
  binds the parts into one skinned mesh. An extra mesh goes on after `bakeSkinned`, or it is merged into the body.
- A prop that rolls is round about its roll axis and centred on it (`tests/rolling-unit.ts`).
- three.js strips dots from node names; `modelLibrary.ts` reads the original from `userData.name`.

## How the map is built from it

`staticGeometry.ts` merges shapes and models into 12 chunks at one of three detail levels (`mapDetail`), so whatever
is out of view is skipped. `architecture.ts` adds trim, `chamfer.ts` bevels, `bake.ts` and `occlusion.ts` the baked
contact shading, `flush.ts` drops hidden faces and separates coincident ones, `ground.ts` draws the terrain. `patches.ts` draws
puddles and straw, recognised by shape, colour, height and `collide: false`: a new one in the map must match.
Wind speeds in `wind.ts` must be multiples of 0.05 rad/s, or plants jump when its clock wraps.

## Budgets

| Asset | Triangles |
|---|---|
| Prop: small / medium / large | 500 / 800 / 1000, parts included |
| Fixture | 1,000 typical, 2,500 for a hero piece; 90k for all placed ones |
| Vehicle | 5,000 |
| Animal | 3,000 |
| Character | 4,000 (one draw call each, six at most) |
| Tree (instanced) | 250 |
| Bundle file | 2.5 MB |

## Performance targets

| Setting | Judged on | Target at 1080p |
|---|---|---|
| Low | 12th-gen Intel i3, integrated graphics | 60 fps |
| Medium | 12th-gen Intel UHD | playable, 30 fps or better in the busiest scene |
| High | RTX 3050 laptop | 60 fps with room to spare |

Measure with `npm run test:perf-m7`: `GPU=intel LEVELS=low,medium` renders on the integrated GPU of a
two-GPU Windows laptop, and `LEVELS=high` on its discrete one. Check the GPU name the tool prints first.
