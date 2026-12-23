# Data flow

## One input, end to end

```mermaid
sequenceDiagram
  participant I as Keyboard / gamepad
  participant S as GameSession + LocalPlayer
  participant R as NiddyRoom (60 Hz)
  participant Y as Systems
  participant V as VisibilitySystem
  participant O as Other clients
  I->>S: button bits + yaw/pitch
  S->>S: stepMovement() now (prediction), plus its own body push, keep both as pending
  S->>R: "input" (2 frames per message, ~30 msg/s)
  R->>R: parseInputMessage → InputQueue → allowedButtons
  R->>Y: stepMovement, push overlapping bodies apart, then rules (props, combat, round, ...)
  Y-->>R: mutated PlayerRecords + events
  R->>V: copy records to schema, recompute each StateView
  R-->>S: filtered patch (30 Hz) with ack
  R-->>O: their own filtered patch
  S->>S: reconcile: reset to server state, replay inputs (and their pushes) after ack
  O->>O: RemotePlayer interpolates 100 ms in the past
```

## Where data originates and lives

| Data | Origin | Lives in | Lifetime |
|---|---|---|---|
| Map, prop types, balance | source code in `shared/` | compiled into client and server | build |
| Prop layout | seed chosen by the server during countdown | server props; `state.props` + `layoutSeed` | one match |
| Player rules state | server systems | `PlayerRecord` | while in the room (10 s reconnect grace) |
| Objectives, doors, lights, tractor, pickup | server systems | root schema state | reset each round |
| Farm dog | `DogSystem` | gated `dogs` map | reset each round |
| Horses | `HorseSystem` | gated `horses` map | reset each round |
| Cows | `CowSystem` | `cows` map, gated by earshot | reset each round |
| Milk health, milked this round | `NiddyRoom.holdMilker`, `takeDamage` | gated `teams` map | reset each round; health gone when downed |
| Disguise health; its wear after reverting | `takeDamage`, `HealthRules` | gated `teams` map (`propHealth`); wear on `PlayerRecord` only | the disguise; wear until mended, a break, a respawn or going down |
| One-off happenings (hit, thunder, birds) | server | messages only, not state | instant |
| Voice audio | microphones | peer-to-peer WebRTC | never on the server |
| Player preferences | the player | browser `localStorage` | persistent |

Nothing is persisted on the server. A restart drops every room.

## State or event?

- **State** (schema) if a client joining or reconnecting later must see it: a door is open.
- **Event** (`ServerMessage.Event`) if it only matters at that moment: birds flew out.
- Events can arrive before the state patch from the same tick. If the HUD needs a number with the
  event, put it in the event (see `count` on `objective_done`).

## Adding predicted movement state

A field on `MoveState` that is missing from any one of these will desync client and server:

1. `shared/src/types/player.ts`: `MoveState`, `createMoveState`, `copyMoveState`
2. `server/src/schemas/RoomState.ts`: `BodyState`
3. `server/src/rooms/PlayerRecord.ts`
4. `server/src/rooms/NiddyRoom.ts`: `BODY_FIELDS` and `writeMove`
5. `client/src/networking/views.ts`: `copyBody`, `entityAsPlayer`
6. `client/src/player/LocalPlayer.ts`: `reconcile`
7. `tests/support/netBot.ts`: its mirrored state and reconcile

Then run the relevant unit suite and a `net-*` suite that asserts prediction agreement.

## Adding synced, non-predicted state

1. Decide who may know it: public (`PlayerState` / root), team-only (`TeamState`), or
   visible-only (`BodyState`, `EntityState`).
2. Add it to the schema and to the matching `Net*` type in `shared/src/types/player.ts`.
3. Write it in the flush path in `NiddyRoom`; read it through `client/src/networking/views.ts`.
4. Reset it where the round resets. If it is role-sensitive, extend `tests/net-security.ts` and
   update the [security audit](milestone-7-network-security.md).

## Errors and failure paths

- Malformed input messages are counted per client; past a limit the client is disconnected.
- A refused player request (transform, role pick) comes back as a `notice` to that player only.
- A dropped connection holds the slot for `RECONNECT_GRACE_SECONDS`; on reconnect the client gets a
  fresh `StateView`, voice config and peer list.
- A silent client is idled by the server after 250 ms so it still falls and stops.
