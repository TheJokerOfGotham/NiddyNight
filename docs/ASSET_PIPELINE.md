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
  checks every model and the whole map; there are no exceptions.
- Shapes already in world coordinates (`objectives.ts`) take a model with `skinnedAt()`.
- Characters and animals are [skins](#skins).
- A prop that rolls is round about its roll axis and centred on it (`test:rolling`). `PropView` presses what stands
  proud (a tap, a handle) in while it rolls, and leaves the keg's cradle behind.
- The pickup is one body (`truck_body`) and the parts that shake loose, each about its own pivot in `TruckView`:
  `truck_bumper`, `truck_lamp`, `truck_door`, `truck_exhaust`, `truck_wheel_0` to `_3` (four odd wheels, on purpose).
- Fittings of buildings (`buildings.py`: lamps, gutters, shutters, ivy, repairs) have no collision. They are placed by
  `MODELS` in `architecture.ts`, lie within 0.25 m of a wall or over 2.3 m, and never look like a prop or something to
  use. Wall pieces have their origin on the wall and face -Z; lamp fittings have it in the middle of the glowing cube
  and leave its sides open. What is close to a lamp must be dark, or it glares on High only (bloom).
- `npm run test:fit` lists where a model and its collision part ways (3 to 6 minutes; `--no-map`, `--all`). It is a
  survey to read, not a pass or fail.
- three.js strips dots from node names; `modelLibrary.ts` reads the original from `userData.name`.

## Skins

People and animals (`survivor.py`, `hunter.py`, `dog.py`, `cow.py`, `horse.py`) are one closed body each, made by `blender/scripts/flesh.py`:

1. Bones, muscle and cloth are laid down as soft shapes (`ell`, `cone`, `path`), each belonging to a bone. They melt into one surface;
   `surface(name)` starts another (a coat over a shirt), `trims` cut a hem, `folds` crease it.
2. The surface is meshed and thinned to three levels: `<name>` (High), `<name>@medium`, `<name>@low`.
3. Every corner follows the bones whose flesh is nearest. `apart` keeps things that only hang side by side from following each other
   (a sleeve and the hip): check it with an arm raised.
4. Faces, hats, tack and buttons are ordinary parts added with `add(part, bone)`.

The pivots in the script and in the view (`CharacterRig.ts`, `DogView.ts`, `CowView.ts`, `HorseView.ts`) must be the same: the
body is modelled in the pose the view builds its bones in. The view moves plain `Object3D`s; there are no animation clips.

- `client/src/render/flesh.ts` draws them: `skinnedModel` puts a body on its bones and changes level with the quality setting,
  `fleshMaterial` is the shader. A tint slot (`fabric`, `fur`…) takes a colour from the game; coat patches and woven bands are drawn per pixel.
- What a player sees of their own hands is cut from the same body (`bodyPiece`), so there is no second model to keep in step.
- `survivor.own` is the body seen from inside while milking: no head or chest, hands closed.
- A bundle that didn't load is replaced by plain boxes (`bakeSkinned`).

Look at every pose before a change is done: `npm run preview:characters` ([TESTING](TESTING.md)).

## How it reaches the player

`npm run build` gzips the bundles in `client/dist` (`gzipModels` in `client/vite.config.ts`, 14.5 to 5.7 MB) under their
own names; `modelLibrary.ts` looks at the first bytes and unpacks what is still packed, so it doesn't matter whether
the host does. A bundle that sends nothing for 8 s is given up and its models fall back to the code shapes; a slow one
is waited for. New files in `client/public/assets` loaded by anything else must be left out of `gzipModels`.

## How the map is built from it

`staticGeometry.ts` merges shapes and models into 12 chunks at one of three detail levels (`mapDetail`), so whatever
is out of view is skipped. `architecture.ts` adds trim, `chamfer.ts` bevels, `bake.ts` and `occlusion.ts` the baked
contact shading and the weathering, `flush.ts` drops hidden faces and separates coincident ones, `ground.ts` draws the terrain. `patches.ts` draws
puddles and straw, `clutter.ts` strews stones, leaves and twigs (one mesh, under 0.12 m, off doors and objectives). Puddles and straw are recognised by shape, colour, height and `collide: false`: a new one in the map must match.
`architecture.ts` tells `bake.ts` where the weather gets at the outside walls (`noteWear`): eaves, sills, foundations and
rusty or smoking fittings. A new building or fitting needs its line in `WORN` or `STAINS`.
Wind speeds in `wind.ts` must be multiples of 0.05 rad/s, or plants jump when its clock wraps.

## Budgets

| Asset | Triangles |
|---|---|
| Prop: small / medium / large | 500 / 800 / 1000, parts included |
| Fixture | 1,000 typical, 2,500 for a hero piece; 90k for all placed ones |
| Vehicle | 5,000 |
| Character or animal, High / Medium / Low | 18,000 / 12,000 / 5,500 (one draw call each) |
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
