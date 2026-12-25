# Codebase map

Where things live. Important files only; paths are from the repository root.

## I want to change…

| Change | Start at | Also check |
|---|---|---|
| A gameplay number | `shared/src/constants/balance.ts` (`BALANCE`) | unit tests that assert it |
| How a player or prop moves | `shared/src/physics/movement.ts` (`stepMovement`), `shared/src/constants/movement.ts` | `client/src/player/LocalPlayer.ts`, `tests/support/netBot.ts` |
| Which buttons work when | `shared/src/rules.ts` (`allowedButtons`) | server and client both call it |
| A round rule | `server/src/systems/RoundSystem.ts` | `shared/src/constants/balance.ts`, `tests/round-unit.ts` |
| Phases, roles, win conditions | `server/src/systems/MatchSystem.ts` | `NiddyRoom.updateMatch` |
| A synced field | `server/src/schemas/RoomState.ts`, `shared/src/types/player.ts` | `client/src/networking/views.ts`, `VisibilitySystem` |
| A message or event | `shared/src/protocols/messages.ts` | `NiddyRoom`, `client/src/networking/NetworkClient.ts`, `GameSession.onEvent` |
| A HUD element | `client/index.html`, `client/src/ui/Hud.ts`, `client/src/ui/styles.css` | `GameSession.updateHud` |
| An interaction prompt | `GameSession.interactPrompt` | the server rule it advertises |
| A How to play slide or its picture | `client/src/ui/tutorialSlides.ts`, `scripts/how-to-play-shots.ts` | `client/src/ui/Tutorial.ts`, `client/public/tutorial/` |
| A key or pad binding | `client/src/input/bindings.ts` | `client/src/ui/glyphs.ts`, `client/src/ui/tutorialSlides.ts` |
| A prop type | `shared/src/props/catalog.ts`, `shared/src/map/furniture.ts` | `client/src/world/PropView.ts`, `tests/prop-variety-unit.ts` |
| Where players spawn | `server/src/systems/SpawnSystem.ts` (which point), `spawnPoints` / `roleSpawns` in `shared/src/map/farm/farmMap.ts` (the points) | `tests/match-unit.ts`, `tests/map-validation.ts` |
| Where props spawn | `shared/src/map/farm/props.ts`, `shared/src/props/placement.ts` | `tests/placement-unit.ts` |
| A building or area | `shared/src/map/farm/` | `tests/map-validation.ts`, `tests/routes.ts` |
| Machines, prisons, gates positions | `shared/src/map/farm/sitePositions.ts`, `shared/src/map/farm/objectives.ts` | `tests/round-unit.ts` |
| Doors, switches, devices | `shared/src/map/farm/interactives.ts` | `server/src/systems/InteractionSystem.ts` |
| Character look or animation | `client/src/player/CharacterRig.ts` (movement), `blender/scripts/models/survivor.py`, `hunter.py` (body), `client/src/render/flesh.ts` (shader); first-person hands while downed: `client/src/player/CrawlHands.ts`; milking: `client/src/player/milkPose.ts`, `milking.ts` | `client/src/player/RemotePlayer.ts`, `client/src/core/GameSession.ts` |
| Menu music, menu sounds | `client/src/fx/MenuAudio.ts`, `client/src/ui/MenuNav.ts` (`onFeedback`) | [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) |
| A sound | `client/src/fx/mix.ts` (how loud), `client/src/fx/Effects.ts` (when, and distance falloff), `client/src/fx/SoundBank.ts` and `client/public/assets/audio/` (the recordings) | — |
| Lighting, shadows, sky, weather | `client/src/world/Environment.ts`, `client/src/world/ShadowRig.ts`, `client/src/world/LightView.ts`, `client/src/world/LampGlow.ts` (halos, shafts), `client/src/render/weather.ts` (what the weather is), `client/src/world/sky.ts`, `client/src/world/Rain.ts`, `client/src/world/Mist.ts` | `client/src/core/quality.ts`, `client/src/render/shadowFilter.ts` |
| Ground, grass, stones and leaves | `client/src/world/ground.ts`, `client/src/world/decor.ts`, `client/src/world/clutter.ts` | `client/src/core/quality.ts`, `client/src/render/detailTextures.ts` |
| How a model looks | `blender/scripts/models/`, then rebuild ([ASSET_PIPELINE](ASSET_PIPELINE.md)) | `client/src/assets/modelLibrary.ts`, `tests/models-unit.ts` |
| How an animal moves | its view in `client/src/world/`, `client/src/world/gait.ts` (feet) | `blender/scripts/models/dog.py`, `cow.py`, `horse.py`; `client/src/render/flesh.ts` |

## `shared/src/`

| Path | Responsibility | Key exports |
|---|---|---|
| `shared/src/index.ts` | Package entry; add new public modules here | re-exports |
| `shared/src/constants/game.ts` | Rates, capacity, room name, grace periods | `SIM_HZ`, `MAX_PLAYERS`, `PATCH_RATE_MS`, `ROOM_NAME` |
| `shared/src/constants/balance.ts` | Gameplay tunables and round timings | `BALANCE`, `DEFAULT_TIMING`, `FAST_TEST_TIMING` |
| `shared/src/constants/movement.ts` | Movement parameters per form | `HUMAN_MOVE`, `HUNTER_MOVE`, `TRACTOR_MOVE`, `TRUCK_MOVE`, `STAMINA` |
| `shared/src/constants/props.ts` | Prop sizes, tipping, rolling, flags | `PROP_RULES`, `TIPPING`, `ROLLING`, `PROP_FLAG` |
| `shared/src/types/player.ts` | Buttons, `MoveState`, network shapes | `Button`, `MoveState`, `NetRoomState`, `copyMoveState` |
| `shared/src/protocols/messages.ts` | Wire messages and validation | `ClientMessage`, `ServerMessage`, `parseInputMessage` |
| `shared/src/rules.ts` | Input permissions, carry pose | `allowedButtons`, `carryPose` |
| `shared/src/headJump.ts` | Head-jump geometry for the server's rule and the client's cue: crown, reach, how far back the hunter is judged | `headJumpCrown`, `headJumpReach`, `headJumpRewind` |
| `shared/src/social.ts` | Role picks, voice permission, dread curves | `voiceAllowed`, `dreadLevel` |
| `shared/src/physics/world.ts` | Rapier world from a map | `initPhysics`, `createPhysicsWorld`, `collisionFingerprint` |
| `shared/src/physics/movement.ts` | The one movement step, all forms | `stepMovement`, `knockOver`, `applyTipImpulse` |
| `shared/src/physics/pose.ts` | A falling, lying or rolling prop's shape and place, for everything that needs it | `posedCollider`, `poseOffset`, `poseReach` |
| `shared/src/physics/separation.ts` | Bodies pushed apart; solid animals | `addPush`, `blockPush`, `pushBodyAt` |
| `shared/src/physics/doors.ts` | Door leaf colliders | `DoorColliders` |
| `shared/src/physics/tractor.ts` | Tractor dimensions and parked collider | `TRACTOR`, `TractorCollider` |
| `shared/src/physics/truck.ts`, `shared/src/map/truck.ts` | Broken pickup: parked collider and home; its model | `TRUCK`, `brokenTruck` |
| `shared/src/dog.ts` | Farm dog: home, yard, body, what it can be doing | `DOG`, `DogMode`, `dogBody` |
| `shared/src/horses.ts` | The two horses: field, homes, body, what they can be doing | `HORSES`, `HorseMode`, `horsePoint`, `horseBody` |
| `shared/src/cows.ts` | The five cows: stalls, coats, measures, where the stool and the hay go, what E does beside them | `COWS`, `COW`, `CowMode`, `cowStool`, `cowTrough`, `cowInReach` |
| `shared/src/props/catalog.ts` | Prop type definitions | `PROP_TYPES`, `propType` |
| `shared/src/props/physics.ts` | Forms, prop colliders, targeting, fit tests | `formFor`, `PropColliders`, `findTransformTarget`, `findFreeSpot` |
| `shared/src/props/placement.ts` | Seeded per-match layout | `generatePropLayout` |
| `shared/src/map/` | Map primitives, builders, the farm as data | `FARM_MAP`, `wall`, `stairs`, `quantize` |

## `server/src/`

| Path | Responsibility |
|---|---|
| `server/src/index.ts` | Entry: Rapier, transport, room registration |
| `server/src/config.ts` | `PORT`, `HOST`, `SIMULATED_LATENCY_MS`, `TEST_HOOKS` |
| `server/src/rooms/NiddyRoom.ts` | Room lifecycle, message handlers, the tick, state flushing |
| `server/src/rooms/PlayerRecord.ts` | Server-side player record the rules mutate |
| `server/src/schemas/RoomState.ts` | Synced schema; `.view()` marks filtered collections |
| `server/src/physics/PlayerBodies.ts` | Physics world, player and decoy bodies |
| `server/src/voiceIce.ts` | STUN/TURN list and per-player TURN credentials from env |
| `server/src/systems/` | One class per rule area; see [SYSTEMS.md](SYSTEMS.md) |

## `client/src/`

| Path | Responsibility |
|---|---|
| `client/src/main.ts` | App shell, lobby ↔ session, render loop, `window.__niddy` debug hook |
| `client/src/core/GameSession.ts` | One joined room: fixed-step loop, camera, event handling, per-frame HUD |
| `client/src/core/Renderer.ts`, `client/src/core/quality.ts` | WebGL renderer, Low/Medium/High presets |
| `client/src/networking/` | Connection, waiting for a sleeping server (`ServerWake.ts`), server clock, filtered-state adapters (`views.ts`), voice |
| `client/src/player/` | Keyboard and gamepad input, prediction, interpolation, character rig |
| `client/src/input/` | Rebindable actions (`bindings.ts`), active input device (`device.ts`) |
| `client/src/camera/FirstPersonLook.ts` | Pointer lock and look |
| `client/src/ui/` | HUD, lobby, lineup, settings, dialogs, menu navigation, minimap, tutorial |
| `client/src/world/` | Environment and one view class per world feature (props, doors, lights, round, tractor, pickup, dog, horses, cows, the milking stool and bucket) |
| `client/src/render/` | Detail textures, wind, height fog, shadow edges, ambient occlusion, colour grade, post-processing |
| `client/src/fx/` | Particles, audio (recorded sounds), ability effects |
| `client/src/assets/` | Model bundles (`modelLibrary.ts`) and the glTF loader, with code-built fallbacks |

## `tests/`

Suites are named by layer: `tests/*-unit.ts`, `tests/net-*.ts`, `tests/browser-*.ts`,
`tests/perf-*.ts`. `tests/support/netBot.ts` is the headless predicting client shared by the
network suites. See [TESTING.md](TESTING.md).
