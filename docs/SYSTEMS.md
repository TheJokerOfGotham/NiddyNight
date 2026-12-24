# Systems

For each subsystem: entry points, the constraints that are easy to miss, and the tests to run.
Read the one section you need. Behaviour is described at length in the linked README sections.

## Movement and prediction

- **Code:** `shared/src/physics/movement.ts` (`stepMovement`), `server/src/physics/PlayerBodies.ts`,
  `server/src/systems/InputQueue.ts`, `client/src/player/LocalPlayer.ts`, `client/src/player/RemotePlayer.ts`
- **In → out:** input frame + `MoveState` + form → next `MoveState`.
- **Constraints:** deterministic on both sides; new state must be added to the full loop
  ([DATA_FLOW](DATA_FLOW.md#adding-predicted-movement-state)); the server simulates at most one
  input per tick on average (anti-speedhack budget in `InputQueue`); player colliders are sensors,
  so bodies are kept apart by a separate soft push after movement (`shared/src/physics/separation.ts`,
  `BALANCE.bodyPush`; the server pushes every pair, the client predicts its own share and replays it).
  The dog and the horses are solid through the same file (`blockPush`, replayed as `blockX/Z`); a disguised
  player is moved only while moving (`blockPropSpeed`), or an animal would give the disguise away.
  A body that isn't upright has one geometry, `shared/src/physics/pose.ts`: collider, drawing, push,
  aim and outlines all read it, so change it there. After moving a body outside `stepMovement`, put its
  collider back with `placeCollider`, not at the upright height. Slippery shapes (`PhysicsWorld.slippery`)
  are never ground: `slideOff` takes a body off them.
  A prop's one air jump (`airJumped`) comes back only through `setGrounded`, after a move that ended on
  something; `PlayerBodies.setForm` keeps it through form changes. A state that depends on the player's
  situation (crawling, carrying) is picked per step by `moveParams`, never stored on the body.
- **Extend:** a new way of moving is a form (`formFor` in `shared/src/props/physics.ts`) with its own `MoveParams`.
- **Tests:** `test:physics`, `test:prop-physics`, `test:clock`, `test:separation`, `test:solid`; with a server, `test:net`.
- **More:** [README › Multiplayer synchronisation](../README.md#multiplayer-synchronisation)

## Match lifecycle and roles

- **Code:** `server/src/systems/MatchSystem.ts`, `server/src/systems/SpawnSystem.ts` (random spawns), `NiddyRoom.updateMatch`; client `client/src/ui/LineupView.ts`, `client/src/ui/Lobby.ts`
- **State:** phase (`lobby → countdown → preparation → active → ended → lobby`), role picks, winner.
- **Constraints:** spawns are drawn on the server from the map's pools and never announced; a new
  point must pass `test:map`; exactly one hunter pick; roles are locked during a match; `MatchSystem` returns
  events and the room performs the side effects. **Anything with per-round state must be reset on
  both `start` and `reset`, and cleaned up in `NiddyRoom.onLeave`.**
- **Tests:** `test:match`, `test:social`; `test:net-match`, `test:net-lobby`
- **More:** [README › Rounds and roles](../README.md#rounds-and-roles)

## Round: objectives, capture, escape

- **Code:** `server/src/systems/RoundSystem.ts`; sites in `shared/src/map/farm/objectives.ts`; client `client/src/world/RoundView.ts`
- **State:** machine and gate progress, channels, skill checks, carrying, prisons.
- **Edge cases:** interrupted machine/gate work is kept, imprison/rescue restart (a pick-up is a single press; another press away from a prison puts the survivor down, still downed, with their get-up time restarted); skill
  checks are judged by input sequence number, not arrival time; a second capture eliminates;
  disconnects while working, carrying or captured.
- **Constraints:** E is shared by several systems; priority is decided in `NiddyRoom.simulate`.
- **Tests:** `test:round`; `test:net-round`
- **More:** [README › Objectives](../README.md#objectives), [Downed, capture and rescue](../README.md#downed-capture-and-rescue), [Escape](../README.md#escape)

## Props and disguises

- **Code:** `server/src/systems/PropSystem.ts`, `server/src/systems/PropActions.ts`, `shared/src/props/`;
  client `client/src/world/PropView.ts`, `client/src/world/PropFx.ts`
- **State:** `PropSystem` is the only writer of who copies what.
- **Constraints:** originals never move; one copier per original; the transform is
  server-confirmed, not predicted; copies and decoys must look and serialise identically; all
  props render in one `BatchedMesh` with no special material for player-controlled ones.
- **Tests:** `test:props`, `test:prop-physics`, `test:prop-variety`; `test:net-props`, `test:net-prop-variety`
- **More:** [README › Props](../README.md#props-catalogue-and-instances), [Transformation lifecycle](../README.md#transformation-lifecycle-copies)

## Combat, health and head-jump

- **Code:** `server/src/systems/CombatSystem.ts`, `server/src/systems/HealthSystem.ts`, `server/src/systems/HeadJumpSystem.ts`, `server/src/systems/PingMeter.ts` (each player's ping), `server/src/systems/MotionHistory.ts` (where bodies were); head-jump geometry in `shared/src/headJump.ts`; orchestration in `NiddyRoom.swing` / `hurt`
- **State:** swing cooldown, human and disguise health pools, stun (in the hunter's `MoveState.stun`).
- **Constraints:** a swing's broadcast is identical for a wall, a prop, a decoy or a survivor;
  only the hunter is told what a survivor or decoy they hit has left (`NiddyRoom.reportHits`, `seenByHunter`;
  drawn by `client/src/ui/HitHealth.ts`): a copy's disguise pool, the same as a decoy's hit for hit, or in human
  form health as if they had drunk no milk; a disguise takes all damage and its break costs a fixed penalty
  (`HealthRules.hurt`); transforming never refills health nor mends a worn disguise (`propWear`); head-jump is a crossing test because colliders are
  sensors, against the hunter now or as the jumper saw them (interpolation delay plus the jumper's
  measured ping, at most `BALANCE.headJump.maxPingTicks`; the client's landing cue uses the same functions); a swing is swept over the target's last `BALANCE.melee.sweepTicks` server ticks (a
  fixed window, never client-claimed), moved back by the hunter's ping as the server measured it (at most
  `maxPingTicks`), and still needs the target in sight now.
- **Tests:** `test:match`, `test:headjump`, `test:prop-physics`; `test:net-match`, `test:net-lag`
- **More:** [README › Hunter and combat](../README.md#hunter-and-combat), [Head-jump](../README.md#head-jump)

## Abilities

- **Code:** `server/src/systems/AbilitySystem.ts`; burst and the slam's start and recovery live in the shared movement step (the server resolves the shockwave on the tick it starts); client `client/src/fx/AbilityFx.ts`
- **Constraints:** scan results are `{count, quadrants}` and nothing more; scan and slam both
  measure 3D distance from the hunter's body centre (the slam also needs line of sight, the scan
  doesn't), and the slam's visuals show its real radius; decoys are bodies in
  `PlayerBodies` with no input and are removed on round end and owner leave. A decoy has the disguise pool of
  the prop it copies, as worn as its owner's; the hit that empties it destroys it (`RoundSystem.down`).
- **Tests:** `test:chaos`; `test:net-chaos`
- **More:** [README › Abilities](../README.md#abilities-milestone-6)

## Press-E interactions

- **Code:** `server/src/systems/InteractionSystem.ts` (doors, light switches, distraction devices),
  `server/src/systems/PropActions.ts` (cupboards, birdhouses); client `client/src/world/DoorView.ts`, `client/src/world/LightView.ts`, `client/src/world/DeviceView.ts`
- **Constraints:** range, floor and line of sight judged on the server; a door won't move through
  a player; door colliders exist in both the server and the prediction world.
- **Tests:** `test:chaos`, `test:prop-variety`; `test:net-chaos`
- **More:** [README › Environment](../README.md#environment-doors-lights-distractions)

## Tractor

- **Code:** `server/src/systems/TractorSystem.ts`, `shared/src/physics/tractor.ts`, `stepVehicle` in
  `shared/src/physics/movement.ts`, client `client/src/world/TractorView.ts`
- **Input:** direction buttons, or `MoveInput.drive` (analog throttle and steering, from
  `client/src/player/padDrive.ts`); `stepVehicle` reads either.
- **State:** one tractor per room: parked pose, driver, fuel; `tractorUsed` per survivor per round.
- **Constraints:** while driven, the driver's body *is* the tractor (`TRACTOR_FORM`, the parked box turned
  with its heading; `driving` flag); while parked it is a solid `TractorCollider` on both sides. Every way a ride can end has
  to park it and place the driver. Warm-up rides are unlimited. The public `tractor*` pose is only
  written while parked: never put the live position of a driven tractor in room state.
- **Tests:** `test:tractor`; `test:net-tractor` (needs a `TEST_HOOKS=1` server)
- **More:** [README › Tractor](../README.md#tractor)

## Broken pickup

- **Code:** `server/src/systems/TruckSystem.ts` (extends `TractorSystem` through its `VehicleSpec`),
  `shared/src/physics/truck.ts`, `shared/src/map/truck.ts` (model), client `client/src/world/TruckView.ts`
- **State:** one per room: parked pose, driver, `dead`; the life left is the driver's `tractorFuel`.
- **Constraints:** the tractor's, plus: every way a ride can end kills the engine (`parked()`), for
  everyone, until the round resets (in the lobby, `BALANCE.truck.warmupRestTicks`). Its body form is
  `TRUCK_FORM`, chosen by the `driving` and `truck` body flags together. `DIE_BANGS` / `DIE_HOOD` in
  `TruckView` keep time with the `truck_die` recording: change them together.
- **Tests:** `test:truck`; `test:net-truck` (needs a `TEST_HOOKS=1` server); leak checks in `test:net-security`
- **More:** [README › The broken pickup](../README.md#the-broken-pickup)

## Farm dog

- **Code:** `server/src/systems/DogSystem.ts` (moves as a `GroundAnimal`), wired by `NiddyRoom.updateDog` / `groundObstacles` / `dogBite`;
  `shared/src/dog.ts` (`DOG`, `DogMode`), numbers in `BALANCE.dog`; client `client/src/world/DogView.ts`,
  `Effects.dog`, `Hud.flashBite`
- **State:** one per room: position, heading, mode, bark and bite counters (synced in `dogs`); its target
  is server only. Reset on match `start` and `reset`.
- **Constraints:** it must never tell a copy or decoy from an original: they are all obstacles, and a
  disguised survivor is a target only while moving. Its position is gated (`VisibilitySystem.perceives`),
  because a chase shows where a survivor is. The ground grid comes from the static map, once per process.
- **Tests:** `test:dog`; `test:net-dog` (needs a `TEST_HOOKS=1` server)
- **More:** [README › The farm dog](../README.md#the-farm-dog)

## Horses

- **Code:** `server/src/systems/HorseSystem.ts` (one per horse, a `GroundAnimal` like the dog), wired by
  `NiddyRoom.updateHorses` / `tryHorse` / `holdRider` / `animalBodies`; `shared/src/horses.ts` (`HORSES`, `HorseMode`,
  `horsePoint`), numbers in `BALANCE.horse`; client `client/src/world/HorseView.ts` (also the droppings),
  `client/src/player/riding.ts` (a rider on the horse; our own body in first person), the `riding` pose and
  `thrown` action of `CharacterRig`, `GameSession.updateRider`, `Effects.horse` / `thrownOff` / `fallen`
- **State:** position, heading, mode and a neigh counter per horse (synced in `horses`). Reset on match
  `start` and `reset`. A rider's body flag `riding` (horse index + 1) means the server holds the body on the
  horse: their inputs are still acknowledged but do nothing, and `LocalPlayer` doesn't step. The throw is
  ordinary, predicted movement again: velocity plus stun on the rider's `MoveState`. `holdRider` takes the
  fall's `throwDamage` as it throws a survivor in an active round; the client flashes red on landing.
- **Constraints:** horses see people in human form only, treat copies and decoys as the obstacles the
  originals are, and block a disguised player only while that one moves; otherwise they would give a
  disguise away. Gated like the dog. `LANDED_MS` in `GameSession` (the thump) follows the flight that
  `BALANCE.horse` gives. The two keep `APART` from each other by refusing the step, because
  paths are laid round where the other one *was*.
- **Tests:** `test:horse`; `test:net-horse` (needs a `TEST_HOOKS=1` server)
- **More:** [README › The horses](../README.md#the-horses)

## Cows

- **Code:** `server/src/systems/CowSystem.ts` (one per cow: moods, moos, hay), wired by `NiddyRoom.updateCows` /
  `tryCow` / `holdMilker` / `stopMilking`; `shared/src/cows.ts` (stalls, coats, measures, `cowInReach`), numbers in
  `BALANCE.cow` and `BALANCE.milk`; `takeDamage` in `HealthSystem.ts`; client `client/src/world/CowView.ts`,
  `client/src/world/MilkingSet.ts` (stool, bucket, milk, and the clock of it), `client/src/player/milkPose.ts` (timing and
  bucket path, shared by the set and the rig), `client/src/player/milking.ts` (first person), the `milk` pose of
  `CharacterRig`, `GameSession.updateMilkingSets` / `updateMilker`, `Hud.setMilkHealth`, `Effects.moo` / `squirt` / `gulp` / `hay` / `tap`
- **State:** mode and moo counter per cow (synced in `cows`); `milking` (cow index + 1) and `drinking` on the body;
  `milkHealth`, `milked`, `milkProgress` in the team record. All reset on match `start` and `reset`; a milker who
  leaves frees the cow. While `milking`, the server holds the body on the stool as it holds a rider, but a fresh
  press of a movement key, jump or E gets them up.
- **Constraints:** a cow reacts to the hunter only; `CowSystem` is never even given anyone else. `cows` is gated for
  survivors too, because a restless cow gives the hunter's place away. Any new source of damage must go
  through `takeDamage`, or it skips the disguise and the milk. The cows' colliders are part of the map (`dairy.ts`, plain boxes, so
  headings are north or south only), and `placementKeepOut` keeps seeded props off them and their stools. The stool
  and bucket of a milking are not props: the loose ones may be players.
- **Tests:** `test:cow`; `test:net-cow` (needs a `TEST_HOOKS=1` server)
- **More:** [README › The cows](../README.md#the-cows)

## Voice and hunter proximity

- **Code:** `server/src/systems/VoiceSystem.ts`, `server/src/voiceIce.ts`, `shared/src/social.ts`, `client/src/networking/VoiceChat.ts`
- **Data:** audio is peer to peer; the server only decides permitted pairs and relays signalling.
  Proximity is a coarse level sent only to the affected survivor.
- **Constraints:** never relay between a pair that isn't allowed; TURN secrets stay on the server.
- **Tests:** `test:social`; `test:net-lobby`, `test:browser-voice`
- **More:** [README › Voice chat](../README.md#voice-chat), [Hunter proximity](../README.md#hunter-proximity-survivors-only)

## Visibility (anti-cheat)

- **Code:** `server/src/systems/VisibilitySystem.ts`, `.view()` fields in `server/src/schemas/RoomState.ts`
- **Constraints:** default to not sending. A new per-player field goes in `bodies` or `teams`
  unless every client, including the hunter, may know it. An event with a position that may
  belong to a copy or decoy goes through `NiddyRoom.sendPropEvent`, not `sendEvent`.
- **Tests:** `test:net-security`
- **More:** [network security audit](milestone-7-network-security.md)

## Map and prop placement

- **Code:** `shared/src/map/`, `shared/src/props/placement.ts`
- **Constraints:** data only, no renderer types; layouts are deterministic from a seed and must
  keep routes, sites, doors and spawns clear.
- **Tests:** `test:map`, `test:placement`; `test:browser-props` for collision parity
- **More:** [README › The farm](../README.md#the-farm)

## Rendering and audio

- **Code:** `client/src/core/Renderer.ts`, `client/src/world/`, `client/src/render/`, `client/src/fx/`
- **Constraints:** visuals are self-made, from code and Blender scripts ([ASSET_PIPELINE](ASSET_PIPELINE.md)), and sounds are recordings with credits ([ASSETS](ASSETS.md)); characters cast the same moon shadow on every setting (`client/src/world/ShadowRig.ts`), so none gives a player away more than another; quality-dependent work reads
  `QUALITY_PRESETS`; avoid per-frame allocations and new draw calls. A sound's level is set only in `client/src/fx/mix.ts` (LUFS), never as a
  gain where it is played; `npm run audio:levels` after changing a recording.
- **Tests:** `test:browser-visual`; `test:perf-m7` for performance-sensitive work
- **More:** [README › Rendering and performance](../README.md#rendering-and-performance), [Atmosphere and audio](../README.md#atmosphere-and-audio)

## UI

- Fully specified in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md); [rules/ui.md](../.claude/rules/ui.md) loads for UI files.
- **Tests:** `test:browser-ui`, `test:gamepad`
