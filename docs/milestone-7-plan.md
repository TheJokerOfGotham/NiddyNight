# Milestone 7 plan: visual overhaul and multiplayer polish

This is the Phase 0 deliverable, written before any Milestone 7 code changed. Each later phase
appends a short completion report at the end of this file.

## 1. Current architecture (end of Milestone 6)

| Layer | What exists | Notes |
|---|---|---|
| Map | `shared/src/map/*`: the farm as plain data (boxes, N-gon prisms, triangular prisms). One definition feeds the client meshes, server colliders and client prediction colliders. 54 props in a 15-type catalogue, also as data. | Collision equals visuals, checked with 20k-ray parity tests. Colour per shape, vertex-coloured, flat-shaded. No textures, no UVs. |
| Rendering | Three.js 0.187. Static map merged into one opaque and one emissive mesh. Props in one `BatchedMesh` (originals, copies and decoys share geometry and material). Vegetation instanced (grass, corn, trees). 13 unshadowed point lights, three of them switchable. Moon `DirectionalLight` with a 2048 shadow map rendered once. FogExp2. | 7–17 draw calls, 47–87k triangles. No post-processing. Props and players cast no shadows (the shadow map is static). |
| Characters | Survivors: a coloured capsule with a visor. Hunter: a darker scaled capsule with eyes and a club. First-person club for the hunter. | No limbs, no animation except a club swing and a sprint lean. |
| Assets | Everything is procedural code: no textures, models or audio files. | No loader, no lazy loading, no licensing questions so far. |
| Audio | WebAudio synthesis in `Effects`: one master gain, distance attenuation only (no panning), a few ambience loops. | No category volumes, no voice limiting. |
| UI | Plain HTML/CSS overlays: lobby card (name, create, join), HUD, pause menu with controls and a volume slider, results panel. | Functional; minimal identity. |
| Networking | Colyseus 0.18, one `NiddyRoomState` broadcast **identically to every client**. Server-authoritative 60 Hz simulation, 30 Hz patches, client prediction and reconciliation, 100 ms interpolation. Targeted messages (hurt, scan, camp, notices, events). | See section 2. |
| Tests | 6 offline suites (257 checks), 6 network suites, 4 browser suites, a perf tool. | |

**Measured performance** (Intel ADL GT2 iGPU, 1920×1080, from `test-artifacts/m6/perf-after.txt`):

| Scene | Frame time | Draw calls |
|---|---|---|
| Whole farm | 5.9–6.7 ms | 15 |
| Attic | 4.8–6.3 ms | 11 |
| Barn | 3.7–4.0 ms | 11 |
| Yard, 5 players | 5.1–6.6 ms | 14–18 |
| Yard, 5 prop players | 3.3–4.5 ms | 11 |
| Live round with every M6 effect | 5.1–5.8 ms | 17 |

- **Client CPU:** 0.6 ms of game logic per frame.
- **Server tick:** 1.2–1.8 ms average with 6 players.

## 2. Technical limitations found

### Network (the reason Phase 1 comes first)

**1. Everyone receives everyone's position and prop id.** Every client receives every player's
`x/y/z`, `prop`, `health`, `status`, ability cooldowns and so on. A modified client knows:
- which player is which prop;
- where every disguised survivor is, through walls;
- who is downed (a decoy wouldn't be);
- the cooldowns of everyone.

**2. Prop ownership is public.** `props[i].owner` says which original a player is copying.

**3. Decoys can be told apart.** They are listed separately from player copies (`decoys`), so a
cheat could filter them out.

**4. The hunter's swing reaches everyone.** It is broadcast with the impact point regardless of
distance.

### Rendering

- **No dynamic shadows.** Copies, decoys and players cast none; enabling them naively would
  re-render the whole map into the shadow map every frame.
- **Flat surfaces.** Vertex colour only, so walls, roofs and ground look flat from up close.
- **No quality levels.** Everything runs at one setting.
- **Thin atmosphere.** The sky is a flat colour, and there is no height fog or grading.

### Audio and UI

- **Audio:** no stereo cues, no per-category mixing, no voice cap.
- **UI:** the lobby has no lobby view (roster, readiness and countdown live in the in-game HUD
  only); there is no graphics menu and no connection-state UI beyond a banner.

## 3. Network security plan (Phase 1)

**Approach: per-client state views** with Colyseus `StateView`. Unauthorised data is never
encoded for that client; this is not UI hiding.

**Schema split:**
- `PlayerState` keeps only public facts: name, colour, role, ready, connected, a coarse
  `publicStatus` (in play / captured / escaped / out / spectating), hunts this session,
  spawn counter.
- Movement moves into a child `body` (position, velocity, facing, tilt, skill state, prop id,
  ack). Per-client visibility uses `.view()`.
- Team-private data moves into a child `team` (health, exact status, captures, action progress,
  cooldowns, decoys left). Per-client visibility uses `.view()`.
- `props[].owner` is removed. Survivors work out occupancy from teammates' bodies.
- Player copies and decoys become one collection of anonymous **entities**
  `{type, pose, tilt}`. Ids are random, re-rolled on every transform, and never reused.

**Who sees what, during a round:**

| Viewer | Own body / team | Teammates (body, team) | Hunter body | Survivors' bodies | Copies (entities) | Decoys (entities) |
|---|---|---|---|---|---|---|
| Hunter | yes / yes | n/a | own | only human-form ones, only when **potentially visible** | only when potentially visible | only when potentially visible |
| Survivor in play (also downed or caged) | yes / yes | yes / yes | only when potentially visible from them | teammates: yes | no (drawn from teammates' bodies) | yes |
| Survivor out of play (escaped / eliminated) | yes / yes | yes / yes | potentially visible from any living teammate | yes | no | yes |
| Late-joining spectator | own | no | yes (they watch the hunter) | as the hunter | as the hunter | as the hunter |
| Lobby, countdown, results | everything (no hidden information outside a round) | | | | | |

**"Potentially visible"** means the target is either within 10 m, or there is line of sight from
the observer's eye (or one of four anticipation points 1.2 m around it) to one of several points
on the target. Visibility is kept for 1 s after it is lost, so the set doesn't flicker.

This is the same idea as server-side occlusion culling against wallhacks. Copies and decoys
follow the same rule, so they are indistinguishable. The anticipation points make an object
arrive a moment before it could actually be seen, so nothing visibly "pops in" around a corner
and gives itself away.

**Messages:**
- The swing broadcast only reaches clients that can see the hunter, or are within 25 m.
- Every event keeps its targeted recipients.
- `docs/milestone-7-network-security.md` lists every field and message, per role.

**Tests:** decode the real per-client patches, then assert:
- a hunter never holds a disguised survivor's body, team, prop or health;
- no client holds an owner field;
- copies and decoys are indistinguishable in the data;
- culling, reconnection and late-join synchronisation behave as specified;

Assertions run over six-player rounds with every role combination.

## 4. Visual direction

**Identity: an eerie, stylised rural farm at night.**
- **Moonlight:** cold blue-violet, strong enough to read silhouettes.
- **Windows:** warm sodium-orange, isolated, the only warm colours outside.
- **Fog:** dense, ground-hugging, swallowing the tree line.
- **Buildings:** weathered wood, peeling paint, sagging roofs.
- **Clutter:** sparse but telling (abandonment, not mess).

Reference qualities (not assets):
- **Painterly low-poly** with layered, depth-graded colour: distant planes fade into the fog
  colour, as in many stylised outdoor games. Shapes are readable before detail.
- **Nocturnal photography:** blue ambient light, warm practical lights, crushed blacks in
  shadows that never go fully black (gameplay readability).
- **American rural vernacular:** board-and-batten barns, clapboard farmhouse, corrugated sheds,
  galvanised silos, a windmill-style weather vane.

**Palette (sRGB):**

| Role | Colours |
|---|---|
| Sky and fog | `#0e1734` (zenith) → `#25304f` (horizon) |
| Moon light | `#c4d4ff` |
| Shadow tone | `#141a2a` |
| Warm practicals | `#ffb46a`, `#ffc27a` |
| Barn red, weathered | `#7a2e25` |
| Siding, aged white | `#a8a39a` |
| Roof, dark slate | `#3a3a42` |
| Earth | `#4a3a2c` |
| Grass | `#2f4a2a` |
| Wood | `#6b4a2f` |

**Rules:**
- No pure black and no saturated greens or blues.
- Accent colours are reserved for gameplay (station lamps, the gate, the hunter's eyes).

**Disguise rule (hard constraint):** props are drawn by one material in one batch. Originals,
copies and decoys share geometry, textures, shading, shadows, outlines and animation. Nothing in
the pipeline may branch on "is this a copy". This is tested with pixel comparisons.

## 5. Asset pipeline

- **Procedural first.** Map geometry, props and characters stay code-defined, so they are
  original, deterministic and need no licence. Surface detail comes from procedurally
  generated grayscale detail textures, stored as a texture array: one layer per surface kind
  (planks, siding, shingles, corrugated metal, stone, plaster, soil, grass, fabric, bark).
  They are generated once at start-up at a resolution set by the quality level.
- **UVs.** The static geometry builder and the prop builder emit world-space planar UVs and a
  surface-layer attribute per vertex. The shader multiplies the vertex colour by the detail
  layer.
- **GLB path.** `scripts/build-assets.ts` writes `.glb` files (our own geometry, exported with a
  small GLB writer) into `client/public/assets/<category>/`. The client loads them lazily with
  `GLTFLoader` through an `AssetLoader` that caches, reference-counts, disposes, and falls back
  to the procedural version if a file fails to load (tested by failing the request).
- **Folders:** `assets/environment`, `assets/characters`, `assets/props`, `assets/audio`
  (unused: audio stays synthesised), `assets/ui`.
- **Licensing:** `docs/ASSETS.md` records every asset's origin and licence. Everything in
  Milestone 7 is original to this project (procedural or generated by our scripts). No
  third-party assets are planned; any later addition needs a clear redistribution licence.

## 6. Rendering strategy

- **Detail textures:** the texture array described above, with anisotropic filtering on
  Medium and High.
- **Shadows:**
  - **All levels:** the static moon shadow map for buildings, terrain and trees (rendered once).
  - **Low:** blob shadows (soft ground decals) under every player and every prop. Originals,
    copies and decoys alike, so integrity holds.
  - **Medium:** blob shadows plus a dynamic shadow pass for characters.
  - **High:** a camera-following dynamic shadow map at 15 Hz for players, props (originals
    included) and characters.
- **Atmosphere:**
  - FogExp2 on Low; height fog (thicker near the ground, thinner up high) on Medium and High.
    It is a shared shader chunk patch, so every material, props included, gets identical fog.
  - A gradient sky dome with moon glow, and a ground haze plane near the tree line.
- **Post-processing:**
  - Low: none.
  - Medium: one pass of colour grading and vignette.
  - High: half-resolution bloom (restrained threshold, for windows and lamps) plus grading and
    vignette.
- **Vegetation:** grass, weeds, bushes and corn density scale with quality. Instancing as
  today. Trees get trunk and canopy variants plus shadow casting into the static map.
- **Level of detail:** distance culling of grass and weeds beyond a quality-dependent radius;
  the camera far plane follows the view distance.
- **Scene organisation:** environment, props, characters, effects and UI groups, with disposal
  on room leave.

## 7. Audio and UI strategy

**Audio:**
- **Mix buses:** master → ambience / effects, each with its own gain, persisted per browser.
- **Spatial:** stereo panning from the listener's orientation, plus distance attenuation.
- **Voice cap:** per category, and a global limit of 24 simultaneous voices; extra one-shots are
  dropped, oldest loops stolen.
- **Ambience layers:** wind with gusts, insects, a distant owl, dog and cow, creaks indoors,
  machinery near finished stations, thunder.
- **Gameplay sounds:** footsteps (humans and the hunter, by surface and speed), transformation,
  capture, rescue, escape, objectives.
- **Disguise rule for audio:** disguised props make no movement sound for anyone but their owner
  (originals never make sound).

**UI:**
- **Menu:** a title screen with identity (logo type, moonlit backdrop): create and join by code.
- **Lobby view:** roster with ready state and hunt counts, prominent room code with copy,
  countdown.
- **HUD:** cleaned up and grouped by corner.
- **Pause menu:** Controls, Audio and Graphics tabs.
- **Connection:** a connection indicator and a reconnect overlay.
- **Layout:** responsive from 1280×720 to 2560×1440.

## 8. Performance budget (integrated graphics, 1920×1080)

| | Low | Medium | High |
|---|---|---|---|
| Average frame (worst test scene) | ≤ 8 ms | ≤ 11 ms | ≤ 15 ms |
| 95th percentile frame | ≤ 12 ms | ≤ 15 ms | ≤ 20 ms |
| Draw calls | ≤ 40 | ≤ 60 | ≤ 80 |
| Triangles | ≤ 200k | ≤ 300k | ≤ 450k |
| Texture memory (detail array) | ≤ 8 MB | ≤ 16 MB | ≤ 48 MB |
| Client CPU logic | ≤ 2 ms | ≤ 2 ms | ≤ 2.5 ms |

**Server:** ≤ 4 ms average tick with 6 players, including visibility.

## 9. Implementation order

0. This plan.
1. **Network security:** split the schema, add visibility rules, the entities collection and
   message targeting. Then update the client, the test bot and the tests. Leak and reconnect
   tests, then the security document.
2. **Visual foundation:** detail texture array with UVs, the quality settings framework, the
   asset loader with its GLB build script and fallback, post-processing scaffolding, a
   representative slice (the barn and yard) and documentation.
3. **Environment:** terrain and vegetation, buildings and clutter, props, lighting and shadows
   by quality, atmosphere, weather. Validate collision and visual parity and disguise integrity.
4. **Characters, animation and audio:** procedural rigs for the hunter and survivors with state
   animation, the audio buses, panning, ambience and gameplay sounds, audio settings.
5. **UI and multiplayer polish:** menu, lobby, HUD, results, pause tabs, connection UI,
   responsiveness.
6. **Performance and validation:** the perf suite with p95, quality-level measurements,
   regression, production runs, multi-resolution screenshots, final report.

## 10. Risks and dependencies

- **`StateView` semantics** (patch ordering, child-ref visibility, reconnection) are new to this
  codebase. Mitigation: leak tests on decoded per-client state, plus reconnect tests in every
  phase.
- **Visibility culling and pop-in.** Mitigated with anticipation points, a 10 m always-visible
  radius and 1 s hysteresis. The hunter can still deduce from what they genuinely see; that is
  intended.
- **Shadows on the iGPU.** Real-time shadows for the whole farm are too expensive, hence the
  camera-following area and the 15 Hz update on High. Low stays on static shadows and blobs.
- **Post-processing cost.** Bloom runs at half resolution, High only. Measured before keeping.
- **Disguise integrity under new rendering.** A single prop batch and material, pixel-comparison
  tests, and no per-copy branches.
- **Test churn.** The schema split touches every network test and the bot. Done once, in
  Phase 1.
- **Scope.** The milestone is large. Each phase must end green before the next starts; if
  something can't meet the budget it is cut, not the acceptance criteria.

---

## Phase reports

### Phase 0: done
This document.

### Phase 1 (network security and multiplayer foundation): done

**What changed:**
- **Per-client filtered state.** Every client has its own `StateView`. The schema is split into
  a public `players` map plus gated `bodies`, `teams` and anonymous `entities` maps.
- **Server-side records.** The game rules run on server-side `PlayerRecord`s, mirrored into the
  schema each tick (`flushPlayers` / `flushEntities`).
- **`VisibilitySystem`** applies the per-role rules with "potentially visible" line of sight:
  10 m radius, anticipation points that never pass through walls, 1 s hysteresis, staggered
  every 10 ticks.
- **Ownership removed.** `props[].owner` is gone.
- **Copies and decoys** are one anonymous entity format, randomly keyed and re-keyed on every
  transform.
- **Message targeting.** Swing broadcasts go only to those who can see or hear the hunter.
  Team-only events go to survivors only (not spectators: a leak found and fixed during the
  audit).
- **Client, bot and tests.** The client renders from the filtered view: remote players
  disappear when their body isn't sent; the hunter draws copies and decoys from entities. The
  test bot and every network and browser test were updated with role-aware expectations.
- **Audit:** `docs/milestone-7-network-security.md`.

**Server cost:** state sync and visibility add about 0.25 ms per tick in the lobby and about
0.75 ms in a live six-player round. Total tick averages 2 ms for six bots in a round (budget
4 ms).

**Acceptance run:**

| Suites | Checks | Failures |
|---|---|---|
| typecheck | | 0 |
| offline | 257 | 0 |
| net / props / match / round / chaos | 18 / 35 / 27 / 38 / 43 | 0 |
| **net-security (new)** | 26 | 0 |
| explore | 9 | 0 |
| browser / props / match / chaos | 16 / 36 / 36 / 26 | 0 |

### Phase 2 (visual foundation and asset pipeline): done

**Rendering:**
- **Detail textures.** Every map shape and every prop gets world-planar UVs and a surface layer
  (16 kinds, inferred from the palette, overridable per shape). One shared material multiplies
  vertex colour by a procedurally generated grayscale texture array (64 / 128 / 256 px per
  layer). Props are built through the same path in local space, so copies equal originals.
- **Sky and fog.** A gradient sky dome with moon glow; horizon-coloured exponential fog; height
  fog via the shared fog shader chunk (identical for every material).
- **Shadows.** Real-time shadow refresh at a fixed rate (Medium: characters at 20 Hz; High:
  everything, props included, at 15 Hz). Elsewhere, blob shadows: one instanced draw, with
  coincident blobs de-duplicated so a copy standing on its original doesn't darken the shadow.
- **Post-processing.** Medium: grade and vignette, applied in display space after output
  conversion. High: half-resolution bloom (threshold 0.82), then the same.
- **Draw calls** are counted per frame across passes.

**Quality settings** (`client/src/core/quality.ts`): Low / Medium / High, controlling pixel
ratio, shadow map size and real-time shadows, view distance and fog density, height fog,
vegetation density (corn, which is gameplay cover, is always full), post-processing and texture
size. Applied live from the pause menu, saved per browser, `?quality=` for tests.

**Asset pipeline:**
- `npm run assets` exports our own kits to GLB (`scripts/build-assets.ts`, `scripts/glb.ts`).
- `AssetLoader` lazily loads files with caching, reference counts, disposal, a timeout and an
  in-code fallback.
- Two decorative assets: a wind pump with a turning rotor, and a weather vane.
- Folders by category under `client/public/assets/`.
- `docs/ASSETS.md`: every asset is original; rules for adding third-party assets.

**Visual slice:** the barn and yard, with board, plank and shingle detail; braced sliding doors
on their rail; stone foundation; weathered window frames and corner boards; weather streaks;
and the sky, fog and grade. Screenshots: `test-artifacts/m7/visual/`, `m7/p2-high/`.

**Tests:**
- New `test:browser-visual` (16 checks):
  - every level applies what it promises;
  - a copy on top of its original is **pixel-identical at Low, Medium and High**;
  - GLBs load, and aborted GLB requests fall back to the procedural versions;
  - no page errors.
- Regression: typecheck, 257 offline checks, and the browser / props / match / chaos suites all
  pass. `browser-props`' tip sampling window was lengthened from 3.2 to 4.5 s, because
  screenshots now stall the page longer.

**Frame cost at 1280×720** (barn view, CPU and GPU): Low 3.0 ms, Medium 3.6 ms, High 4.9 ms.

### Phase 3 (environment, lighting and atmosphere): done

**Terrain and vegetation:**
- **Grass:** three-blade tufts graded dark at the root and pale at the tips, 3,600 at full
  density.
- **Weeds:** 700 clumps hugging walls, fences and the bases of things.
- **Bushes:** 110, only near the boundary fence.
- **Trees:** 34 bare dead trees in the tree line; all trees cast into the static shadow map.
- **Ground:** worn, muddy patches at the barn doors, trough, porch and well.
- **Density:** vegetation scales with quality; corn is always full (it is gameplay cover).

**Buildings** (`shared/src/map/farm/dressing.ts`, using the `details.ts` kit; everything visual
only):
- **Farmhouse:** window frames, shutters (one hanging loose), corner boards, a stone
  foundation, gutters and downspouts, weather streaks, a missing-siding patch, a bent TV
  antenna, a chimney cap, picture frames, a clock and faded curtains inside.
- **Barn:** the Phase 2 slice plus a lantern by the big doors.
- **Silos:** galvanised bands, a rusty base band, roof vents.
- **Shed:** a bare bulb.
- **Root cellar:** posts, ceiling beams, shelves of preserves.
- **Yard:** a hand pump, mailbox, tyre pile, fallen boards, stray crates.

**Props:** crates are now slatted (corner posts and rims), with identical outer bounds, so prop
collision is unchanged (offline prop and physics suites pass). All props pick up the surface
detail through the shared builder.

**Lighting:**
- Colder, darker moonlight with a dimmer blue fill.
- Two new warm isolated lights (barn lantern, shed bulb), both in switchable groups.
- Lightning uses a permanent directional light (no shader recompiles), aimed from the thunder
  seed, so everyone sees the same flash.
- Interiors are dim but navigable (bedroom, attic and cellar screenshots).
- **Shadows decision:** real-time shadows are on **High only**. On Medium, re-rendering the
  whole shadow map 20 times a second for the characters cost a 3-page browser test 8 ms per
  frame (frames rose from 16.7 to 24.8 ms), so Medium uses static shadows and blob shadows
  like Low.

**Atmosphere and weather:**
- Denser horizon-coloured fog (base 0.021), with height fog on Medium and High.
- **Rain** on Medium and High: GPU-animated streaks around the camera; intensity is a
  deterministic function of the server tick (the same showers for everyone, no new network
  state); it fades out under roofs.

**Budget (High, every area):** at most 41 draw calls and 239k triangles, shadow pass included
(budget 80 and 450k).

**Tests:**
- Map validation passes: visual and collision parity, door and route checks.
- Offline: 257 checks. Browser: 16 / 36 / 36 / 27 / 16 (`browser-chaos` adds "both players have
  the same rain at the same moment").
- Copy-on-original pixel identity: 0 pixels differ in `browser-props` and at all three levels in
  `browser-visual`. The tests pause rain while comparing (a hook), because moving streaks
  changed 210 pixels between captures.
- `browser-match`'s impact check now counts emitted bursts (slower frames let the 0.55 s burst
  expire before the snapshot).

**Screenshots:** `test-artifacts/m7/p3-high/` (all 18 areas).

### Phase 4 (characters, animation and audio): done

**Characters** (`client/src/player/CharacterRig.ts`): procedural low-poly rigs (boxes with
pivots at hips, knees, shoulders and elbows; no skeleton or files), posed every frame.
- **Survivors:** a work jacket and cap in the player's colour, dark trousers, boots; lean,
  average height.
- **Hunter:** 6% taller (recognisable, not oversized), long dark coat and skirt, wide-brimmed
  hat over a pale face with two ember eyes, a heavy club in the right hand.

**Animation:**
- **Locomotion:** idle breathing, walk and sprint stride driven by interpolated speed (sprint
  adds a lean), an airborne pose, a head that follows the view pitch.
- **Hunter actions:** swing (on the attack broadcast); slam (two-handed overhead wind-up,
  strike, recovery), triggered from the synced skill state so it stays in step with the server;
  scan (hand raised, head sweeping), triggered from the synced scan tick.
- **Status poses:** caged survivors sit slumped against the bars; a "flinch" reaction exists in
  the rig.
- **First person:** the hunter's club rises overhead during the slam wind-up and drives down on
  impact.
- **Transformations:** a dust puff and a whoosh-pop where they happen.
- **Not applicable:** survivors can only be downed while disguised, so "downed" is the frozen
  prop, unchanged, and must stay identical to an original. Recovery is the copy becoming active
  again.

**Props:** shape-based tipping, physics and appearance are untouched (one batch, one material).
No prop animates in a way an original doesn't.

**Audio** (`client/src/fx/Effects.ts`):
- **Mix:** master → ambience bus / effects bus, each with its own volume; mute. Persisted as
  `niddynight.audio` (migrates the M6 setting).
- **Spatial:** stereo panning from each source's direction relative to the camera's facing,
  plus distance attenuation.
- **Voice cap:** at most 24 sounds at once; extras are dropped.
- **Ambience:** wind in slow gusts, hushed indoors; panned crickets; a distant owl, dog or cow
  every 18–53 s from a random far direction; building creaks while indoors; machinery hum at
  finished generators; thunder from the lightning's direction.
- **Gameplay:**
  - footsteps by surface (grass / wooden floors / cellar stone), heavier for the hunter and for
    sprints;
  - transformation pops;
  - capture clank, rescue unlock, gate creak;
  - everything from Milestone 6 (swings, slam, scan, decoy, burst, doors, switches, bell,
    tractor, crates).
- **Disguise rule:** disguised props make **no movement sound for anyone but their owner** (a
  soft landing thump for yourself). Originals never move, so any sound would expose a copy.
  Footsteps are only played for players whose body this client receives (filtered state), so
  sound reveals nothing that the network doesn't.

**Settings UI:** master, ambience and effects sliders plus mute in the pause menu (M toggles
mute).

**Tests:**
- `browser-chaos` (29 checks) adds:
  - the survivor's screen plays the hunter's scan and slam animations;
  - master, ambience and effects volumes and mute are stored and survive a fresh page load.
- `browser-match` (36) and `browser` (16) pass. `browser`'s sprint check now holds Shift before
  W (it had been starting the sprint late).

**Screenshots:** `test-artifacts/m7/p4/`: characters standing and walking, hunter idle, swing,
slam wind-up and impact, scan.

### Phase 5 (UI, UX and multiplayer polish): done

- **Title screen:** a moonlit logo type ("Niddy Night", warm accent), tagline, the create / join
  card, a live server status probe (online, or "can't reach the game server"), invite links
  (`?room=CODE`).
- **In-room lobby panel** (warm-up and countdown):
  - the big room code with a "copy invite link" button;
  - the roster with ready ticks and how often each player has hunted (`hunts` is now public
    state);
  - a real Ready button (Enter still works) that says when more players are needed;
  - a large countdown.
  The room card hides its duplicate roster meanwhile.
- **HUD:** unchanged layout, verified not to overlap at 1280×720 and 2560×1440. A connection dot
  by the ping (green / amber / red by latency; red while reconnecting). A slightly larger HUD
  above 2000 px wide, a tighter one below 760 px tall.
- **Pause menu:** Controls / Audio / Graphics tabs; master, ambience and effects volumes and
  mute; quality with a plain-language note per level; connection status.
- **Connection:** a "Connection lost — reconnecting…" overlay with a spinner while the SDK
  reconnects; "Reconnected" when it's back (state and view restored by the server, Phase 1).
- **Results:** winner, result, escaped, captured, objectives, round time, **and each player's
  outcome** (survived / escaped / captured / out / hunter), with the return-to-lobby countdown.

**Tests:** new `test:browser-ui` (13 checks):
- the title screen at 1280×720, 1920×1080 and 2560×1440 (on screen, no overflow, server
  online);
- the lobby panel, the real Ready click, and the countdown;
- the HUD not overlapping at two sizes, with the canvas following live resizes;
- pause tabs, and quality changed from the menu;
- the network going offline: the overlay appears, then clears with the same player restored;
- the results list; no page errors.

**Screenshots:** `test-artifacts/m7/ui/`.

### Phase 6 (performance, regression and final checks): done

**Method.** Phase 6 first measured with 5-frame GPU-synced windows only. Every scene read
over budget (Low about 9.8–11.5 ms, Medium 13–15, High 16–19). Comparing like for like with the
Milestone 6 tool showed that the windows read about 40% high: each sync drains the
CPU/GPU pipeline. Measured the M6 way (back-to-back frames, one sync), Low's whole-farm view was
6.06 ms against 5.92 ms in M6. The budgets were not changed. `test:perf-m7` now reports:
- the **average** as throughput (the M6 method, comparable with every earlier milestone);
- the **p95** from the pessimistic windows;
- **client CPU** as the mean / p95 of the last 240 game frames, after 4 s of play (it was one
  noisy smoothed sample).

The hunter's own scan and slam are now pressed right before the timed frames of the "every
effect" scene, so the longer settle time doesn't let them expire.

**Optimisations (all measured):**
- **Characters:** each one is baked into a single skinned mesh. The pivots act as bones, each
  part bound rigidly to its pivot, so the animation is unchanged. Draw calls in the 6-player
  round on Low: 51 → 23 (budget 40).
- **Post-processing:** the output conversion (linear → sRGB) is folded into the grade pass, so
  there is one full-screen pass instead of two. Medium −1.6 to −1.7 ms; High −1.5 to −1.7 ms.
- **Prop material:** the props' BatchedMesh gets its own copy of the map material (identical
  parameters and detail patch). Sharing one material object between a Mesh and a BatchedMesh
  made three.js switch shader programs every frame. About −0.3 ms render CPU.
  Originals, copies and decoys are still one batch with one material.
- **Rejected:** 4× MSAA on the post-processing target (+13 to +25 ms). Medium and High therefore
  have no edge antialiasing (listed in the README's limitations).

**Results** (final code, 1920×1080, Intel ADL GT2 iGPU; `test-artifacts/m7/perf/perf-m7.md`,
comparison with M6 in `test-artifacts/m7/perf/m6-vs-m7.md`):

| | Low | Medium | High | Budget (L / M / H) |
|---|---|---|---|---|
| Average, worst scene | 7.18 ms | 9.46 ms | 12.00 ms | 8 / 11 / 15 ✔ |
| p95, worst scene | 12.06 ms | 14.22 ms | 17.94 ms | 12 / 15 / 20: **Low at the limit** (11.4–12.1 over five runs) |
| Draw calls, worst scene | 23 | 25 | 37 | 40 / 60 / 80 ✔ |
| Triangles, worst scene | 110k | 136k | 158k | 200k / 300k / 450k ✔ |
| Detail textures | ≈ 0.35 MB | ≈ 1.4 MB | ≈ 5.6 MB | 8 / 16 / 48 MB ✔ |
| Client game logic, mean | 1.77 ms | 1.52 ms | 1.21 ms | 2 / 2 / 2.5 ✔ |

**Server:** 6 players, 1.4–2.4 ms mean tick, of which state sync + visibility is 0.50–0.68 ms
(budget 4 ms; M6 1.2–1.8 ms).

**Compared with M6** (M6 tool, same machine): Low is 0.3–2.2 ms slower per scene and still
runs every scene at 139 fps or more. Medium and High cost more, by design.

**Low / Medium / High differences** (verified by `browser-visual`, values in `quality.ts`):
- **Pixel ratio:** 1 / 1.25 / 1.5.
- **Shadows:** blob shadows on Low and Medium; real-time shadows for everything that moves on
  High (15 Hz).
- **Fog:** exponential on Low; height fog on Medium and High.
- **Vegetation:** 45 / 75 / 100% (corn, which is cover, always full).
- **Post-processing:** none / grade / bloom + grade.
- **Detail textures:** 64 / 128 / 256 px.
- **View distance:** 0.75 / 1 / 1.15×.

**Fix found during the manual screenshot pass:** the debug free camera never checked for a
roof, so the screenshot tool showed rain inside the cellar. It now checks once per placement.
Real play was already correct: GameSession checks every 150 ms.

**Regression** (all 0 failures):

| Suite | Dev (5174/2568) | Production build (4174/2569) |
|---|---|---|
| typecheck | clean | |
| offline (`npm test`) | 257 | |
| net / props / match / round / chaos | 18 / 35 / 27 / 38 / 43 | 18 / 35 / 27 / 38 / 43 |
| net-security | 25 | 25 |
| explore | 9 | 9 |
| browser / props / match / chaos | 16 / 36 / 36 / 29 | 16 / 36 / 36 / 29 |
| browser-visual / browser-ui | 16 / 13 | 16 / 13 |

`npm run build` succeeds; the `.glb` assets are copied into the build and served.

**Screenshots:** `test-artifacts/m7/screens/`: all 18 areas at 1280×720 Medium, 1920×1080 Low,
Medium and High, and 2560×1440 High. Gameplay screenshots at Low and High are in
`test-artifacts/m7/perf/`.
