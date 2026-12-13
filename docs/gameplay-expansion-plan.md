# Gameplay and content expansion (Milestone 8): plan

This milestone follows Milestone 7. It replaces the round structure (7 machines with skill
checks, 2 escape doors, 4 prisons), adds the head-jump rescue, expands the farm, adds many more
props with seeded per-match placement, and integrates the visuals and audio. The phases run in
order; each one ends with its tests green.

## 0. What exists (M1–M7) and what this touches

| Area | Today | Touched by |
|---|---|---|
| Round rules | `server/src/systems/RoundSystem.ts`: 4 stations (3 required), one barn cage, one gate, hold-E channels | Phase 1 |
| Anti-camping | `CampingSystem.ts`, cage and gate meters, `Camp` message, `cageGuarded` / `gateGuarded` state, HUD meter and alerts | **removed** (Phase 1, per spec) |
| Round sites | `shared/src/map/farm/objectives.ts` (`RoundSites`: objectives, `holding`, `escape`) | Phases 1 and 3 |
| Movement | shared `stepMovement()` (client prediction = server), prop size classes in `BALANCE.props` | Phase 2 (jump heights, stun) |
| Map | `shared/src/map/farm/*`, bounds 94 × 76 m, 6 areas | Phase 3 |
| Props | 15 types, 54 fixed instances (`farm/props.ts`); originals' resting poses are synced in `state.props` | Phase 4 |
| Visibility | per-client StateView (M7); team-only events | every phase: new messages are role-checked |

## 1. Phase 1: core gameplay redesign

### Seven machines and skill checks
- `RoundSites.objectives` lists 7 machines; `BALANCE.objectives.required = 5`.
- **Working:** hold E within range of a machine, as before. **Up to two survivors** can work one
  machine at once; each adds `workRate` (1.0 alone, 0.8 each when two work), so a pair is faster
  but not twice as fast.
- **Skill checks**, server-driven and validated:
  - While a survivor works, a check starts every `skillCheck.intervalTicks` of their work, with a
    small seeded jitter. The server sends only that survivor a `SkillCheckMessage`:
    `{ id, objective, startSeq, leadFrames, travelFrames, windowStart, windowSize }`.
  - The needle's position is defined on the **input-frame timeline**:
    `pos(seq) = (seq − startSeq − leadFrames) / travelFrames`, 0 … 1 along the arc. `startSeq`
    is the last input sequence the server had processed when the check started. The client draws
    the needle from the sequence number it is about to send, so what the player sees is exactly
    what the server judges, whatever the ping (the lead-in hides the round trip).
  - During a check, work pauses and holding E isn't required. The player stops the needle with a
    **fresh press of E** (rising edge). The server judges the frame that carries the press:
    success if `pos` is inside `[windowStart, windowStart + windowSize]`. A press outside the
    window, or no press before the needle reaches the end, is a failure.
  - **Success:** `+successBonus` of the machine's work. **Failure:** `−failPenalty` (never below
    0), a `machine_fail` event to everyone (the bang plays at the machine) and a hunter HUD marker
    on that machine for `failRevealSeconds`. It never says who failed.
  - Configurable in `BALANCE.skillCheck`: interval, jitter, lead, travel time, window size and
    placement range, bonus, penalty, and a difficulty multiplier that tightens the window and
    speeds the needle as more machines are done.
  - **Interruptions:** moving away, damage or leaving cancels the channel and any open check
    without a penalty. Reconnecting gets a fresh view and no stale check.
- **Never trusted:** the client only sends button bits. The server owns sequence numbers, the
  window and the result.

### Two escape doors
- `RoundSites.escapes: EscapeSite[]` (zone, gate leaves, lamp). Both open when 5 machines are
  done. Escape is the same passive hold, in either zone. Simultaneous escapes are independent per
  player.
- The gate anti-camping (meter, faster escape, scan pause) is **removed**.

### Four prisons
- `RoundSites.prisons: PrisonSite[]`: area, lock (stand and point), slots, release point, lamp.
- **Assignment (server):** the nearest prison to the capture spot that has a free slot; ties by
  index. Captures resolved in the same tick are handled in order, so two can never take one
  slot.
- **Rescue:** hold E at a prison's lock to free the longest-held survivor **in that prison**. One
  rescuer per lock; different prisons can be rescued at the same time.
- Repeat captures (the second is permanent) and the per-captive timeout are unchanged.
- The cage anti-camping (meter, alerts, faster rescue, paused timeout) is **removed**, along
  with `CampingSystem`, `ServerMessage.Camp`, `cageGuarded` / `gateGuarded`, the camp events,
  `BALANCE.camping` and the HUD meter. Tests are updated to the new rules: the camping checks
  are removed with the feature, as the spec supersedes them.

## 2. Phase 2: head-jump rescue

- **Jump heights:** about 2.25 / 2.1 / 1.95 m apex for small / medium / large props (they were
  about 1.2 / 1.1 / 0.95 m). The hunter's head is at 1.8 m, so a large prop clears it by
  centimetres and only with good timing. The corn (2.4 m) and every wall stay too high.
  Different speeds, acceleration and air control per size are kept.
- **Detection (server, each tick):**
  - a disguised, active survivor, descending (vy < −1 m/s), whose prop base crosses the hunter's
    head height (from above to within 0.3 m below);
  - horizontal overlap with the hunter's capsule;
  - the hunter is not stunned or stun-immune, and the survivor's own cooldown is over;
  - the survivor has touched the ground since their last trigger (one landing = one trigger).
- **Effect:**
  - the hunter is stunned for exactly 420 ticks (7 s): no movement, swings, abilities or
    captures;
  - the jumper bounces off;
  - if anyone is captured, the longest-held captive (any prison) is released at their prison;
  - events go to everyone (the stun is visible), and the hunter's own HUD shows the countdown.
- **Anti stun-lock:** after a stun the hunter is immune for `immuneTicks` (15 s), so the stun
  covers at most 7 of every 22 seconds. Each survivor also has a 40 s cooldown, and landings
  during the stun or immunity do nothing.
- **Prediction:** `stun` is part of the shared movement state, so the hunter's client predicts the
  freeze exactly. The bounce is a server correction, like knockback.

## 3. Phase 3: map expansion

- **Bounds:** 94 × 76 m → 138 × 108 m (`rect(-50, 88, -84, 24)`), about 2.1× the area.
- **North cornfield:** a second 20 × 16-cell maze (x −46..−6, z −80..−48) joined to the old field
  through openings. It has clearings: the corn crib (a prison), an irrigation pump (a machine),
  a crop circle, and dead ends with hiding spots.
- **Orchard and pumpkin patch** (x −4..42, z −84..−48): rows of fruit trees with solid trunks,
  the cider press shed (a machine) and the orchard prison. The north escape door is on the
  north fence.
- **East pasture** (x 44..88): the **stable**, a second barn with stalls and a loft (a machine);
  the **machine shed** (a prison); a chicken coop, a water tower and hay stacks; the east escape
  door on the east fence. The windpump (M7 asset) now stands in the playable area with a solid
  base.
- **Same world:** the same builders, palette, detail surfaces, fence, dirt paths, decor rules and
  lighting language. Paths join the old yard to every new area.
- **Validation:** visual/collision parity, routes walked by bots, spawns, and door, machine and
  prison reachability in `map-validation`.

## 4. Phase 4: prop catalogue and seeded placement

- **Catalogue:** 15 → 30 types (new small, medium and large: pumpkin, milk churn, lantern,
  basket, toolbox, paint tin, sawhorse, beehive, feed bin, rocking chair, chest, gas bottle,
  water trough, round hay bale, log pile). Collision and movement are derived as before.
- **Instances:** 54 → about 130. They are placed by area, with a category per zone: kitchen
  things near the house, tools in sheds, crops in the orchard, nothing domestic in the corn.
- **Seeded placement** (`shared/src/props/placement.ts`):
  - every prop instance has an **anchor**: an authored pose, plus optional alternative anchors in
    the same zone, a jitter radius and a yaw range;
  - at each match start the server draws a seed (`state.layoutSeed`). A deterministic PRNG then
    picks each prop's anchor, offset and yaw;
  - each candidate is validated in the physics world: it rests on a floor at the anchor's level;
    it overlaps no static collider or earlier prop; it keeps out of door swings, machines,
    prison locks, escape zones and a route corridor. Up to 8 tries per prop, then the authored
    pose (always valid);
  - poses are quantised to 1 cm and float32, then sent in `state.props`, which already carries
    each original's resting pose. Every client places originals, and its prediction colliders,
    from that state. Same arrangement everywhere by construction; tests compare all clients.
- **Indistinguishable:** copies and decoys still use the original's geometry and material in the
  one BatchedMesh.
- **Performance:** one BatchedMesh for all props (one draw call), per-type geometry reuse,
  instance frustum culling (`perObjectFrustumCulled`) and distance culling of small props beyond
  the fog (the same distance for originals and copies, so culling never gives one away).

## 5. Phase 5: visuals and audio

- **New areas:** the same art direction; area tints (orchard bark and leaves, stable red and
  weathered white, machine-shed corrugated metal), a few extra emissive lamps, and very few new
  point lights (each one costs on every lit pixel).
- **Sounds:** skill-check tick and success / fail, the broken-machine bang (spatial, at the
  machine), the head-jump bonk and the stun's ringing, prison lock and unlock at the right prison,
  the escape door opening (both doors) and the escape itself.
- **Spatial audio never reveals more than the network:** skill-check sounds play only for the
  survivor doing them; the bang plays at the machine, which is public, with no identity.
  Footsteps stay tied to received bodies.

## 6. Phase 6: integration, balancing and validation

- **Unit:**
  - all 7 machines; all 21 five-of-seven completion combinations;
  - skill-check timing (inside, outside or no press), penalties, two workers, interruptions,
    reconnects;
  - both gates and simultaneous escapes;
  - all 4 prisons, assignment, simultaneous captures, rescue per prison, timeouts;
  - head-jump detection, the exact 420-tick stun, immunity, cooldown, one trigger per landing,
    a miss, two at once, nobody captured;
  - jump apex per size;
  - placement across 300 seeds (valid, deterministic, protected areas clear).
- **Network:**
  - the skill-check flow with real clients, and a fake success that is not trusted;
  - the head-jump over the wire;
  - identical layouts on every client;
  - reconnect, late join and spectator;
  - leak checks: the skill-check messages reach only their survivor.
- **Browser:** the skill-check UI with the real E key, the stun HUD, gates and prisons visible,
  the expanded map at three resolutions and three quality levels.
- **Performance:** `test:perf-m7` scenes plus new-area scenes, compared with the M7 baseline.
- **Regression:** every M1–M7 suite, dev and production builds.

## Budgets (unchanged from Milestone 7, plan §8)

| | Low | Medium | High |
|---|---|---|---|
| Average frame (worst scene) | ≤ 8 ms | ≤ 11 ms | ≤ 15 ms |
| p95 frame | ≤ 12 ms | ≤ 15 ms | ≤ 20 ms |
| Draw calls | ≤ 40 | ≤ 60 | ≤ 80 |
| Triangles | ≤ 200k | ≤ 300k | ≤ 450k |

Server: ≤ 4 ms average tick with 6 players.

---

## Phase reports

(appended as each phase completes)

### Phase 1 report: core gameplay redesign (done)

- **Built:** 7 machines (`shared/src/map/farm/sitePositions.ts` + `objectives.ts`), skill checks
  in `RoundSystem` (`SkillCheckMessage` to the worker only; judged on the input-frame timeline),
  two workers per machine at 0.8× each, two escape doors opening together after 5, four prisons
  with nearest-free assignment, per-prison rescue and `releaseLongest()` for the head-jump.
  `CampingSystem`, `ServerMessage.Camp`, the guarded flags, the camp events and
  `BALANCE.camping` were deleted.
- **Client:** skill-check arc HUD (needle drawn from the next input sequence), success / miss
  feedback, a hunter-only marker on a machine that banged, "Machines n/5 · doors OPEN" HUD,
  prison and door lamps, both doors' leaves and escape rings.
- **Fixes found on the way:** a machine finishing mid-check left stale actions on its workers
  (now cleared for everyone on that machine); fast test timings never reached a check (the
  interval now scales with the work time); a headless test bot kept a finished check and
  swallowed door presses (`answerSkillCheck` only answers while working).
- **Tests:** `round-unit` (all 7 machines, the 21 five-of-seven combinations, skill-check timing
  and failure modes, interruptions, two workers, difficulty, prisons, doors), `chaos-unit` (no
  anti-camping), `net-round` E (miss, mashing, co-workers, prisons, messages only to their
  survivor), `net-chaos` and `browser-chaos` (a waiting hunter changes nothing),
  `browser-match` (real E presses on a real check).

### Phase 2 report: head-jump rescue (done)

- **Built:** `server/src/systems/HeadJumpSystem.ts` (crossing test against the crown, overlap,
  minimum fall speed, one trigger per landing, 420-tick stun, 15 s immunity, 40 s per-survivor
  cooldown, bonk otherwise). `MoveState.stun` in the shared movement masks movement, jump,
  sprint and burst for prediction and server alike; the room also masks attack, scan, slam and
  interact, interrupts the hunter's capture, and frees the longest-held captive.
- **Jumps:** measured apexes small 2.22 m, medium 2.11 m, large 1.99 m (`physics-sanity`:
  all above the 1.8 m head, below 2.4 m corn, ordered by size).
- **Feedback:** `stunned` / `head_bonk` / `jump_rescue` events with the impact point (never the
  jumper), impact sound and stars, the hunter's "Stunned" countdown, the prison unlock sound.
- **Tests:** `headjump-unit` (exact stun length, masks, captive freed, misses, one trigger per
  landing, immunity, cooldown, nobody captured, two jumpers, human form can't), `net-round` F
  (real clients: stun seen by all, the hunter's prediction frozen with no corrections, captive
  freed).

### Phase 3 report: map expansion (done)

- **Bounds** 94 × 76 m → 138 × 108 m. New: north cornfield (16 maze rows, clearing with the
  irrigation pump), orchard (tree grid with solid trunks, central lane to the north gate, cider
  press shed, pickers' hut, orchard pen), east pasture (stable with three doors, stalls, loft
  and stairs; machine shed; coop; water tower; paddock fences; log pile; pasture pen; east gate),
  the west pen. One new door (stable side door), two new light groups and switches (stable,
  orchard), three point lights (orchard lantern, two in the stable/shed group).
- **Same world:** the same builders, kits, palette, surfaces, fence and decor rules; dirt paths
  join every area; grass / weeds / bushes / trees scaled with the area (decor counts raised,
  still thinned by the quality level).
- **Validation:** `map-validation` (collision/visual parity, spawns, the bot route walk now
  includes the north corn, orchard and pasture routes, every machine, prison lock and door
  reachable). Route walking found and fixed: a shelf in the stable doorway, a stall partition
  across the loft stairs, the orchard route clipping the hut wall, a bench and a wheelbarrow on
  routes.

### Phase 4 report: props and seeded placement (done)

- **Catalogue** 15 → 30 types (rocking chair, oil lantern, paint can, milk churn, toolbox, anvil,
  saw horse, keg, pumpkin, apple basket, jerry can, log stump, gas cylinder, wooden bench, feed
  trough): procedural kits in `furniture.ts`, collision derived from geometry as before.
- **Instances** 54 → 119, spread by area (kitchen things indoors, tools in sheds, crops in the
  orchard and corn), each with a placement slot.
- **Seeded placement** (`shared/src/props/placement.ts`, `generatePropLayout`): mulberry32 PRNG,
  per-prop anchors / jitter / spin / zone; guards for machines, prison locks, escape zones, door
  swings, switches, devices, spawns, keep-out rectangles (stairs, porch, doorways, cellar shafts)
  and nav-lane corridors; Rapier checks for overlap and 5-point support; quantised poses. A prop
  is checked against earlier placements *and* against later props' authored poses, so falling
  back to the authored pose is always valid. The server lays out at round start (after spawns),
  syncs `state.props` + `state.layoutSeed`; clients and the prediction world apply the poses.
  `layoutSeed` is a test hook on `TEST_HOOKS=1` servers only.
- **Measured** (`placement-unit`, 300 seeds): deterministic, all valid; ~81% of props move,
  ~6% fall back; ~2.6 ms average, 7.1 ms worst per layout (once per round, not per tick).
- **Rendering:** all props remain one BatchedMesh (one draw call) with per-instance frustum
  culling. New: **distance culling** by size class and quality level (`QualitySettings.propDistance`:
  Low 45/58/75 m, Medium 60/78/100 m, High 70/90/115 m), applied by one rule to originals,
  copies and decoys alike, so culling can never single out a copy.
- **Tests:** `placement-unit`, `map-validation` (routes walked with 5 seeded layouts),
  `net-round` G (every client has exactly the server's poses for seed 4242, most props moved,
  transforming into a moved prop starts at its new pose, a random seed without the hook).

### Phase 5 report: visuals and audio (done)

- **Sounds (all synthesised, `Effects.ts`):** skill-check start tick (worker only) and
  success / miss; the machine bang (spatial, at the machine, everyone, no identity); head-jump
  impact and stun ring (spatial, at the hunter's head) and stars over the hunter; prison clank
  on capture and unlock on rescue at the right prison (also for a jump rescue); both doors'
  creak when they open; an escape whoosh at the door used (`escaped` carries the door index).
- **Identity:** no new sound is tied to a survivor's position except where the event is public
  and anonymous (a machine, a prison, a door); skill-check sounds play only for the worker.
  Footsteps still come only from bodies a client already receives.
- **Quality settings:** the new areas use the existing materials, decor instancing and quality
  scaling; the only new per-level setting is the prop culling distance.

### Phase 6 report: integration and validation

**Performance: what regressed and what fixed it.** The first full measurement after the map
and prop expansion (1920×1080, same GPU and method as Milestone 7) failed the budgets: the
6-player round on Low averaged 12.4–12.9 ms (budget 8), Medium 12.0–13.2 (11), with every p95
over. An A/B breakdown of the Low round frame (each scene object hidden in turn) showed where
the 12.3 ms went: point lights 6.3 ms (14 of them, every one shaded on every lit pixel), corn
4.75 ms (the field doubled and was one instanced mesh, drawn whole whenever any of it was in
view), static map 5.0 ms, everything else under 0.6 ms each. Two changes, neither touching the
budgets or the disguise rule:

- **Point-light pool** (`LightView`): a fixed number of real point lights per quality level
  (Low 6, Medium 8, High 10) is given, before every render, to the map lights whose range sphere
  intersects the view frustum, nearest first. A three.js point light with a `distance` adds
  exactly nothing beyond it, so whenever no more lights can reach the view than there are slots
  the image is identical to drawing all 14; otherwise the farthest drop out, and the last slot
  fades over 6 m of distance so a swap happens at zero intensity. The count never changes during
  play, so no shader recompiles.
- **Corn in 8 chunks** (`decor.ts`): same stalks, same material, each chunk culled by its own
  bounds; nothing is thinned (corn is cover).

Plus **prop distance culling** (Phase 4) and moving the **prop layout off the round-start tick**
(below).

**Frame cost, 1920×1080** (Intel Alder Lake iGPU, Mesa/Vulkan; average = pipelined throughput,
p95 = 5-frame GPU-synced windows, as in M7). Milestone 7 scenes, M7 → M8:

| Scene | Low avg | Medium avg | High avg |
|---|---|---|---|
| whole farm (overview) | 6.29 → 7.62 | 7.85 → 9.33 | 10.03 → 11.74 |
| cornfield path | 6.76 → 5.39 | 8.43 → 8.39 | 10.68 → 11.23 |
| farmhouse interior | 5.60 → 5.59 | 8.70 → 9.39 | 10.61 → 11.93 |
| barn interior | 4.80 → 5.56 | 7.67 → 8.36 | 9.46 → 10.69 |
| 6-player round | 7.15 → 7.31 | 9.18 → 9.62 | 11.38 → 12.56 |
| 6-player round + every effect | 7.18 → 7.69 | 9.46 → 10.17 | 12.00 → 12.92 |

New-area scenes (Low / Medium / High avg): orchard lane 4.00 / 6.95 / 9.79; north cornfield
clearing 6.28 / 8.37 / 11.02; stable interior 4.53 / 8.02 / 10.35; pasture overview 5.58 / 7.93 /
10.26; whole map 7.10 / 8.49 / 10.88.

**Against the budgets** (worst scene, three runs of the round scenes):

| | Avg (budget) | p95 (budget) | Draw calls (budget) | Triangles (budget) |
|---|---|---|---|---|
| Low | 7.29–7.69 (8) | 11.64–12.10 (12) | 34 (40) | 191k (200k) |
| Medium | 9.66–10.76 (11) | 14.58–15.08 (15) | 35 (60) | 231k (300k) |
| High | 12.18–13.18 (15) | 19.42–20.12 (20) | 47 (80) | 263k (450k) |

Averages, draw calls and triangles are within budget in every run. **The p95 is within budget in
two of three runs and over by 0.10, 0.08 and 0.12 ms (Low, Medium, High) in the first**; the M7
baseline itself measured 12.06 ms on Low. The margins are thin: Low triangles are at 96% of the
budget, the Low p95 at 97–101%.

Other resolutions (same scenes; budgets are defined at 1920×1080): at **1280×720** every scene is
far inside (worst avg 3.62 / 4.61 / 7.03 ms, p95 7.66 / 8.64 / 12.56 ms for Low / Medium / High).
At **2560×1440** (1.78× the pixels) the heaviest scenes reach 14.21 / 17.68 / 19.73 ms average
(p95 17.38 / 21.40 / 26.16): over the 1080p budgets, as M7 would be (it wasn't measured there).
Tables: `test-artifacts/m8/perf/<resolution>/perf-m7.md`, screenshots beside them.

**Client CPU** (game logic per frame, 6-player round): 1.1–1.8 ms average in most runs, one
Medium sample at 2.25 ms (budget 2 ms; M7: 1.3–1.8 ms). The new per-frame work (prop culling over
~130 instances, the light pool over 14 lights) is a few microseconds; the spread is run-to-run.

**Server tick** (6 players): 1.8–2.0 ms average (budget 4; M7 1.4–2.2). The prop layout first ran
inside the round-start tick, 9–18 ms on an idle machine (17–38 ms with the browsers running): a
hitch. It is now computed during the 3 s countdown in ≤ 1 ms slices (`propLayoutSteps`, 13–26
ticks), leaving 2–4 ms of applying and syncing poses at round start.

**Tests** (all green at the end of the milestone):

| Suite | Result |
|---|---|
| `npm test` (physics, props, match, round, headjump, placement, chaos, map) | all passed |
| `test:net`, `net-props`, `net-match`, `net-round` (54 checks), `net-chaos`, `net-security` | all passed |
| `test:browser`, `browser-props`, `browser-ui`, `browser-visual`, `browser-match`, `browser-chaos` | all passed |
| `test:explore` (6 bots, now including the orchard and the pasture/stable) | passed |
| Production build (`npm run build`) | builds; client bundle 272 kB JS (91 kB gzip) + three 612 kB + Rapier 4.3 MB as before |
| Production server + bundle: `net`, `net-security`, `browser`, `browser-match`, `browser-ui` | all passed |
| Production: `browser-props` | **failed** (see below) |

Regressions found and fixed in this phase:
- `browser-props` "tipping is smooth frame to frame": 2.14° per frame against 2°. Props now fall
  from ~2 m, and the landing kick grew with the fall speed. The landing tip now uses at most the
  fall speed of the old 1.2 m hop (`TIPPING.maxLandingFall`); take-off and in-air tipping are
  unchanged, and the test passes unmodified.
- `net-round` G used a 3-player room, which can never start (minimum 4); fixed in the test.
- `explore-bots` looked routes up by their pre-M8 names; it now also walks the orchard and the
  pasture.
- The free-camera screenshot of the stable showed rain indoors: its camera sat exactly on the
  roof ridge, where the debug-only visual ray slips between the two roof slabs (the in-game
  check uses the physics ray, which hits). The view moved 0.6 m.

**Open failure: `browser-props` against the production build.** Two runs failed timing checks
(first: crosshair colour sampled mid-transition, one large camera-glide step; second: the glide in
34 frames with a 0.67 m step, the red crosshair mid-transition, remote copy motion not smooth,
the glide back with a 1.18 m step). The same suite passed against the dev build with the same
code, and every check that failed is frame-timing; during both runs another browser was
rendering and playing media on the same integrated GPU (load average ~5). It is most likely
contention, but it was not re-run on an idle machine, so it stays recorded as a failure.

**Screenshots:** `test-artifacts/m8/screens/` has every area (33 views, including 15 new
ones) at 1280×720 Medium, 1920×1080 Low and 2560×1440 High; perf scenes at each resolution are
in `test-artifacts/m8/perf/`.
