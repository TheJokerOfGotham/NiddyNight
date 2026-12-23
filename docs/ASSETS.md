# Assets: origins and licences

NiddyNight ships **no third-party art, models or textures**. Everything you see is original to this
project, made by its own code and Blender scripts, and is covered by the project's own licence. The only
third-party files are the **sound recordings** and two open-source **fonts** (below), each shipped
with its credits or licence.

| Asset | Where it comes from | Format / location | Licence |
|---|---|---|---|
| Models: props, furniture, buildings' fittings, trees, vehicles, round sites, characters, animals | Blender scripts: `blender/scripts/models/*.py` ([ASSET_PIPELINE](ASSET_PIPELINE.md)) | Eight bundles in `client/public/assets/{props,environment,characters}/*.glb`, loaded before the scene is built; `.blend` copies in `blender/source/`. Without a bundle its code-built shapes are drawn | Project |
| Farm map: buildings, terrain, furniture, fences, round sites, doors, switches (incl. the Milestone 8 orchard, stable, machine shed, coop, water tower, north corn, and the dairy barn) | Code: `shared/src/map/**` (boxes, prisms, N-gon prisms as data) | Built into meshes at start-up | Project |
| Props (44 types, 198 placements; 15 types added in Milestone 8, 7 for the dairy barn, plus the seeded layout) | Code: `shared/src/props/catalog.ts`, kits in `shared/src/map/furniture.ts` | Built at start-up; one batch | Project |
| Surface detail (wood, siding, shingles, metal, stone, soil, grass, straw, fabric…) | Code: `client/src/render/detailTextures.ts`. Tileable grayscale patterns from seeded noise | Generated at start-up into one texture array; 64 / 128 / 256 px per layer by quality | Project |
| Vegetation (corn, grass, turf, flowers, fence grass, weeds; pines from the `nature` bundle), and its wind | Code: `client/src/world/decor.ts`, `client/src/render/wind.ts` | Instanced at start-up | Project |
| Ground clutter (stones, fallen leaves, twigs, pine needles and cones, straw, corn leaves, mushrooms) | Code: `client/src/world/clutter.ts` | One mesh built at start-up | Project |
| Sky, moon, stars, fog | Code: `client/src/world/sky.ts`, `client/src/world/ShadowRig.ts`, `client/src/render/heightFog.ts` | Shaders and generated geometry | Project |
| Wind pump (tower and rotor), weather vane | Code kits in `client/src/assets/kits.ts`, exported by `npm run assets` (`scripts/build-assets.ts`, `scripts/glb.ts`) | `client/public/assets/environment/*.glb` (lazy-loaded, procedural fallback if missing) | Project |
| Character and animal animation | Code: `client/src/player/*`, the animal views and `client/src/world/gait.ts` | Built at start-up | Project |
| Music (`music_1.mp3`) | [Atmospheric game music](https://freesound.org/s/609664/) by BloodPixelHero, looped and level-matched | `client/public/assets/audio/` | CC BY 4.0 (credited in Settings › Audio › Credits and `CREDITS.txt`) |
| Title music (`menu_music_1.mp3`, `menu_music_2.mp3`) | [Chill Game Music [123bpm]](https://freesound.org/people/Seth_Makes_Sounds/sounds/706018) and [Edgy Game Music [120bpm]](https://freesound.org/people/Seth_Makes_Sounds/sounds/702337) by Seth_Makes_Sounds, cut to the last bar. Streamed by `client/src/fx/MenuAudio.ts` | `client/public/assets/audio/` | CC0 |
| Results music (`win_1.mp3`, `lose_1.mp3`) | [Victory Fanfare (Light Wills Ever)](https://freesound.org/people/SilverIllusionist/sounds/669323) by SilverIllusionist; [Scene Ending Music](https://freesound.org/people/dominictreis/sounds/400664) by dominictreis. Trimmed to the 10 s results screen | `client/public/assets/audio/` | CC BY 4.0 (credited in Settings › Audio › Credits and `CREDITS.txt`); CC0 |
| Sound effects, ambience, thunder, heartbeat | Freesound recordings found through [Openverse](https://openverse.org), trimmed and level-matched. Author, source and licence of each: `client/public/assets/audio/CREDITS.txt` | `client/public/assets/audio/*.mp3`, played by `client/src/fx/SoundBank.ts` and `Effects.ts` | CC0 or CC BY, per file in `CREDITS.txt` |
| UI (layout, icons, key / button glyphs) | HTML/CSS/SVG | `client/index.html`, `client/src/ui/styles.css`, `client/src/ui/glyphs.ts`, `client/src/ui/icons.ts` | Project |
| Font: **Londrina Solid** 400 (titles and menus), Latin subset | The Londrina Solid Authors ([marcelommp/Londrina-Typeface](https://github.com/marcelommp/Londrina-Typeface)), from [Google Fonts](https://fonts.google.com/specimen/Londrina+Solid) via Fontsource | `client/public/fonts/londrina-solid-latin-400.woff2` | SIL Open Font License 1.1 (`client/public/fonts/OFL-LondrinaSolid.txt`) |
| Font: **Barlow Semi Condensed** 500 and 600 (small text), Latin subset | The Barlow Project Authors ([jpt/barlow](https://github.com/jpt/barlow)), from [Google Fonts](https://fonts.google.com/specimen/Barlow+Semi+Condensed) via Fontsource | `client/public/fonts/barlow-semi-condensed-latin-500.woff2`, `client/public/fonts/barlow-semi-condensed-latin-600.woff2` | SIL Open Font License 1.1 (`client/public/fonts/OFL-Barlow.txt`) |

## Asset folders

`client/public/assets/` is served as-is and never bundled. It is organised by category:
`environment/`, `characters/`, `props/`, `audio/`, `ui/`. `ui/` is unused so far.

## Rules for adding assets

- Prefer procedural or self-made assets. A third-party asset needs a licence that clearly allows
  redistribution in a web game (for example CC0 or CC-BY with attribution recorded here),
  plus its source URL, author and licence text in this file, **before** it is committed.
- Sounds: CC0, public domain or CC BY only. Add the attribution to `client/public/assets/audio/CREDITS.txt`
  in the same change (Settings › Audio › Credits links to it), peak-normalise to -3 dBTP, register the file in
  `client/src/fx/SoundBank.ts`, give the sound a level in `client/src/fx/mix.ts` and run `npm run audio:levels`
  (needs ffmpeg), which measures the files into `client/src/fx/loudness.ts`.
- No unclear licences, no "free for personal use", no ripped assets.
- Keep textures small (detail layers are 256 px or less), reuse materials, and lazy-load
  anything not needed for the first frame.
- Never use a separate material, outline or shader for player-controlled props. Props must be
  indistinguishable from originals and decoys.
