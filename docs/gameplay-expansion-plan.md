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
