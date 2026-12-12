# NiddyNight

Browser-based asymmetric multiplayer horror game (4–6 players, first-person, stylised low-poly).

**Current state: Milestone 1, multiplayer foundation.** Players can create a private room,
share a 5-character code, join (up to 6), and walk, sprint and jump around a shared test
field with server-authoritative physics, client-side prediction, and interpolated remote
players. No gameplay systems (props, hunter, objectives…) exist yet.

## Requirements

- Node.js 20+ (developed on 24.11)
- npm 10+

## Setup

```bash
npm install
```

## Running locally

Two terminals:

```bash
npm run dev:server   # Colyseus server on ws://localhost:2567 (auto-restarts on change)
npm run dev:client   # Vite dev server on http://localhost:5173
```

Open http://localhost:5173, enter a name, press **Create private room**. The room code is shown
top-left (and the URL becomes `?room=CODE`, which pre-fills the code for anyone you send it to).

Production build:

```bash
npm run build           # shared -> server/dist, client/dist
npm run start:server    # node server/dist/index.js
npm run preview -w @niddynight/client   # serves client/dist on http://localhost:4173
```

### Configuration

| Variable | Where | Default | Purpose |
|---|---|---|---|
| `PORT` | `server/.env` | `2567` | Server port |
| `HOST` | `server/.env` | `0.0.0.0` | Bind address (`127.0.0.1` to keep it local) |
| `SIMULATED_LATENCY_MS` | `server/.env` | `0` | Adds artificial latency to test prediction/interpolation |
| `VITE_SERVER_URL` | `client/.env` | `ws://<page host>:2567` | Server WebSocket URL |

Copy the `.env.example` files to `.env` to change them. With the defaults, friends on the same
LAN can open `http://<your-LAN-IP>:5173` and connect automatically.

## Controls

| Input | Action |
|---|---|
| Click / **Play** | Capture mouse (Pointer Lock) |
| W A S D | Move |
| Mouse | Look |
| Space | Jump (hold to re-jump on landing) |
| Shift | Sprint |
| Esc | Release mouse / open menu (Leave room is here) |
| F3 | Network stats overlay (fps, ping, pending inputs, prediction corrections) |

## Testing with multiple browser instances (manual)

1. Start server and client as above.
2. Window 1: create a room, note the code.
3. Windows 2–4: use **separate browser profiles or private windows** (or different browsers),
   so each is an independent player, then paste the code and press **Join**.
4. Click into each window to capture the mouse and move around. Only the focused window receives
   keyboard input, so test simultaneous movement with several machines or the automated suite.
5. Close a window: that player disappears for everyone immediately and leaves the roster after
   the 10 s reconnection grace period (instantly if the browser delivered its leave message).
6. With 6 players in, a 7th join shows *"That room is full (6/6 players)."*

## Automated tests

With the server (and, for the browser test, the client) running:

```bash
npm run test:physics   # shared movement: gravity, ground, jump, walls, stairs, ramp, determinism
npm run test:net       # Colyseus protocol: codes, 6-player cap, validation, rate limit, disconnects
npm run test:browser   # 4–7 headless Chromium players end-to-end (CLIENT_URL=http://localhost:5173)
```

The browser test needs Playwright's Chromium (`npx playwright install chromium`) and saves
screenshots to `test-artifacts/`. Its positions come from a read-only `window.__niddy` hook that
the client exposes only in dev mode or with `?debug=1`.

## Project structure

```
niddynight/
  shared/src/                 # imported by client AND server as @niddynight/shared
    constants/game.ts         # rates, capacity, room-code alphabet, colours
    constants/movement.ts     # movement tuning + capsule dimensions
    types/player.ts           # MoveInput, MoveState, NetPlayer, button bit flags
    protocols/messages.ts     # message types, input wire format, validation, sanitisers
    level/testLevel.ts        # test environment as data (drives meshes AND colliders)
    physics/world.ts          # Rapier world + character controller construction
    physics/movement.ts       # stepMovement(): the one movement function both sides run
  server/src/
    index.ts                  # Colyseus server bootstrap
    config.ts                 # env configuration
    rooms/NiddyRoom.ts        # room lifecycle, input handling, 60 Hz authoritative tick
    schemas/RoomState.ts      # synchronised state (Colyseus schema)
    systems/InputQueue.ts     # per-player input buffer, dedupe, anti-speedhack budget
    systems/roomCodes.ts      # room-code allocation
    physics/PlayerBodies.ts   # player capsules in the room's Rapier world
  client/
    index.html                # lobby / HUD / pause markup
    src/main.ts               # app shell: lobby <-> session, render loop
    src/core/                 # config, Renderer, GameSession (fixed-step loop)
    src/camera/               # FirstPersonLook (pointer lock, yaw/pitch)
    src/player/               # KeyboardInput, LocalPlayer (prediction), RemotePlayer (interpolation)
    src/networking/           # NetworkClient (Colyseus SDK wrapper), ServerClock
    src/world/                # Environment (scene built from the shared level)
    src/ui/                   # Lobby, Hud, styles
  tests/                      # physics, network and browser test scripts
```

Change from the suggested layout: `client/src/physics` and `server/src/physics` were folded into
`shared/src/physics`, because prediction only works if client and server run *identical* movement
code. The client also gained a `world/` folder for scene construction.

## Architecture

```
 Client (60 Hz fixed step)                          Server (60 Hz fixed step)
 ───────────────────────────                        ──────────────────────────
 keys+mouse ─► MoveInput{seq} ─► stepMovement()      input msgs ─► validate ─► InputQueue
                   │              (prediction)                                  │ 1 per tick
                   └─ batched 2/msg, ~30 msg/s ────►                            ▼
                                                                      stepMovement() (authoritative)
 LocalPlayer.reconcile(): rewind to server state,                             │
   drop acked inputs, replay pending, smooth error ◄── state patch 30 Hz ◄────┘ (pos, vel, ack, tick)
 RemotePlayer: snapshot buffer, render 100 ms in
   the past on the server-tick timeline (interpolate)
```

- **Server authority.** Clients send only inputs (`[seq, buttons, yaw, pitch]`). The server
  validates every frame (types, button bits, finite angles, ascending seq), clamps pitch,
  discards duplicates and out-of-order frames, and simulates movement itself. A per-player budget
  allows at most one step per tick on average (with a ~100 ms catch-up allowance), so flooding
  inputs cannot speed a player up. Players can't touch each other's state: the server only ever
  writes the sender's own entry.
- **Shared deterministic movement.** `stepMovement()` uses Rapier's `KinematicCharacterController`
  (capsule, collide-and-slide, autostep, snap-to-ground, slope limits) against static colliders built
  from the same level data as the visuals. State is quantised to float32, matching the wire format,
  so a client replay from the server's numbers reproduces the server bit for bit.
- **Prediction + reconciliation.** The local player moves instantly. On each patch the client
  rewinds to the server state at `ack` and replays unacknowledged inputs. Any residual error is
  blended out over ~80 ms (snapped if > 2.5 m).
- **Interpolation.** Remote players render 100 ms behind an estimate of the server clock, derived from
  the `tick` in each patch, not from packet arrival times. This absorbs jitter. Late packets allow up
  to 100 ms of extrapolation before holding.
- **Disconnects.** Leave button (and page close, best effort) → consented leave → removed at once. Network drop → the
  player is hidden immediately (`connected=false`) and their slot is held 10 s for the SDK's
  automatic reconnection. After that they are removed.
- **Room codes** are the Colyseus room IDs (5 chars, unambiguous alphabet), so joining is
  `joinById(code)`. Rooms are private (not listed). Capacity 6 is enforced by Colyseus (`maxClients`).

## Dependencies

| Package | Version | Used by |
|---|---|---|
| three | 0.187.0 | client rendering |
| @colyseus/sdk | 0.18.10 | client networking |
| @colyseus/core | 0.18.30 | server rooms/matchmaking |
| @colyseus/ws-transport | 0.18.5 | server WebSocket transport |
| @colyseus/schema | 5.0.53 | server state sync |
| @dimforge/rapier3d-compat | 0.21.0 | physics, client + server |
| vite | 7.3.8 | client dev/build |
| typescript | 5.9.3 | all |
| tsx | 4.23.15 | server dev runner, tests |
| playwright | 1.64.0 | browser tests (dev only) |

TypeScript 7.0 was released the day this milestone was built. 5.9 was chosen for tooling stability.

## Known limitations

- **Players pass through each other.** Player capsules are sensors. Player-vs-player blocking would
  make prediction depend on other players' past (interpolated) positions. Planned for later if needed.
- **Hitches longer than 250 ms** (frozen tab, big network spike) cause a small, smoothed position
  correction: the client drops sim time beyond 250 ms, and the server applies idle steps so silent
  players still fall and stop. At normal frame rates prediction needed no corrections in testing.
- **Closing a tab** hides the player instantly, but the roster slot is held for the 10 s
  reconnection window unless the browser delivered its leave message before closing.
- **Room codes are unique per server process.** Multi-process scaling would need Presence/Redis.
- **Client bundle:** `rapier3d-compat` inlines its WASM (~4.3 MB raw, ~1.6 MB gzipped). Switching to
  the non-compat package with a WASM loader plugin would shrink and stream it.
- Remote players render as coloured capsules with a visor (facing) and name tag. Sprint is shown by a
  forward lean, jumps by height. No animation yet.
- Keyboard input is active whenever you're in a room (even with the mouse released). Mouse look
  requires pointer lock.
