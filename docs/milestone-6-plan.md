# Milestone 6 plan: chaos, abilities and environmental interactions

Written after auditing the Milestone 1–5 code, before implementation.

## Audit: what exists and what can be reused

| System | Where | Reuse for M6 |
|---|---|---|
| Fixed-step server sim, input frames with button bits | `NiddyRoom.simulate`, `shared/protocols/messages.ts` | Abilities are two new button bits (Q, F), so they arrive at the exact tick and are deduplicated with the inputs. No new client→server message. |
| Shared movement step, client prediction and reconciliation | `shared/physics/movement.ts`, `LocalPlayer` | Burst and the slam's wind-up/recovery are movement, so they go in the shared step (predicted, server-authoritative, no rubber-banding). |
| Input rules per role/status/phase | `shared/rules.ts` | Extended for the ability bits (downed, captured, spectators, lobby, held hunter). |
| Prop copies: forms, colliders, BatchedMesh copies | `props/physics.ts`, `PlayerBodies`, `PropView` | A decoy is a copy without a player: a prop-form body in `PlayerBodies`, drawn as a copy in `PropView`. Swings, slam knockback and tipping reuse the player code path. |
| Combat (cone, LOS, knockback, tip impulse) | `CombatSystem` | Swings also consider decoys; the slam reuses LOS and knockback. |
| Round channels (hold E), downed, capture, rescue, escape | `RoundSystem` | Capturing a "downed" decoy reveals it. Anti-camping scales rescue and escape times through modifiers. |
| Static map geometry, point lights | `map/*`, `Environment`, `staticGeometry` | Map gains doors, light groups, switches and distraction devices as data, shared by both sides. |
| Prop collider refresh (Rapier BVH needs a step) | `PropColliders.refresh` | Same pattern for door colliders. |
| Effects (pooled bursts, WebAudio synthesis) | `client/fx/Effects.ts` | Extended with a master volume, ambience, thunder, machinery and ability sounds; bursts pooled as before. |
| Performance budget | `test-artifacts/m6/perf-before.txt` | ~4.5–6.7 ms frames on the iGPU at 1080p, 7–14 draw calls. M6 must stay within a few draw calls and no per-frame allocations. |

## Controls

| Key | Hunter | Survivor |
|---|---|---|
| Q | **Prop Scan** | **Decoy** (while disguised) |
| F | **Ground Slam** | **Burst** (while disguised) |
| E (press) | Doors, light switches | Doors, light switches, distraction devices |
| E (hold) | Capture (unchanged) | Objectives, rescue (unchanged) |
| M / pause menu slider | Mute / volume | Mute / volume |

A "hold" channel always wins over a "press" interaction, so a door next to a downed survivor never steals the capture.

## Hunter abilities

**Prop Scan (Q).**
- **Server check:** the hunter is alive, the phase is active, the cooldown is over, and no slam is in progress.
- **What it counts:** active survivors who are disguised and within 10 m (3D) of the hunter. Ordinary props, decoys, human-form, downed and captured survivors are never counted.
- **What the hunter gets** (a private message, nothing else): `{ count, quadrants }`. `quadrants` is a 4-bit mask (front / right / back / left relative to where the hunter faced) marking which sectors held at least one detection. No positions, no ids, no distances. The HUD shows a radar ring with lit sectors for 3 s, then it's gone.
- **What survivors get:** a personal event, "The hunter scanned" plus "you were detected" only for those who were. Nobody is told where the hunter is.
- **What everyone sees:** a translucent pulse sphere around the hunter's model, driven by a public `scanTick` field (the hunter's model is visible anyway). There is also a quiet sonar sound.
- **Balance:** 25 s cooldown. The result says roughly *where to look*, never *which prop*: decoys and ordinary props in the same sector still have to be checked.

**Ground Slam (F).**
- **Timing:** 0.6 s wind-up, during which the hunter can't move, and a red danger ring of the real radius is shown to everyone; then the shockwave; then 0.8 s of recovery, still unable to move or swing. 18 s cooldown.
- **Prediction:** the wind-up and recovery lock is part of the shared movement step (`skillTicks` / `skillCd` in the move state), so the hunter's client predicts it exactly.
- **Shockwave (server):** affects active, unprotected disguised survivors and decoys within 4.5 m, whose centre the slam point can see (LOS through the physics world; walls and closed doors block it). Each is knocked back 6.5 m/s outward with a 4 m/s hop and a strong tip impulse, and takes 10 damage. The slam never downs: health stops at 1. Damage interrupts channels like a hit.
- **Evading:** in 0.6 s a large prop covers about 1.7 m, a small one 2.5 m, and a burst covers more. A prop at 3 m from a winding-up hunter can get clear (tested).
- **Visuals:** dust ring, camera shake nearby, light flicker within 12 m, thump. All driven by the public `skillTicks` of the hunter's state, so they line up with interpolation.

No third ability: two detection-style tools would overlap, so the optional "tracking" ability is deferred.

## Survivor abilities

**Decoy (Q, while disguised).**
- **What it is:** a stationary copy of the prop you are disguised as, placed 1.3–2.4 m beside you on solid ground, where it fits. It never goes on stairs, in door swings, within 1.8 m of an objective or the cage lock, in the cage, or in the escape zone.
- **Physics:** like player copies, a decoy is a sensor, so it never blocks anyone. It is simulated with the same movement step (no input), so a swing or slam knocks it back and tips it exactly like a disguised player. After 100 damage it freezes like a downed player.
- **What reveals it:** only the hunter spending a capture channel on it. The decoy then crumbles and the hunter (and the owner) are told "It was a decoy".
- **Network:** decoys are synced as `{ type, x, y, z, heading, tiltX, tiltZ }`, with no owner field. The hunter's HUD no longer distinguishes "down" from "active" survivors (it shows "in play"), so a downed decoy isn't given away by a counter.
- **Limits:** 45 s lifetime, 20 s cooldown, 1 active per survivor, 2 per survivor per round, 6 active in the room. Removed when the owner leaves and at round end.

**Burst (F, while disguised).**
- **What it does:** 0.3 s at 2× the prop's walk speed, in the input direction (or facing, with no input). It must start on the ground, and has a 6 s cooldown.
- **Why it's safe:** it is part of the shared movement step, so the character controller still collides and walls can't be passed. Speed is bounded (tested per size class).
- **Who can't use it:** downed survivors have no buttons, and captured, escaped and spectating players aren't simulated.
- **Cue:** a small dust puff and a whoosh, played from the snapshot's `skillTicks`.

## Environmental interactions

All are map data in `shared/src/map/farm/interactives.ts`, validated in `map-validation`, and server-authoritative.

**Doors** on five openings: farmhouse front, farmhouse west, bedroom 1, barn east and barn north.
- **Choice of openings:** the farmhouse east door and the barn's big west doors stay open archways, so no building can ever be sealed.
- **Toggling:** E press within 1.7 m, with line of sight. 0.5 s toggle cooldown per door.
- **Collision:** a door has a closed-leaf collider and an open-leaf collider (swung 90° inward), each enabled only in its state. The visual swing takes 0.3 s. *(Implementation note: the barn back door opens outward. Inward, its leaf closed a narrow pocket beside the loft stairs, which the exploration bots caught.)*
- **Anti-trap:** a door refuses to close, or to open, onto a player or decoy standing in the swept leaf. Doors are never locked, and anyone can open them from either side.
- **Sync:** door state is in the room state. Both server and client keep the colliders in their physics worlds, so prediction respects doors.
- **Reset:** every door starts the round open.

**Lighting controls:** three switch boxes, each owning one light group.
- The groups: **farmhouse breaker** (the farmhouse lamps and lit windows), **barn light switch** (barn lamp), **silo yard floodlight**.
- E press toggles the group. A light switched off comes back on by itself after 40 s, with a 2 s flicker. There is a 10 s cooldown per switch.
- Moonlight and ambient light are untouched, so it gets darker, never pitch black.
- Lights also flicker briefly on events: an objective done (nearby group), the gate opening (all groups), a capture (barn), a slam (nearby).
- **Sync:** state `{ on, until, flickerUntil }` per group. The flicker pattern is a deterministic function of the server tick, so everyone sees the same flicker.

**Distractions:** survivors only, with E press at the device.
- **Farm bell** (yard): heard across the farm.
- **Barn tractor** (existing model): sputters for 6 s with smoke; heard within 35 m.
- **Crate stack** (silo yard, visual only): topples with a crash, then resets after 30 s; heard within 28 m.
- **Delay:** the device goes off 3 s after it's rigged, so the survivor has left before it fires; the event never names who rigged it.
- **Limits:** 45 s device cooldown, 20 s per-survivor cooldown, and 4 uses per device per round.
- **Sync:** `firedTick` per device. Clients play it only when within its hearing radius.

## Anti-camping

Two server-side "watch" meters fill while the hunter lingers near a site that matters, and drain at half speed when they leave.

| Site | Counts when | Radius | Fills in | When full ("guarded") |
|---|---|---|---|---|
| Barn cage | someone is caged | 9 m of the cage | 15 s | Survivors are alerted "The hunter is guarding the cage — the lock is loosening". Rescue takes half as long (2.5 s). The cage timeout is paused for the caged. |
| Escape gate | the gate is open | 12 m of the zone | 20 s | Survivors are alerted "The hunter is guarding the gate". Escaping takes half as long (1.5 s). The hunter's scan cooldown stops recovering. |

- **Ending:** the "guarded" state ends when the meter drains below 40% (hysteresis, so it doesn't flicker).
- **Hunter feedback:** the hunter sees their own meter as a warning bar.
- **Why it's balanced:**
  - The hunter can still defend. Rescue is still a channel that any hit interrupts, and a swing comes every 0.75 s. Escape still needs 1.5 s standing in the zone, and a hit or slam knocks a prop out of it, resetting the timer.
  - Nothing is automatic: no free rescue, no teleport, no guaranteed escape.
  - What camping costs the hunter is information (survivors learn where they are) and tempo (rescue/escape windows shrink, scan stops recharging).
  - The distraction devices (bell, tractor, crates) give survivors a way to pull an unsure hunter elsewhere.

## Atmosphere and audio

All WebAudio, synthesised, with no downloads, through one master gain.
- **Ambience and thunder:** a quiet wind bed. Distant thunder is server-timed (random 45–100 s), so everyone hears it together, with a lightning flash (a 120 ms hemisphere-light boost).
- **Machinery:** a localized hum at completed generator and auger stations (distance attenuated, at most 2 sources).
- **Effects:** flickering light groups; dust for the slam; and sounds for scan, decoy (heard only by the owner and those nearby), burst, doors, switches, bell, tractor and crates.
- **Volume:** a slider in the pause menu and M to mute, remembered in `localStorage` (guarded).
- **Pooling:** particles stay pooled (10 bursts), and a fixed set of meshes is reused (danger ring, scan sphere, door leaves, crates, bell). Nothing is allocated per frame.

## Networking and security

- **New server messages:**
  - `scan` (hunter only, `{count, quadrants}`);
  - `camp` (hunter only, own meter);
  - more `event` kinds, each targeted (scan warnings personal; decoy found to hunter and owner; guarded alerts to survivors; distractions in hearing range).
- **New state:**
  - per player: `skillCd`, `skillTicks`, `abilityReadyTick`, `decoysLeft`, `scanTick`;
  - room: `decoys` (no owner), `doors`, `lights`, `devices`, `cageGuarded`, `gateGuarded`.
- **Server owns everything:** cooldowns, targets, positions, lifetimes, door and light states, meters.
- **Handled cases:**
  - Simultaneous requests are resolved in tick order.
  - Stale or duplicate frames are already dropped by seq.
  - A disconnect removes decoys and channels; reconnecting resyncs everything from state.
  - A round ending clears decoys, resets doors, lights and devices, and cancels slams.
- **Known limitation (unchanged):** every client receives every player's position and prop id, so a modified client could still tell copies from originals.

## Balance

All new values go in `BALANCE.abilities`, `BALANCE.environment`, `BALANCE.camping` and `BALANCE.atmosphere` in `shared/src/constants/balance.ts`.

## Tests

- **Unit, `tests/chaos-unit.ts`:**
  - scan (detection rules, decoys and ordinary props ignored, cooldown, roles, phases, result shape);
  - slam (radius, LOS, damage floor, evadable, cooldown, held during wind-up);
  - decoy (placement rules, limits, expiry, hits identical, capture reveal);
  - burst (speed bound, walls, cooldown, sizes);
  - doors (toggle, both colliders, anti-trap, range/LOS, hold-channel priority);
  - lights (toggle, auto-restore, cooldown);
  - distractions (delay, cooldowns, limits, survivors only);
  - camping meters (fill, drain, hysteresis, rescue/escape scaling, timeout pause, hunter can still interrupt).
- **Map validation:** door leaves clear of geometry and props in both states; routes still walkable with doors open; switches and devices reachable.
- **Network, `tests/net-chaos.ts`:**
  - six real clients;
  - every ability over the protocol, plus leak checks: who receives what, and that no message carries survivor positions or decoy owners;
  - prediction agreement for burst, slam and doors;
  - reconnect during abilities;
  - latency and packet loss.
- **Browser, `tests/browser-chaos.ts`:** hunter and survivor pages plus 4 bots, with real keys and screenshots.
- **Regression:** all existing suites, on dev and on the production build. Performance before and after, with effects active.

## Out of scope / deferred

- The third hunter ability (tracking).
- Per-client state filtering against modified clients.
- Physical (colliding) crate-stack debris.
- Locked doors.
