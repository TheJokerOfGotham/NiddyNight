# Character, creature and animation overhaul report (December 2026)

People, dog, cows and horses were rebuilt as single deforming bodies, with new or corrected animation for what they already do.
No new mechanics. How they are made and drawn: [ASSET_PIPELINE › Skins](ASSET_PIPELINE.md#skins).

- [Result](#result)
- [What changed, and why](#what-changed-and-why)
- [Animation inventory](#animation-inventory)
- [Quality settings](#quality-settings)
- [Performance](#performance)
- [Multiplayer and gameplay](#multiplayer-and-gameplay)
- [Tests](#tests)
- [Sources and licences](#sources-and-licences)
- [Known limitations](#known-limitations)

## Result

| Measure | Outcome |
|---|---|
| Frame time, mean of eleven views | Low +0.7%, Medium +1.6%, High +1.6% |
| Busiest view (six-player round) | Low +6%, Medium +9%, High +5%; worst p95 13.3 ms, target 16.7 |
| Draw calls | Up to 6 fewer on most views |
| Download, compressed | **+2.3 MB** (character files 0.4 to 2.7 MB) |
| Network traffic | Unchanged |

![Before (left) and after (right)](images/characters/before-after.jpg)

## What changed, and why

| | Before | Now |
|---|---|---|
| Body | One model per moving part, seams at the joints | One closed skin per body, meshed from soft shapes and bent smoothly (`blender/scripts/flesh.py`) |
| Surface | Plain vertex colours | Fur, cloth, leather and hair patterns, relief and a soft shine by quality (`client/src/render/flesh.ts`) |
| Survivor | Tan hat, waistcoat, jeans | Black flat hat with feather, moustache, striped poncho in the player's colour, leather gloves, sculpted face |
| Hunter | Faceted coat | Same design, heavier: creased wool, torn cape and hem, sculpted face with ember eyes behind lids |
| Dog | Grey and white, primitive | Tricolour beagle with hanging ears, hocks, separate paws and a three-joint tail |
| Cows | Barrel body, wrong proportions | Holstein proportions, own patches per cow, udder, dewlap, cloven hooves |
| Horses | Bare, faceted | Muscled body, saddle, blanket, bridle and reins; own coat each |
| Own hands and club | Separate models | Cut from the same bodies, so they always match |

Kept: the skeleton-free approach (poses are functions of the game state), foot planting, stride timing, the hunter's design, and plain boxes when a file does not load.
Removed: the part bundles `people.glb` and `animals.glb` and their scripts.

## Animation inventory

| Who | Animations | Change |
|---|---|---|
| Survivor | Idle, walk, sprint, air, seated, driving, flinch, milking, thrown off, caged, carried | Kept, now on one skin |
| Survivor | Downed: collapse and crawl | Crawl redone: one arm pulls while the opposite knee slides up along the ground and pushes. Before, the shins kicked into the air |
| Hunter | Walk, run, swing, slam, scan, laden, stunned | Kept; coat, cape and sleeves follow the limbs. The hunter now also sees the stun in first person |
| Rider | Mount, ride, buck, rear | New: climbs up the horse's side, boots stay in the stirrups, one hand on the reins, the other flung out; the body whips against the horse's tipping |
| Horse | Idle, graze, walk to gallop, buck, rear, droppings | Neck in two joints, jaw, ears, tail, moving reins and stirrups |
| Dog | Stand, walk, run, sniff, bite, pee, sit | Hocks and paws bend, ears and tail follow on springs |
| Cow | Stand, lie, get up, eat, milked, flinch | New lying pose, chewing jaw, ears and tail |

There is no crouch animation because the game has no crouching.

![Mounting, bucking and rearing](images/characters/riding.jpg)
![Going down, crawling, and being thrown off a horse](images/characters/crawl.jpg)

## Quality settings

Same bones, poses and timing on every setting. Only triangles and shader detail differ.

| Triangles | High | Medium | Low |
|---|---|---|---|
| Survivor | 17,478 | 11,164 | 5,200 |
| Hunter | 16,028 | 11,740 | 5,520 |
| Dog | 10,004 | 5,208 | 2,682 |
| Cow | 11,834 | 6,350 | 3,770 |
| Horse | 15,616 | 9,222 | 6,234 |

- **Low:** pattern from one side, soft edge light on fur and cloth.
- **Medium:** pattern blended from three sides, and relief.
- **High:** also a shine on eyes, noses, leather, horn and metal.

## Performance

Against `master` `c1b0ca2`, same laptop, one after the other, 1920 x 1080. All views:
[PERFORMANCE_BASELINE](PERFORMANCE_BASELINE.md#after-the-character-overhaul-december-2026).

| Mean of eleven views | Before | After |
|---|---|---|
| Low, Intel UHD | 6.25 ms | 6.29 ms |
| Medium, Intel UHD | 10.55 ms | 10.72 ms |
| High, RTX 3050 Laptop | 3.48 ms | 3.54 ms |

One run each. Differences of 1 to 2% are within what repeated runs vary by; the rise in the six-player round is on every setting, so it is probably real.

## Multiplayer and gameplay

- Movement, hit detection, capsules, camera and controls are untouched. Nothing about bones or poses is sent.
- Mounting is drawn from the replicated riding state; the server still decides who sits where.
- Props, copies and decoys were not touched.
- In the same branch, asked for separately: a carried survivor no longer clips through the cellar floor, and the dairy's inner walls now have collision (map data in `shared/`,
  so client and server must be deployed together).

## Tests

Run on the final code, each once, all passing the first time.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run build`, `node scripts/check-docs.mjs` | pass |
| 22 unit suites (`test:models` now also reads skins, and checks them for flicker) | pass |
| 9 browser suites: ui, visual, match, props, chaos, spectate, voice, prop-variety, multiplayer | pass |
| 14 network suites | pass |

Looked at: contact sheets of every state on High, all models on Low, and live rounds with several clients.

## Sources and licences

Every model, pattern and animation was made for this project in code. **No third-party asset is included.**

| Reference | Used for | Licence |
|---|---|---|
| Two pictures supplied by the project owner (poncho cowboy, beagle) and one of a low-poly Holstein | Look and proportions only; nothing copied or traced | Unknown; the pictures are not in the repository |
| Wikimedia Commons photographs: *Cow female black white*, *Holstein dairy cows*, *CH cow 2 cropped*, *Koe in weiland bij Gorssel*, a Fleckvieh cow at Oeschinensee by Slaunger | Checking the cow's proportions and lying pose by eye | See each file's page on Commons; not in the repository |

Tools: headless Blender 5.3 with its bundled Python modules, Playwright, the repository's own scripts. Nothing was installed or bought.
The Blender MCP server was tried several times: it starts and reaches Blender's port, but Blender never answers, so it was not used.

## Known limitations

- 2.3 MB more to download. Loading over a slow connection was not measured.
- Not tested on an i3, on a phone, or on a deployed server.
- Survivors differ by colour only, not by face or build.
- Cloth does not collide: in extreme poses an arm can show through the poncho's edge, or a knee through the coat.
- In the role lineup, the hunter's hat brim covers the eyes because the camera looks from above.
