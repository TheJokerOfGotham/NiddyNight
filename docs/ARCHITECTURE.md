# Architecture

How the parts fit together and what must stay true. Long-form explanations of individual
mechanisms are in [README › Architecture](../README.md#architecture); per-subsystem detail is in
[SYSTEMS.md](SYSTEMS.md).

## Module boundaries

```mermaid
flowchart LR
  subgraph shared["shared/ (@niddynight/shared)"]
    C[constants + BALANCE]
    M[map data + prop catalogue]
    P[stepMovement + Rapier helpers]
    R[rules + wire protocol + types]
  end
  subgraph server["server/"]
    Room[NiddyRoom] --> Sys[systems/*]
    Room --> Schema[schemas/RoomState]
    Sys --> Bodies[physics/PlayerBodies]
  end
  subgraph client["client/"]
    Main[main.ts] --> Sess[GameSession]
    Sess --> Net[networking/*]
    Sess --> LP[LocalPlayer / RemotePlayer]
    Sess --> W[world/* + fx/*]
    Sess --> UI[ui/*]
  end
  server --> shared
  client --> shared
  Net <-- "Colyseus WebSocket" --> Room
  Net <-. "WebRTC audio, peer to peer" .-> Net
```

- `shared/` imports neither `client/` nor `server/`, and no DOM, Three.js or Colyseus.
- `client/` and `server/` never import each other. They meet at `shared/` and the wire.
- Gameplay systems in `server/src/systems/` hold the rules and know nothing about the transport;
  `NiddyRoom` feeds them inputs and turns their results into state and messages. That is what
  lets the unit suites run them without a server.

## Initialisation

- **Server:** `server/src/index.ts` loads Rapier (`initPhysics()`), then registers `NiddyRoom`.
  Each room's `onCreate` builds its own physics world from `FARM_MAP` and constructs every system.
- **Client:** `client/src/main.ts` loads Rapier, builds the renderer and environment (the farm
  renders behind the title screen), and creates a `GameSession` per joined room.

## The server tick

`NiddyRoom.simulate()`, 60 Hz. Order matters; read it before inserting work.

1. Per player: consume queued input frames → `stepMovement`, copy the result to the `PlayerRecord`.
   Then `separateBodies`: bodies that overlap are pushed apart (`BALANCE.bodyPush`, `shared/src/physics/separation.ts`),
   and anyone (a driver too) inside the dog or a horse is put back outside (`blockByAnimals`).
2. Flush prop changes; step decoys; expire abilities.
3. Hold carried survivors on the hunter; detect head-jumps (needs every body to have moved, and this tick recorded in `MotionHistory`).
4. `RoundSystem.update`: channels, skill checks, capture, escape. Health regeneration.
5. Press-E, in priority order: a channel already took it → tractor → pickup → horse → cow (milk or hay) → door/switch/device → cupboard/birdhouse.
6. Tractor and pickup fuel; the farm dog; the horses; the cows and whoever is milking; match phase transitions; voice permissions; hunter proximity.
7. Mirror records into schema state, then update each client's `StateView`.

## State ownership

| State | Owner (only writer) | Synced as |
|---|---|---|
| Player rules state | `PlayerRecord` on the server, mutated by systems | split into `players` (public), `bodies`, `teams` (filtered) |
| Movement | shared `stepMovement()` over a `MoveState` | `bodies` |
| Who copies which prop | `PropSystem` | never directly; `bodies.prop` or anonymous `entities` |
| Match phase, roles | `MatchSystem` | root fields, `players.role` |
| Objectives, prisons, gates | `RoundSystem` | root arrays |
| Doors, lights, devices | `InteractionSystem` | root arrays |
| Tractor pose and driver | `TractorSystem` | root `tractor*` fields |
| Pickup pose, driver and dead engine | `TruckSystem` | root `truck*` fields |
| The dog's pose and mode | `DogSystem` | gated `dogs` map |
| The horses' poses and modes | `HorseSystem`, one each | gated `horses` map |
| The cows' moods and moos; who is milking | `CowSystem`, one each; `NiddyRoom.holdMilker` | `cows` map, gated by earshot for everyone in a round; body flag `milking` |
| Voice permissions | `VoiceSystem` | per-client `voice_peers` message |
| Visibility | `VisibilitySystem` | each client's `StateView` |
| Camera, effects, UI, settings | client only | not synced |

## Invariants

Breaking one of these produces bugs that typecheck fine and often pass a casual playtest.

1. **The server is authoritative.** Clients send input and intent. Hits, damage, capture,
   transforms, interactions and timers are decided from server state.
2. **Client and server run the same movement.** Anything that changes how a player moves goes in
   `shared/` and reads only `MoveState`, the input, the form and the collision world.
3. **A new `MoveState` field must travel the whole loop**, or prediction diverges silently. See
   [DATA_FLOW › Adding predicted state](DATA_FLOW.md#adding-predicted-movement-state).
4. **Information hiding is enforced by not sending.** Anything secret for some role stays out of
   public state, public events and broadcast messages. Hiding it in the UI is not enough. Copies
   and decoys must remain indistinguishable on the wire and on screen.
5. **Collision inputs are bit-identical in Node and Chromium.** Trig-derived collision values go
   through `quantize()` (`shared/src/map/geometry.ts`). `test:browser-props` compares a fingerprint.
6. **One map definition** feeds render meshes, server colliders and prediction colliders.
7. **A collider added or removed outside the normal step is invisible to Rapier scene queries
   until the query structures refresh.** Follow `PropColliders`, `DoorColliders`, `TractorCollider`.
8. **The same input rules on both sides:** `allowedButtons()` in `shared/src/rules.ts`.
9. **Gameplay numbers live in `shared/src/constants/`** (mostly `BALANCE`), in ticks at `SIM_HZ`
   where they are durations.
10. **Client input is untrusted.** Every new client message is validated in its handler.
11. **Test hooks exist only behind `TEST_HOOKS=1`** (`config.testHooks`).
12. **Performance budgets exist** for integrated GPUs, with little headroom. See
    [README › Rendering and performance](../README.md#rendering-and-performance).

## Structural risks

- `client/src/core/GameSession.ts` (~2,260 lines) and `server/src/rooms/NiddyRoom.ts` (~1,270
  lines) are where most features meet, and where concurrent branches are most likely to conflict.
  Put new rules in a system class and new client visuals in their own view class where possible.
- CI (`.github/workflows/ci.yml`) runs typecheck, unit tests and the build only. Network and browser suites run when a developer or agent runs them.
- State is in-memory and room codes are unique per process: one server process only.
