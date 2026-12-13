# NiddyNight

Browser-based asymmetric multiplayer horror game (4–6 players, first-person, stylised low-poly).

**Current state: Milestone 8, gameplay and content expansion** (on top of Milestone 7's visual
overhaul, Milestone 6's abilities, doors, lights and distractions, and Milestone 5's complete
round). Players create a private room, share a 5-character code and join (up to 6). The setting
is a night-time farm of about 138 × 108 m: farmhouse (living room, kitchen, two bedrooms,
bathroom, attic), barn with hayloft, a two-part corn maze, silo yard, an underground root cellar
with three exits, an orchard with a cider-press shed, and an east pasture with a stable, a
machine shed, a coop and a water tower.

Everyone warms up in the lobby; when at least four players are ready, a round starts with one
**hunter** and 3–5 **survivors**:

- **Survivors** get a 20 s head start to hide while the hunter is blindfolded. They disguise
  themselves as copies of any of the farm's 119 props of 30 types (third-person camera; the
  original stays put as a decoy). The props are rearranged by a fresh seed every match. Survivors
  must repair **5 of the 7 machines**, passing **skill checks** on the way (press E when the
  needle crosses the window), to open **both escape doors** (north gate and east gate), then
  escape through either one.
- **The hunter** searches in first person and clubs suspicious objects. Three hits **down** a
  survivor (the copy stays where it fell); holding **E** next to it **captures** them into the
  **nearest of four prisons**. A teammate can **rescue** them at that prison's lock, or land on
  the hunter's head as a prop (**head-jump**): that stuns the hunter for 7 s and frees the
  longest-held captive. A second capture is permanent.
- **Survivors win** if at least one escapes. **The hunter wins** if every survivor is captured or
  out, or the 9-minute timer runs out first. A results screen follows, then the lobby.
- **Abilities (Milestone 6):** the hunter has **Prop Scan** (Q) and **Ground Slam** (F);
  disguised survivors can drop a **Decoy** (Q) and **Burst** (F). Five doors open and close, three
  switches darken parts of the farm, and survivors can rig a bell, the barn tractor or a crate
  stack as distractions. Thunder rolls, lights
  flicker, generators hum. The design and its reasoning: [docs/milestone-6-plan.md](docs/milestone-6-plan.md).
- **Milestone 7:** per-client filtered network state (a client only receives what its player may
  know), surface detail and weathering, height fog, sky, rain, Low / Medium / High graphics,
  animated characters, a mixed and panned soundscape with saved settings, a title screen, a lobby
  panel, a reconnect overlay and a fuller results screen. Plan, phase reports and measurements:
  [docs/milestone-7-plan.md](docs/milestone-7-plan.md); network audit:
  [docs/milestone-7-network-security.md](docs/milestone-7-network-security.md); asset licensing:
  [docs/ASSETS.md](docs/ASSETS.md).
- **Milestone 8:** seven machines with skill checks, two escape doors, four prisons, the
  head-jump rescue, about twice the map, 30 prop types placed by a seeded generator, distance
  culling for props, and the matching sounds. Anti-camping (M6) is removed: the head-jump and the
  spread-out prisons replace it. Plan, phase reports and measurements:
  [docs/gameplay-expansion-plan.md](docs/gameplay-expansion-plan.md).

Everything is server-authoritative, with client-side prediction and interpolated remote players.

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
| `TEST_HOOKS` | environment | unset | `1` enables test-only hooks (choose the hunter, teleport) used by the browser/match tests. Never set in real play |
| `VITE_SERVER_URL` | `client/.env` | `ws://<page host>:2567` | Server WebSocket URL (baked in at build time) |

Copy the `.env.example` files to `.env` to change them. With the defaults, friends on the same
LAN can open `http://<your-LAN-IP>:5173` and connect automatically.

## Controls

| Input | Action |
|---|---|
| Click / **Play** | Capture mouse (Pointer Lock) |
| W A S D | Move |
| Mouse | Look |
| Space | Jump (hold to re-jump on landing). As a prop: about 2 m, high enough to land on the hunter's head (head-jump), tipping as it takes off and lands |
| Shift | Sprint (humans and the hunter; props can't sprint) |
| Enter | Lobby: ready / not ready |
| Left click | **Survivor** (and everyone in the lobby): become a copy of the prop under the crosshair (crosshair turns **yellow** over one you can copy, **red** over one someone is already copying, or over their copy); clicking another prop while transformed switches. **Hunter:** swing the club. **Spectating:** watch the next player |
| R | Return to normal form (the copy disappears, you stand where it was) |
| E (hold) | **Survivor:** work a machine, or rescue at a prison lock (works while disguised). **Hunter:** capture a downed survivor |
| E (press, during a skill check) | Stop the needle: inside the window is a success, anywhere else a miss (the machine bangs) |
| E (press) | Open / close a door, flip a light switch; **survivor:** rig a distraction (it goes off 3 s later). A hold-E channel nearby always wins |
| Q | **Hunter:** Prop Scan. **Survivor (disguised):** drop a decoy |
| F | **Hunter:** Ground Slam. **Survivor (disguised):** burst |
| M | Mute / unmute (volume sliders in the Esc menu's Audio tab; graphics quality in its Graphics tab) |
| Esc | Release mouse / open menu (Leave room is here) |
| F3 | Network stats overlay (fps, ping, pending inputs, prediction corrections) |

## The farm

```
                     north (-Z)                       z=-84
   ┌──────────────────────┬────────────────────────┬────────────────────────┐
   │ NORTH CORNFIELD      │ ORCHARD                │ EAST PASTURE           │
   │ x -46..-6            │ x -4..42               │ x 44..88, z -84..24    │
   │ irrigation pump (M)  │ cider press shed (M)   │ machine shed (M)       │
   │                      │ pickers' hut · pen (P) │ water tower            │
   │          north gate (E) at x 20 on the north fence                    │
   ├──────────────────────┴────────────────────────┤ STABLE x 52..70        │
   │  (original farm, below)                       │ stalls · loft          │
   │                                               │ coop · pen (P)         │
   │                                               │ east gate (E) x 88,    │
   │                                               │ z -30                  │
   └───────────────────────────────────────────────┴────────────────────────┘ z=24
   (M) machine  (P) prison  (E) escape door; west pen (P) at x -42, barn cage (P) in the barn

   Original farm (M1–M7):
   ┌──────────────────────────────────────────────────┐ z=-48
   │  CORNFIELD (maze)            SILO YARD            │
   │  x -46..-6, z -48..-16       x 16..42, z -46..-22 │
   │  2 clearings, 5 exits        2 silos, shed, tank,  │
   │        ▲ stairwell B         tractor, storage      │
   │   ┌─ ROOT CELLAR (underground) ─┐                  │
   │   │ room 1 ── room 2            │   BARN           │
   │   └ ▲ stairwell A   corridor ───┼─► kitchen stairs │   x 6..26, z -16..4
   │                    YARD (spawn) │   stalls, tractor│
   │      FARMHOUSE x -26..-8, z 4..16   hayloft+stairs │
   │      porch · living · kitchen · hallway ·          │
   │      2 bedrooms · bathroom · attic (stairs)        │
   └──────────────────────────────────────────────────┘ z=24
   x=-50                                           x=44
```

- **Farmhouse:** front door via the porch, side door from the kitchen, back door from the
  hallway. A staircase in the hallway leads to the attic under the gable roof. Lit windows and the
  porch lamp spill warm light into the yard.
- **Barn:** big west doors facing the yard, an east side door, and a north back door toward the
  silos. Stalls, hay stacks, tractor, workbench, and a hayloft reached by stairs.
- **Cornfield:** a 20×16 grid of 2 m cells (`shared/src/map/farm/cornfield.ts`). The corn is
  2.4 m tall, which blocks sight and can't be jumped. There are two clearings (scarecrow, broken
  cart), no dead ends, and five exits: two east to the yard, three south, one of which is
  stairwell B.
- **Silo yard:** two silos with a grain auger, a lean-to shed, a fuel tank, a tractor and a plough,
  pallets, hay and a floodlight.
- **Root cellar:** two storage rooms and corridors 2.4 m high, three ways in or out: stairwell A
  (yard, west of the house), stairwell B (into the corn maze) and stairs up through the kitchen
  floor. There are no dead ends: yard → A → cellar → kitchen → house → yard is a loop.
- **North cornfield (Milestone 8):** 16 more rows of maze (x −46..−6, z −80..−48), joined to the
  old field through gaps in its north edge. The middle clearing holds the irrigation pump.
- **Orchard (Milestone 8):** rows of fruit trees with solid trunks, a central lane (x 16.5–23.5)
  running to the north gate, the cider-press shed (a machine, with a lantern and a light switch),
  the pickers' hut and the orchard pen (a prison).
- **East pasture (Milestone 8):** the stable (doors west, east and south; stalls; a loft up a
  staircase; a light switch), the machine shed with the fuel pump, a chicken coop, the water
  tower, paddock fences, a log pile, the pasture pen (a prison) and the east gate.
- **Machines (7):** fuse box (kitchen), generator (barn), auger controls (silo yard), pump valve
  (cellar), irrigation pump (north corn), cider press (orchard), fuel pump (machine shed).
- **Prisons (4):** barn cage, west pen, orchard pen, pasture pen.

## Architecture

```
 Client (60 Hz fixed step)                          Server (60 Hz fixed step)
 ───────────────────────────                        ──────────────────────────
 keys+mouse ─► MoveInput{seq} ─► stepMovement()      input msgs ─► validate ─► InputQueue
   click ─► [seq,buttons,yaw,pitch,propId]           (prediction)              │ 1 per tick
                   └─ batched 2/msg, ~30 msg/s ────►                            ▼
                                                        PropSystem: transform/revert (validated)
                                                                      stepMovement(form) (authoritative)
 LocalPlayer.reconcile(): rewind to server state,                             │
   drop acked inputs, replay pending, smooth error ◄── state patch 30 Hz ◄────┘ (pos, vel, heading,
 RemotePlayer: snapshot buffer (incl. form),                                     ack, prop; props[])
   render 100 ms in the past on the server-tick timeline
```

### One map definition, two consumers

`shared/src/map/` describes the farm as plain data (`MapDefinition`). It contains primitive
shapes (boxes, N-sided cylinders and cones, triangular prisms), point lights, spawn points, and a
description of visual-only vegetation. Higher-level builders (`wall()` with door/window openings,
`stairs()`, `gableRoof()`, `slab()` with holes, furniture kits) only produce these primitives.

```
shared/src/map/farm/*.ts ──► FARM_MAP (shapes, lights, decor)
        │                                   │
        ▼                                   ▼
 shared/src/physics/world.ts          client/src/world/
 colliderDescForShape()               staticGeometry.ts: merged meshes
 (server + client prediction)         decor.ts: instanced corn/grass/trees
```

- Colliders are built from the same local geometry the client renders. Boxes map exactly to
  cuboids. Cylinders, cones and prisms become convex hulls of the rendered polygon, not
  approximations, so collision can't drift from what players see. `npm run test:map` proves it
  with 20,000 random rays cast against both.
- Shapes can be `collide: false` (rugs, lamp shades, decorative boundary fence) or
  `visible: false` (corn blocks, the invisible boundary walls).
- **The cellar is carved, not built.** The ground is a thick slab with the cellar rooms,
  corridors and stairwells cut out (`subtractRects`), so the cellar walls are the faces of the
  surrounding ground. Rooms get a thin ceiling slab whose top is the yard surface.
- The server builds its Rapier world from `FARM_MAP` at room creation. Every client does the same
  for prediction. Map data is a compiled module, so every client and the server always load the
  same map, whoever created the room.
- Out-of-world safety net: anyone below `killY` is put back at their spawn by the server.

### Props: catalogue and instances

`shared/src/props/` separates prop **types** from prop **instances**.

- **Types** (`catalog.ts`, 30 of them; 15 added in Milestone 8): each `PropType` has an id, display name, geometry
  reference (a furniture kit from `shared/src/map/furniture.ts`, the same kits the static
  scenery uses), scale, material configuration (the map's flat-shaded vertex-colour Lambert
  material), size class, collision cylinder, movement tuning, rotation constraint (upright, yaw
  only) and transformation eligibility. The collision cylinder is *derived* from the geometry,
  so the visible object always fits inside it (`npm run test:map` checks this).
- **Instances** (`shared/src/map/farm/props.ts`, 119 of them): `{ id, type, pos, yaw }`. The id is
  unique and is also the index into the room's networked `props` array. Several instances
  replaced static furniture that stood in the same spot (kitchen and attic chairs, loose barrels).
  Each instance also has a **placement slot** (anchors, jitter radius, yaw range, optional zone).
- **Seeded placement (Milestone 8, `shared/src/props/placement.ts`):** at every round start the
  server draws a seed and rearranges the props with a deterministic PRNG. Each candidate pose
  must stand on a floor (5 support points within 6 cm), overlap no static collider or other
  prop, and stay clear of machines, prison locks, escape zones, door swings, switches, devices,
  spawns, stairs and doorways, and the walking routes. A prop that finds no valid pose keeps its
  authored one, which is checked to be always valid. Poses are quantised (1 cm, 0.01 rad) and
  sent in `state.props` with `state.layoutSeed`, so every client builds the same arrangement.
  Typically about 80% of props move each match, in about 3 ms of server time.
- **New types (Milestone 8):** rocking chair, oil lantern, paint can, milk churn, toolbox, anvil,
  saw horse, keg, pumpkin, apple basket, jerry can, log stump, gas cylinder, wooden bench, feed
  trough. All procedural, built from the same furniture kits and material.

| Area | Props |
|---|---|
| Farmhouse | Wooden chair, wooden table, flower pot, table lamp, bucket (+ a wooden box in the attic) |
| Barn | Hay bale, wooden barrel, wooden crate, watering can, wooden stool (+ bucket, sack, wheelbarrow) |
| Outdoors | Tractor tyre, metal drum, wheelbarrow, sack, wooden box |
| Silo yard, cornfield, cellar | Drums, barrels, tyre, crate, sacks, boxes, a hay bale, a bucket |

| Size | Types | Speed | Collision radius |
|---|---|---|---|
| Small | flower pot, table lamp, bucket, watering can, stool, sack, wooden box | 4.2 m/s, quick turns | 0.18–0.40 m |
| Medium | chair, table, barrel, crate, drum | 3.5 m/s | 0.31–0.56 m |
| Large | hay bale, tyre, wheelbarrow | 2.8 m/s, sluggish | 0.59–0.78 m |

Survivors in human form walk at 4.5 m/s and sprint at 7.5; the hunter walks at 4.9 and sprints at
6.4. Jump heights: human 1.06 m; since Milestone 8 props jump high enough to clear a 1.8 m
hunter's head (small 2.22 m, medium 2.11 m, large 1.99 m). Large props are too wide for the farmhouse's 1.2 m doors; small props fit
under the kitchen table, where a human can't go.

### Transformation lifecycle: copies

The farm's props are **originals that never move**. Transforming makes the player a **copy**:

```
 HUMAN ──click prop P (validated by server)──► COPY OF P ──R / click prop Q / leave──► HUMAN / COPY OF Q
```

- **Transform:** the server checks the request (below). The copy **begins exactly at P's position
  and orientation**, so the player's body moves there and the camera glides after it. The player's
  collider becomes P's cylinder and their movement uses P's tuning. The original stays where it
  is, still solid and still visible. The copy's movement ignores that one collider, so it can walk
  out of its original; everyone else still bumps into the original. While someone is a copy of P,
  nobody else can copy P.
- **Rendering the copy:** one extra instance in the props batch, with the original's own geometry
  and material, so it looks exactly the same. While both stand in the same place they render the
  same pixels, so there is no z-fighting (the browser test checks the original before and after:
  0 pixels differ). The copy follows the player every frame, tipped by its pitch/roll, and is
  deleted when they switch, return, are captured or leave. The player's capsule, visor and name label
  are hidden.
- **Return (R):** the copy disappears and the player stands where it was, or at the nearest spot
  that fits (e.g. when the copy was under a table). Works mid-air too: the player just keeps
  falling. Refused only within the cooldown, or if a standing player fits nowhere nearby, in
  which case they stay the copy.
- **Switching:** clicking another prop while transformed ends the current copy and starts the new
  one.
- **Disconnect:** a consented leave ends the copy immediately. A dropped connection keeps it,
  frozen, for the 10 s reconnection window: a reconnecting player is still that copy, with no
  duplicates or stale ownership. If the window expires, the copy ends. Originals are never touched
  either way.

`server/src/systems/PropSystem.ts` is the only code that changes who copies what, and it
enforces the invariants: originals never move and always have their collider, one copier per
original, at most one copy per player, a player's form always matches the record
(`checkInvariants()`, used by the tests).

### Crosshair, targeting and camera

- **Third person while transformed:** the camera orbits a point 0.55 m above the prop, at
  1.7 m + 2 × radius + 0.6 × height (2.5–3.6 m), so the crosshair passes over your own prop. A ray
  pulls the camera in front of any wall or ceiling in between, so it never sees through geometry.
  On transform and return it glides between first and third person over 0.45 s. Humans stay in
  first person.
- **One ray, no interaction layer to maintain:** the crosshair casts a single ray from the camera
  through the physics world the client already has for prediction (map + props). The first solid
  thing hit decides. It is a transformable prop within 4.5 m of the *player* (not the camera) →
  **yellow**. If someone is already copying it, or the ray meets another player's copy (a cheap
  analytic test) → **red**. Walls and other objects in front block it, which is the line-of-sight
  test. About 2 µs per frame, no outlines or glow.
- **The click travels inside the input stream:** the tick after a click, the client resolves the
  target from its latest simulated state and the current view, and sends it as a 5th element of
  that tick's input frame. The server applies it *before simulating that frame*, rebuilding the
  same camera position and ray with the same shared `viewOrigin()` / `crosshairHit()`. So it
  reaches the same answer as the crosshair. The existing sequence-number dedupe drops replayed or
  duplicated actions, and the input rate limits apply.
- **Server validation:** player state, prop exists and is transformable, not being copied (or
  already yours: a no-op), within range, in line of sight, room for the copy, and a 0.5 s
  cooldown between form changes. Players are processed one at a time per tick, so when two
  players click the same prop the first wins and the second gets *"Someone is already that
  prop"*. Refusals come back as a small `notice` message shown under the crosshair. The client
  also debounces clicks while a request is in flight.
- **Camera smoothing:** the third-person camera snaps in front of a wall immediately (never through
  it) and eases back out, so it doesn't pump in and out along walls.

### Prop tipping (pitch and roll)

Milestone 3's copies did a full 360° somersault on every jump. That is replaced by a small physical
model in the shared movement step (`stepTip()` in `shared/src/physics/movement.ts`).

- **Separate from yaw:** heading (yaw) is the player-controlled turn, as before. Pitch and roll
  are separate state: tilt about world X and Z, plus their rates. Two damped springs pull them
  upright, and they never accumulate.
- **Driven by what a real object feels:**
  - a change in horizontal velocity (starting, stopping, hitting a wall) makes the top lag;
  - on take-off the base leaves first, so the top tips back;
  - on landing the base stops, so the top carries on in the direction of travel;
  - a hunter's blow knocks the top away from the hunter.
- **Derived from the prop's shape:** each prop is treated as a solid cylinder tipping about its
  base edge (`tipProfile()` in `catalog.ts`).
  - Moment of inertia `I = (3r²+h²)/12 + r² + h²/4`.
  - Inertial response ∝ `(h/2)/I`: tall narrow things (lamp, barrel) tip more than squat wide
    ones (tyre, hay bale).
  - Gravity restores it ∝ `g·r/I`: a wide base rights itself firmly.
- **Size class** scales response and recovery, damping, and hard limits on tilt (18° / 13° / 8°)
  and tilt rate (5 / 3.5 / 2.2 rad/s). Small things react most, wobble a little and recover fast;
  large things barely rock.
- **Settles exactly:** below about 0.17° and nearly still, it snaps to exactly upright, so nothing
  creeps forever.
- **Measured on a jump while moving:**
  - small sack 11°, medium drum 6–7°, large tyre 2.4°;
  - upright again 0.8–1.6 s after landing;
  - no tilt at all while walking at a steady speed.

Because it runs in the shared step, tipping is deterministic, predicted and reconciled exactly
like position, and synchronised through four float fields of `PlayerState`. With 100 ms simulated
latency the client's tilt matches the server's to the bit. It is visual only: the collider stays
upright, so tipping never changes movement or collision.

### Rounds and roles

- **Lobby:** everyone is a warm-up human (they can explore and practise transforming).
  **Enter** toggles ready. With at least 4 players, all ready, a 3 s countdown starts;
  anyone un-readying or leaving cancels it.
- **Start (server):** exactly one hunter, chosen at random among the players who have hunted the
  fewest times in this room, so the role rotates fairly. Everyone else is a survivor.
  - Every transformation ends, health and round state are reset, and players are teleported: the
    hunter to the silo yard, survivors to spots spread over the farm. All spawns are validated
    clear of walls, props and each other.
  - Roles are fixed until the round ends. Someone joining mid-round spectates until the next one.
- **Phases** (server-owned; every client shows the same `phaseEndsTick`):

  | Phase | Length | What happens |
  |---|---|---|
  | `lobby` | until all ready | warm-up |
  | `countdown` | 3 s | cancelled by anyone un-readying or leaving |
  | `preparation` | 20 s | survivors hide and disguise; the hunter is held in place and blindfolded |
  | `active` | 9 min | objectives, combat, capture, rescue, escape |
  | `ended` | 10 s | results screen, then everyone back to the lobby with roles cleared |

- **End conditions** (checked every tick):
  - nobody is left in play (every survivor escaped, captured or out) → survivors win if anyone
    escaped, otherwise the hunter wins ("all captured");
  - the timer runs out → the hunter wins unless someone has already escaped;
  - the hunter leaves → survivors win; fewer than 2 players left → no winner.
- `server/src/systems/MatchSystem.ts` holds phases, roles and end conditions as pure logic;
  `server/src/systems/RoundSystem.ts` holds objectives, downing, capture, rescue and escape. Both
  are unit-tested without a server.

### Objectives

- Seven machines, each a small physical box with a lamp: **fuse box** (farmhouse kitchen wall),
  **generator** (barn), **auger controls** (silo yard), **pump valve** (root cellar), and since
  Milestone 8 the **irrigation pump** (north corn), **cider press** (orchard) and **fuel pump**
  (machine shed). Five are required (`BALANCE.objectives.required`); the other two give
  survivors a choice (all 21 five-of-seven combinations are tested).
- **Hold E** at a machine for 14 s of work in total. The server checks every tick that the player
  is an active survivor within 1.7 m of the station's standing spot, on the same floor, with line
  of sight from the eye to the panel. It works the same in human form and disguised.
- **Interruptions:** moving more than 0.35 m, taking damage, being downed, leaving range or
  releasing E stops the work. After an interruption E must be released and pressed again.
  Progress is kept; work resumes where it stopped.
- **Two workers:** up to two survivors can work one machine; together each adds 0.8× (1.6× in
  total). A third gets nothing.
- **Skill checks (Milestone 8):** every 4 s of work (±1 s), a check appears: a needle sweeps an
  arc in 1.1 s and the survivor presses **E** while it is inside the marked window. The needle's
  position is defined on the input-frame timeline, and the server judges the frame that carries
  the first fresh press of E, so latency doesn't change the outcome. A hit adds 4% of the
  machine; a miss (wrong moment, or no press) costs 10%, makes the machine **bang** (heard by
  everyone, at the machine, never naming who) and marks it on the hunter's HUD for 6 s. Each
  machine already repaired shrinks the window by 6% and speeds the needle by 5%. Releasing E or
  moving mid-check cancels the check without penalty. The check is sent only to its survivor.
- **Risk:** a station being worked flashes its lamp amber and throws sparks with a quiet rattle,
  for everyone, the hunter included. Done stations turn green.
- When the fifth is done, **both escape doors swing open** and everyone is told.

### Downed, capture and rescue

- **Downed:** the blow that takes a survivor to 0 health downs them instead of knocking them back.
  The copy stays exactly where it was, frozen (inputs ignored), and can't be hit again. Teammates
  get a "X is down!" feed message; the hunter gets nothing extra. A downed survivor nobody
  captures gets up after 30 s with 25 health.
- **Capture:** the hunter holds E within 2.2 m of a downed survivor (line of sight required) for
  2 s. Moving away or the target changing cancels it. The survivor is moved to the **nearest of the
  four prisons** (barn cage, west pen, orchard pen, pasture pen; overflow goes to the next nearest
  with room) in human form, and their copy is removed. A survivor captured for the **second** time is out
  for the round (`BALANCE.capture.maxCaptures`). Someone left caged for 90 s is also out.
- **Rescue:** a survivor holds E at a prison's lock (outside it) for 5 s. Interrupted by
  movement, damage or leaving. The longest-held survivor in that prison is released just outside
  it with 50 health and 4 s of protection from hits.
- A prison's lamp flashes red while anyone is held there, and survivors' guidance points to it.

### Head-jump rescue (Milestone 8)

- A **disguised survivor landing on the hunter's head** (the prop's base passing down through the
  hunter's crown at ≥ 1 m/s with enough horizontal overlap) **stuns the hunter for exactly 7 s**
  (420 ticks): no moving, jumping, sprinting, swinging, abilities or interacting, and any capture
  in progress is cancelled. It also **frees the longest-held captive**, in whichever prison.
  The jumper bounces off.
- **Limits:** one trigger per landing; the hunter is immune for 15 s after a stun ends (no
  stun-lock); each survivor can do it once every 40 s. With nobody captured, or the hunter
  immune or already stunned, it's only a **bonk** (a sound, nothing else).
- **Feedback:** everyone hears the impact at the hunter's head and sees stars; the hunter gets a
  "Stunned" HUD with a countdown; the freed survivor's prison plays the unlock.
- Movement masking lives in the shared `stepMovement` (`MoveState.stun`), so the hunter's own
  prediction freezes with the server and shows no corrections.

### Escape

- Two escape doors, the **north gate** (north fence, end of the orchard lane) and the **east
  gate** (east fence of the pasture), open together after 5 machines. Standing in either door's
  escape zone for 3 s escapes; leaving the zone restarts that timer. Standing there while the
  doors are closed does nothing. An escape plays a whoosh at that door.
- An escaped survivor is out of play and spectates. The round continues while anyone is still in
  play, so the rest can still escape (or be caught).

### Round timings and balance

Every tunable lives in `shared/src/constants/balance.ts`: speeds, jumps, combat, health, phase
lengths, objective work time and range, capture/rescue channels and ranges, downed recovery,
cage timeout, protection, escape hold, interruption tolerance. `DEFAULT_TIMING` holds the
durations a room uses. `FAST_TEST_TIMING` (3 s head start, 2.5 min round, 3 s objectives, 2 s
rescue) is used only by test rooms on a `TEST_HOOKS=1` server.

### Hunter and combat

- **The hunter** is a human body with chase tuning: 4.9 m/s walking, 6.4 sprinting. That is
  between a walking and a sprinting survivor, and faster than every prop (4.2 / 3.5 / 2.8). Others
  see a darker, broader figure with glowing eyes and a club. The hunter sees the club in first
  person.
- **Attack input:** left click sets an `Attack` button bit on that tick's input frame, so the
  server judges the swing at exactly that tick, from the hunter's authoritative position and that
  frame's view direction. Client-reported hits or damage don't exist.
- **Server validation** (`server/src/systems/CombatSystem.ts`):
  - the attacker is the hunter, the match is active, the hunter is alive, and the 0.75 s cooldown
    has passed (clicks are also rate-limited locally, but the server is the authority);
  - a target must be a living survivor who is a prop copy, with some point of the copy within
    2.4 m of the hunter's eye, inside a 32° cone around the view, and visible from the eye (no
    wall, furniture or ordinary prop in between);
  - the nearest such survivor is hit.
- **On a hit:**
  - 34 damage (three hits down a survivor);
  - knockback of 4.5 m/s away from the hunter plus a small hop;
  - a tip impulse, so the copy visibly rocks.
- **What everyone sees:** a swing broadcasts only `{ by, impact }`, identical in shape whether it
  hit a wall, an ordinary prop or a disguised player. Every client plays the hunter's swing and the
  same dust puff and thump at the impact point. Only the struck survivor receives a `hurt` message
  (red screen edge and health bar).
  - The hunter gets no hit marker and no damage numbers; their HUD is tested to stay unchanged.
  - What gives a disguise away is the copy being knocked back, as it would in reality.
- **Health and downing:** server-owned health, 100 → 0, never below zero. At zero the survivor is
  downed (see above). Only active, unprotected survivors can be hit: downed, captured, escaped and
  freshly rescued survivors can't.
- **Balance:** every tunable (speeds, jumps, range, cone, cooldown, damage, health, knockback,
  match timings) lives in `shared/src/constants/balance.ts`. Tipping tunables are `TIPPING` in
  `shared/src/constants/props.ts`.

### Abilities (Milestone 6)

All values are in `BALANCE.abilities` (`shared/src/constants/balance.ts`).

| Ability | Who / key | What it does | Limits |
|---|---|---|---|
| **Prop Scan** | hunter, Q | Counts active disguised survivors within 10 m (through walls) and tells the hunter, privately, how many and which quarter around them (front / right / back / left) had one. Never positions, ids or distances; never ordinary props, decoys, human-form or downed survivors. Survivors are told "the hunter used a scan", and "you were picked up" only if counted. A translucent pulse shows around the hunter for players within 30 m. | 25 s cooldown; active round only; not mid-slam |
| **Ground Slam** | hunter, F | 0.6 s wind-up (the hunter is held; a red ring of the real 4.5 m radius shows everyone the danger), shockwave, 0.8 s recovery (still held, no swinging). Disguised survivors and decoys in range that the slam point can see (walls and closed doors shield) are knocked back 6.5 m/s with a hop and a strong tip, and take 10 damage, never below 1 (a slam never downs). | 18 s cooldown; on the ground; active round only |
| **Decoy** | disguised survivor, Q | A stationary copy of your current prop placed 1.3–2.4 m beside you on solid ground, where it fits (never at objectives, the cage lock, the cage, the escape zone, door swings, switches or devices). Hits and slams push and tip it exactly like a player; after 100 damage it freezes like a downed player; capturing it takes the full 2 s channel and then reveals it ("It was a decoy!"). | 45 s lifetime, 20 s cooldown, 1 out at a time, 2 per round, 6 in the room |
| **Burst** | disguised survivor, F | 0.3 s at 2× the prop's walk speed (8.4 / 7.0 / 5.6 m/s for small / medium / large) in the input direction, or facing. | 6 s cooldown; on the ground; walls still stop it |

- **Slam and burst are movement:** they live in the shared movement step (`skillCd` /
  `skillTicks` in the move state), so the client predicts them exactly and the server is
  authoritative. Transforming keeps the cooldown.
- **Scan and decoys are server-resolved:** they ride on the input frame (button bits), like a
  swing, so they're judged at exactly the tick they were pressed.
- **Where abilities are allowed:** `allowedButtons()` disables them for downed survivors, for the
  hunter outside the active round, and for warm-up players (who may practise the burst, never
  decoys). Captured, escaped and spectating players aren't simulated.

### Environment: doors, lights, distractions

Defined in `shared/src/map/farm/interactives.ts`; server-authoritative (`InteractionSystem`).

- **Doors:** farmhouse front, farmhouse west, bedroom 1, barn side (east), barn back (north).
  - The farmhouse kitchen door and the barn's big doors stay open archways, so no building can be
    sealed.
  - Each door has a closed-leaf and an open-leaf collider (swung 90°, into the room or, for the
    barn back door, outward). Only the one matching the state is enabled, on the server and in
    every client's prediction world (`DoorColliders`), so walking into a closed door predicts
    without corrections. The leaf animates over 0.3 s.
  - Press E within 1.7 m with line of sight; 0.5 s cooldown.
  - A door refuses to move through anyone standing in its swing, so it can't trap or shove.
    Every door is open at the start of every round.
- **Light groups:** farmhouse (breaker on the porch), barn (switch inside the big doors), silo
  yard (switch on the floodlight pole).
  - Press E to toggle. A group switched off comes back on by itself after 40 s with a 2 s flicker;
    10 s switch cooldown. Moonlight and ambient light are never touched, so it gets darker, never
    pitch black.
  - The group's point lights change intensity (none are ever added or removed, so no shader
    recompiles). Its lamps and lit windows are one mesh that dims with it.
  - Lights also flicker briefly on events: an objective done (nearby group), the gate opening
    (all), a capture (barn), a slam (within 12 m). Flicker is a deterministic function of the
    server tick, so everyone sees the same flicker.
- **Distractions (survivors only):** the farm bell in the yard (heard everywhere), the barn tractor
  (engine and smoke for 6 s; heard within 35 m), a crate stack in the silo yard (topples with a
  crash, resets after 30 s; heard within 28 m).
  - Press E to rig it; it goes off **3 s later**, so the survivor is gone by then, and nothing
    says who rigged it.
  - Limits: 45 s per device, 20 s per survivor, 4 uses per device per round.

### No anti-camping (removed in Milestone 8)

Milestone 6's `CampingSystem` (watch meters at the cage and the gate, faster rescue and escape
when "guarded") is gone. Survivors answer a camping hunter differently now:

- **Four prisons** spread over the map, so one hunter can't watch every captive.
- **The head-jump:** a survivor can stun a waiting hunter and free a captive without going
  near the lock.
- **Two escape doors** about 90 m apart.
- A hunter standing at a prison gets no meter, no warning and no penalty; the chaos suite and
  the browser suite check that nothing triggers.

### Atmosphere and audio

- **Synthesised sound:** everything is WebAudio, synthesised (no audio files). Since M7 it goes
  through a master bus with separate **ambience** and **effects** buses, so the Audio tab has
  master / ambience / effects sliders. They and **M** (mute) are remembered per browser
  (`localStorage` key `niddynight.audio`; the old single volume is migrated).
- **Spatial:** positional sounds are attenuated with distance and **panned left/right** relative
  to the listener's view. At most 24 voices play at once; past that, the quietest new sound is
  dropped.
- **Ambience:** a wind bed with gusts, crickets, distant animals and timber creaks; muffled when
  you're indoors. **Footsteps** for every visible player (softer on wood, crunchy on gravel), a
  pop when someone transforms, a metal clank on capture and an unlock on rescue, the gate's
  creak.
- **Thunder:** distant thunder at random 45–100 s intervals. The server times it, so everyone
  hears it together; each roll comes with a brief lightning flash (sky light boost).
- **Machinery:** a low hum near the finished generator and auger (distance-attenuated, two sources
  at most).
- **Ability and environment sounds:** sonar ping (scan), wind-up groan and thump plus a dust ring,
  shockwave ring and camera shake within 10 m (slam), puff and whoosh (burst), a soft thunk heard
  only by the owner (decoy), creak and thud (doors), click (switches), the bell's strikes, the
  tractor's chug and smoke, the crates' crash.
- **Pooling:** particles are pooled (10 bursts); the scan sphere, danger ring and shockwave are
  one reusable mesh each; nothing is allocated per frame.
- **Rain (M7):** light rain everywhere, heavier in bursts. It is derived from the server tick,
  so every player sees the same shower at the same moment, and it fades out under roofs.

### HUD

- **Role badge:** WARM-UP / HUNTER / SURVIVOR / SPECTATING.
- **Banner:** lobby ready count and "need 4 players", countdown, head start ("Hide! The hunter is
  released in…"), downed, captured, escaped, or who you are spectating.
- **Timer strip:** round time (red in the last minute; "Head start" during preparation) and
  objectives done / required, plus "gate OPEN". The hunter's strip adds survivor counts (in play,
  captured, escaped), never positions. Since M6 the hunter sees "in play" rather than active vs
  down (also in the roster), so a decoy being "downed" can't be told apart from a survivor.
- **Survivor guidance:** an arrow and distance to the nearest unfinished objective (with its
  progress), or to the gate once it is open; mentions how many teammates are in the cage.
- **Action bar:** Working / Capturing / Rescuing / Escaping with progress (objective work shows
  the station's total progress).
- **Feed:** round events (objective done, gate open, teammate down / captured / rescued /
  escaped, hunter released). Survivor-only events never reach the hunter.
- **Roster:** ready ticks; hunter, down, captured, escaped and out tags.
- **Survivors:** health bar with a red edge flash when hit and a faint red edge while injured.
- **Hunter:** blindfold during the head start, "Left click to swing" and a cooldown ring.
- **Abilities (bottom right):** Q and F slots with name, ready / seconds left (decoys left for
  survivors; "disguise first" when a survivor isn't a prop).
- **Scan radar (hunter):** four arcs around the crosshair lit for the quarters with a detection,
  and "N disguised nearby", for 3 s.
- **Camping:** the hunter's own meter; survivors get a red alert line while the cage or gate is
  guarded.
- **Prompt:** what pressing E does here ("E  Close the front door", "E  Rig the farm bell…").
- **Results:** winner, result, escaped, captured, objectives, round time; back to the lobby
  countdown.
- Nothing is ever drawn on or above a disguise.
- **M7:** a title screen, a lobby panel (room code, copy invite link, roster with ready ticks, the
  Ready button and its requirements), a "Reconnecting…" overlay with retry, a network-quality dot
  with ping, an Esc menu with Controls / Audio / Graphics tabs, and a results screen with every
  player's outcome.

### Multiplayer synchronisation

**Per-client filtering (Milestone 7).** Every client has its own Colyseus `StateView`. The state
is split into a public `players` map (name, colour, role, ready, a coarse status that never says
"downed") and gated maps that only reach the clients allowed to see them: `bodies` (position,
motion, form), `teams` (health, progress, ability timers) and anonymous `entities` (copies and
decoys, with random keys that change on every transform). The hunter receives a survivor's body
only when that survivor is potentially visible (within 10 m or in line of sight from the eye or
nearby points, re-evaluated every 10 ticks, with 1 s of hysteresis), and receives disguised
survivors only as anonymous entities that look exactly like decoys. Survivors see their whole
team and see the hunter only when someone on the team could. Outside a round everyone sees
everything. The full audit, field by field and message by message:
[docs/milestone-7-network-security.md](docs/milestone-7-network-security.md). The bullets below
describe the Milestone 3 design, which still holds inside what each client receives.

- `PlayerState` gained `prop` (the id of the prop they are a copy of, or -1) and `heading` (the
  copy's facing, which turns toward the view at the size class's rate while moving). The room
  state gained `props`: each original's pose and who is copying it. Originals never move, and the
  copy's position *is* the player's, so nothing is sent twice. `props` changes only on transform
  and return, so it costs no bandwidth otherwise.
- **Prediction:** the form is server-confirmed, not predicted, so a click takes about one round
  trip to take effect. When the server's state says the form changed, the client adopts the
  prop's collider and movement and replays its pending inputs. From then on, prop movement is
  predicted exactly like human movement, with the same shared `stepMovement()` and the form's
  parameters. Every prediction world contains every original's collider.
- **Remote players:** the form (and vertical speed, for the somersault) is part of each
  interpolation snapshot, so a transformation appears for others at the same point on the
  timeline as the movement around it.
- **Bit-identical physics on both sides:** `Math.sin`/`Math.cos` are not bit-identical between
  Node and Chromium, which pushed two prop collision radii into different centimetres on client
  and server. Every trig-derived collision input is now quantised (`quantize()` in
  `shared/src/map/geometry.ts`). `npm run test:browser-props` compares a hash of all collision
  inputs between the browser and Node.

### Rendering and performance

**Milestone 7.** The look is stylised low-poly at night, now with surface detail:

- **Detail textures:** one procedural `DataArrayTexture` of 16 surfaces (wood, planks, brick,
  plaster, metal, soil and others), generated at start-up (no image files). Each face's surface and UVs
  come from the map builder, and one shader patch on the shared Lambert material modulates the
  vertex colour. Map details (window frames, weathering streaks, foundations, braced panels) and
  dressing (farmhouse, silos, cellar, yard) are extra map geometry in the same merged mesh.
- **Atmosphere:** a sky-dome shader (gradient, moon glow, stars), height fog that hugs the
  ground (Medium and High), rain, lightning lighting the scene.
- **Characters:** procedural low-poly survivor and hunter rigs (`CharacterRig`), animated in code
  (idle, walk, sprint, air, swing, slam, scan, flinch, slumped in the cage). Each character is one
  skinned mesh: one draw call.
- **Shadows:** blob shadows under characters and props (instanced, at every level; coincident
  blobs are merged so a copy on its original casts exactly one). High adds real-time shadows for
  everything that moves, refreshed at 15 Hz.
- **Post-processing:** Medium adds one full-screen pass (sRGB conversion plus a colour grade and
  a faint vignette); High adds a half-resolution bloom with a high threshold.
- **Assets:** an asset pipeline for glTF binaries (`npm run assets` builds the decorative
  windpump and weathervane `.glb` files from code; `AssetLoader` falls back to procedural geometry
  if a file is missing). Licensing rules: [docs/ASSETS.md](docs/ASSETS.md).
- **Disguise rule:** props, copies and decoys share one material and one batch at every quality
  level; `browser-props` and `browser-visual` check that a copy on its original changes 0 pixels.

**Graphics quality** (Esc → Graphics, remembered per browser; `?quality=low|medium|high`
overrides it; the default is Medium):

| | Low | Medium | High |
|---|---|---|---|
| Max pixel ratio | 1 | 1.25 | 1.5 |
| Moon shadow map | 1024 | 2048 | 2048 + real-time shadows (15 Hz) |
| View distance | 0.75× | 1× | 1.15× |
| Fog | exponential | height fog | height fog |
| Vegetation | 45% (grass to 28 m) | 75% (45 m) | 100% (70 m) |
| Post-processing | none | grade + vignette | bloom + grade + vignette |
| Detail textures | 64 px | 128 px, 4× aniso | 256 px, 8× aniso |
| Point lights (pool, M8) | 6 | 8 | 10 |
| Prop draw distance small / medium / large (M8) | 45 / 58 / 75 m | 60 / 78 / 100 m | 70 / 90 / 115 m |

Measured with `npm run test:perf-m7` (1920×1080, Intel Alder Lake integrated graphics). Average
frame cost (CPU+GPU, the same method as below) in the heaviest scene:
Low **7.3 ms**, Medium **9.6 ms**, High **11.7 ms**, within the Milestone 7 budgets (8 / 11 / 15 ms).
Full tables, percentiles, draw calls and the comparison with Milestone 6:
`test-artifacts/m7/perf/` and the Phase 6 report in
[docs/milestone-7-plan.md](docs/milestone-7-plan.md).

**Milestone 8.** The map roughly doubled (14 point lights, two corn fields, 119 props), which at
first put the 6-player round at 12.4 ms on Low. Three changes brought it back:

- **Point-light pool:** 6 / 8 / 10 real point lights (Low / Medium / High) are assigned before
  every render to the map lights whose range reaches the view, nearest first. A light's range
  ends at its `distance`, so a light that can't reach the view changes no pixel, and the last
  slot fades so swaps happen at zero intensity. The count never changes in play (no recompiles).
- **Corn in 8 culled chunks** (nothing thinned; corn is cover).
- **Prop distance culling** by size class, the same rule for originals, copies and decoys.

Measured the same way (1920×1080): heaviest-scene average Low **7.7 ms**, Medium **10.2–10.8 ms**,
High **12.9–13.2 ms**, inside the budgets; the p95 is within budget in two of three runs and
0.1 ms over in the third. Details, 1280×720 and 2560×1440, and the comparison with Milestone 7:
`test-artifacts/m8/perf/` and the Phase 6 report in
[docs/gameplay-expansion-plan.md](docs/gameplay-expansion-plan.md). The server computes each
match's prop layout during the countdown in ≤ 1 ms slices, so round start doesn't hitch.

The rest of this section describes the Milestone 4 baseline.

- **Draw calls:** all static map geometry is merged into one lit mesh and one emissive mesh,
  with flat-shaded per-face vertex colours and no textures. Corn (~1,660 stalks), grass (1,800
  tufts) and trees (220) are one `InstancedMesh` each. All 54 originals and every player's copy
  are one `BatchedMesh`: one geometry per type, one instance per original or copy, sharing the
  map's material, in a single draw call (`client/src/world/PropView.ts`). The whole map renders
  in 6–7 draw calls, plus 3 per visible human remote player. A player who is a prop adds none.
- **Shadows:** moonlight casts shadows from a static shadow map, rendered once because the level
  never changes, so it costs nothing per frame. Players and props don't cast moon shadows: a
  copy that moved would leave its old shadow behind. Props receive shadows like everything else.
- **Copies look like originals:** same geometry, same material, same scale. A grounded copy's
  height is settled onto the surface under it each frame, because the character controller's
  ground gap varies by about 1 mm, so it sits exactly where an original would.
- **Lights:** 9 unshadowed point lights for warm interiors and window/porch spill. Lit windows,
  lamps and the jack-o'-lantern are unlit emissive geometry, not lights. Hemisphere and ambient
  light keep dark areas readable. Exp² fog.
- **Resolution:** device pixel ratio is capped at 1.5.

Measured with `npm run test:perf` (production build). Each frame cost is N frames rendered back
to back followed by a GPU sync, so it's the real CPU+GPU time per frame. GPU: Intel Alder Lake
integrated graphics (ADL GT2, Mesa/Vulkan), 1920×1080:

| View | Before M4 | After M4 | Draw calls | Triangles |
|---|---|---|---|---|
| Whole farm from above | 6.30 ms | 5.91 ms (~169 fps) | 7 | 86k |
| Inside the corn maze | 5.72 ms | 5.69 ms | 7 | 82k |
| Farmhouse attic | 4.84 ms | 4.79 ms | 7 | 83k |
| Root cellar | 4.56 ms | 4.53 ms | 7 | 82k |
| Yard | 3.29 ms | 3.08 ms | 7 | 83k |
| Living room | 4.29 ms | 4.31 ms | 6 | 46k |
| Barn interior | 3.57 ms | 3.46 ms | 6 | 47k |
| Silo yard | 2.39 ms | 2.22 ms | 6 | 47k |
| Yard, 5 human players running | 5.74 ms | 5.06 ms | 13 | 83k |
| Yard, 5 players as moving prop copies | 4.56 ms | 3.23 ms | 6 | 47k |

Differences are within the integrated GPU's run-to-run variance (±0.5 ms; `test-artifacts/m4/perf-*.txt`).

- **Client:** game logic (prediction, tipping, interpolation, camera, crosshair, props) takes
  about 0.6 ms per frame with 5 humans and 1.2–1.5 ms with 5 prop players. Combat effects are
  pre-allocated (6 bursts of 14 points, synthesised sound), so a swing allocates nothing.
- **Server:** the 60 Hz tick averages 0.68–0.76 ms with 6 players in a match, max under 2 ms.
  The movement physics is about 0.08 ms of that. A swing costs a handful of rays.

## Testing

### Manual, with several browser instances

1. Start server and client as above.
2. Window 1: create a room, note the code.
3. Windows 2–4: use **separate browser profiles or private windows** (or different browsers),
   so each is an independent player, then paste the code and press **Join**.
4. Click into each window to capture the mouse and explore. Only the focused window receives
   keyboard input, so test simultaneous movement with several machines or the automated suites.
5. Close a window: that player disappears for everyone immediately and leaves the roster after
   the 10 s reconnection grace period (instantly if the browser delivered its leave message).
6. With 6 players in, a 7th join shows *"That room is full (6/6 players)."*

### Automated

Each suite has one job. Isolated logic is unit-tested without a server; behaviour that
depends on the network is tested against a real server; the browser suites check only what
needs real rendering or input.

| Command | Needs | Layer | What it checks |
|---|---|---|---|
| `npm test` | nothing | unit | Runs the eight offline suites below |
| `npm run test:physics` | nothing | unit | Movement mechanics on a small fixture level, for humans and every prop size: landing, jump height, sprint, a 17° ramp, a jumpable fence, prop jump heights, prop turn rates, **tipping** (bounded tilt and rate, settles exactly upright, no wobble when walking steadily, impacts, small > medium > large, humans never tip), determinism |
| `npm run test:match` | nothing | unit | Match rules (start needs 4 ready players, countdown/cancel, exactly one hunter, fair rotation over 12 rounds, fixed roles, spectators, end conditions, back to lobby) and combat rules in the real farm (valid hit, damage, knockback and tip, cooldown incl. same-tick swings, survivors can't attack, inactive match, range, cone, walls, ordinary props, human-form survivors, health floor and downing, downed/protected survivors can't be hit), round phases (head start, hunter held, timer, time-up, results and their numbers, every win condition) |
| `npm run test:round` | nothing | unit | Round rules in the real farm: objectives (range, floor, line of sight, persistent progress, interruption by movement / damage / leaving / release, two workers per machine, all 7 machines and all 21 five-of-seven combinations, both doors after 5), **skill checks** (start, success, miss, no press, mashing, frame-exact timing, interruptions, two workers, difficulty), **prisons** (nearest, overflow, rescue at each, simultaneous captures, timeouts), downing (frozen, recovery), capture (range, LOS, interruptions, cage slot, second capture permanent, cage timeout), rescue (interruptions, longest-caged first, health, protection), escape (closed gate, hold time, leaving the zone), disconnects while working / downed / captured / channelling |
| `npm run test:headjump` | nothing | unit | Milestone 8 head-jump in the real farm physics: a landing on the crown stuns for exactly 420 ticks, movement / attack / abilities / interact masked, capture interrupted, the longest-held captive freed; misses (beside, sliding off, too slow, from below); one trigger per landing; immunity; per-survivor cooldown; nobody captured gives only a bonk; two jumpers at once; human-form survivors can't |
| `npm run test:placement` | nothing | unit | Milestone 8 seeded placement over hundreds of seeds: deterministic, every prop supported and overlap-free, machines, prison locks, escape zones, door swings, switches, spawns, keep-outs and walking routes clear, fallbacks valid, quantised poses; time per layout |
| `npm run test:chaos` | nothing | unit | Milestone 6 in the real farm physics: **scan** (only active disguised survivors in range; not ordinary props, decoys, human-form, downed or far ones; quarters relative to facing; result shape; cooldown; roles; phase; mid-slam), **slam** (held during wind-up, recovery, cooldown, air, radius, knockback and tip, damage floor, walls shield, protection, human form, evadable by a large prop 3.2 m out, decoys hit), **decoys** (disguise needed, placement beside you, no overlap, rests on the ground, cooldown, limits, expiry, allowance reset, keep-out at objectives / door swings / escape zone, a swing hits it like a player, three hits down it silently, capture reveals it, never escapes), **burst** (per size: capped speed, distance vs walking; facing; cooldown kept across transforms; walls; air; human form; input rules), **doors** (toggle, blocks movement, cooldown, reopen, anti-trap, range, both sides, reset), **lights** (toggle, groups independent, cooldown, auto-restore with flicker, switch back on, event flicker, groups near a spot), **distractions** (hunter can't, delay, never names who, cooldowns, use limit), **no anti-camping** (Milestone 8: a hunter waiting at a prison or door changes nothing) |
| `npm run test:props` | nothing | unit | Prop catalogue and forms; server prop rules: valid/invalid/out-of-range/obstructed/occupied targets, the copy begins at the original and can walk out of it while the original still blocks others, simultaneous claims, repeated clicks, cooldown, switching from third person; return to normal (copy gone, nearest spot that fits, no space, mid-jump); originals never move; leaving; third-person camera in the open and against a wall; prop movement by size, doors, under-table gaps, walls, stairs, determinism |
| `npm run test:map` | nothing | unit | Farm map: collision/visual parity (20k rays), spawns, match spawns (clear, grounded, hunter far from survivors), a bot walking every area (including the north corn, orchard and pasture) with props in place, blocking; prop placement: on a surface, no overlaps, visuals inside the collider, spread over every area; the routes walked again with 5 seeded layouts |
| `npm run test:net` | server | integration | Room codes, 6-player cap, input validation, rate limiting, leaving and abrupt disconnects |
| `npm run test:net-props` | server | integration | Prop transformation over the real protocol with 6 clients: simultaneous requests, repeated clicks, invalid/occupied/obstructed targets, state and ownership identical on every client, the copy begins at the original and the original never moves, copy movement sync and walls, return to normal, consented leave, drop + automatic reconnection, drop without return. Also starts its own server with 100 ms simulated latency: movement **and tipping** stay identical to the server's |
| `npm run test:net-match` | nothing (starts its own server) | integration | A whole match with 6 clients: 3 ready can't start, all ready → countdown → head start (hunter held) → active, exactly one hunter and identical roles on every client, role spawns, the hunter can't transform, survivors can't attack, the hunter crosses the farm, a hit's damage/knockback/events reach the right clients, spammed swings vs. cooldown, an ordinary prop hit reveals nothing, out of range, downing for everyone, survivor and hunter disconnects, back to the lobby and a new round |
| `npm run test:net-round` | nothing (starts its own servers) | integration | Full rounds with real clients and short test timings: a 6-player round from lobby to results (head start, closed-gate escape refused, interrupted and contested objectives, gate opening, down → capture → reconnect in the cage → rescue → protection, four escapes, a permanent second capture, survivors' win, identical results everywhere, full reset to the lobby); disconnects in countdown, head start (hunter), active (while working, downed, captured; the last survivor) and results; reconnection while downed and captured; the core flow with 80 ms latency and 5% lost inputs; hunter wins by capturing everyone and by time running out. Milestone 8: five of seven machines, skill checks over the wire (miss, mashing, co-workers; check messages only to their survivor), prisons, the head-jump with real clients, and seeded layouts identical on every client |
| `npm run test:net-chaos` | nothing (starts its own servers) | integration | Milestone 6 with six real clients: scan (result only to the hunter with just `{count, quadrants}`, personal warnings, cooldown), slam (the hunter's client predicts the lock, knockback and damage seen by all, range), burst (prediction agreement), decoys (synced as type + pose with no owner field, a hit is the same broadcast as any hit, no `hurt` to anyone, refusals to the requester only), doors (sync, blocked movement predicted without corrections, anti-trap), lights, the bell (rigger told, everyone gets the firing), capture, then a hunter waiting at the prison (Milestone 8: no alerts, no meter) and the rescue, thunder (same events for all), reconnects mid-burst and with a decoy out, the owner leaving removes their decoy, **leak checks** over every message each client received, the round ending with effects in flight; then everything again with 80 ms latency and 5% input loss |
| `npm run test:explore` | server | integration | 6 networked bots exploring different areas at the same time (props are solid obstacles); floor checkpoints verified against the server |
| `npm run test:browser` | server + client | end to end | Lobby, keyboard movement, remote rendering and smoothness, sprint, jump seen by others, capacity message, tab close, Leave button |
| `npm run test:browser-props` | server (TEST_HOOKS=1) + client | end to end | Crosshair white/yellow/red, click to transform, the copy starting on its original with **no z-fighting** (0 pixels differ), third-person camera and smooth transitions, capsule and label hidden, exactly one copy with the original's geometry, remote copy motion, **tipping scenarios for a small, medium and large prop** (bounded, smooth frame to frame, upright after landing, the same angle for the player and an observer, screenshots), R removes the copy, browser/server collision fingerprint |
| `npm run test:browser-match` | server (TEST_HOOKS=1) + client | end to end | **A full six-player round in the browser:** hunter and survivor pages + 4 bots, short timings. Lobby HUD and the real Enter key, countdown, head start (hide banner, hunter blindfolded and held), timer strip and hunter counts, guidance arrow, holding the real E key at the fuse box (work bar, busy lamp seen by the hunter), the gate opening, disguise, the M4 combat checks (ordinary vs disguised drum, effects, damage, knockback, hunter HUD reveals nothing), downed (frozen, copy stays), capture with the hunter holding E, the cage, a bot's rescue (50 health), escape, results on both screens, back to the lobby; screenshots in `test-artifacts/m5/` |
| `npm run test:browser-chaos` | server (TEST_HOOKS=1) + client | end to end | Milestone 6 in a six-player browser round (hunter and survivor pages + 4 bots, real Q / F / E / M keys): ability HUD, decoy drawn as an identical copy on both screens, burst, scan radar and pulse and warning, radar gone after 3 s, slam danger ring and hit, door prompt and swing, breaker measured in pixels (darker, not black), bell, thunder heard by both, capture, then the hunter waiting at the prison with no meter or alert (Milestone 8), volume slider and mute remembered, no page errors; screenshots in `test-artifacts/m6/` |
| `npm run test:net-security` | nothing (starts its own server) | integration | **Milestone 7 leak tests** over every state patch and message each client received: in the lobby everyone sees everything; in a round the hunter gets a nearby human-form survivor but never a disguised one (only anonymous entities), a survivor hidden in the cellar is culled until the hunter could see them; re-keyed copies on a disguise switch; reconnects (disguised, mid-objective, after door/light changes, captured) keep the right view; the spectator gets the hunter and nothing team-only; no owner on any prop, copies and decoys one entity type, random keys; scan, camp and team-only messages only to their recipients |
| `npm run test:browser-visual` | server (TEST_HOOKS=1) + client | end to end | Milestone 7 rendering: the decorative `.glb` assets load, and the procedural fallbacks fill in when they can't; at Low / Medium / High: post-processing, shadows and texture detail as specified, vegetation density, blob shadows, a copy on its original pixel-identical to the original alone; frame cost rises with quality; no page errors |
| `npm run test:browser-ui` | server (TEST_HOOKS=1) + client | end to end | Milestone 7 UI: title screen and in-round HUD at several resolutions (on screen, no overlaps), lobby panel, the Ready button and countdown, Esc menu tabs with a live quality change, the reconnect overlay after a network drop (same player restored), results with each player; no page errors |
| `npm run test:perf-m7` | server (TEST_HOOKS=1) + client | tool | Every scene at Low / Medium / High (Milestone 8 adds the orchard, north corn, stable, pasture and whole-map scenes): average, p95, draw calls, triangles, GPU resources, client CPU, server tick (`SERVER_LOG=<server output>`); writes `$OUT/perf-m7.md` (default `test-artifacts/m7/perf/`) |
| `npm run test:screens` | client | tool | Screenshots of every area (`QUALITY=low/medium/high`, `OUT=dir`) |
| `npm run test:perf` | server (TEST_HOOKS=1 for the last scene) + client | tool | Frame cost per area, with 5 human players, with 5 prop players, and in a live round with Milestone 6 effects all at once (decoys, bursts, lights off, a door swinging, thunder, scan + slam); `AB=0` skips the props on/off comparison, `CHAOS=0` the effects scene, `QUALITY=low/medium/high` |

`tests/support/netBot.ts` is a headless player shared by the integration tests. It predicts,
reconciles (including tipping), mirrors props and sends transform requests, swings and ready
toggles exactly like the browser client, applies the same per-role input rules, records round
events, holds E (`hold()`) and can drop a share of its input messages (`dropRate`).
`npm run typecheck` also checks the test code.

Use `SERVER_URL=ws://…` and `CLIENT_URL=http://…` to target other ports. Browser tests need
Playwright's Chromium (`npx playwright install chromium`). They render on the real GPU through
Vulkan. Set `GPU=0` to use SwiftShader software rendering instead, which is much slower. The
client exposes a `window.__niddy` debug hook only in dev mode or with `?debug=1`. It provides
positions, roles and health, a free camera, render stats, prop and copy poses, pixel reads, and
`click()` / `ready()` for tests, because headless Chromium never grants pointer lock. With a
server started with `TEST_HOOKS=1`, `?hunter=1` asks to be the hunter and
`__niddy.teleport(x, y, z)` moves the player, `?fast=1` (room creator) uses the short test
timings and `&thunder=N` makes thunder roll every N seconds; a normal server ignores those and
disconnects anyone sending a teleport.

## Project structure

```
niddynight/
  shared/src/                     # imported by client AND server as @niddynight/shared
    constants/                    # rates, capacity, movement tuning, capsule size, prop rules + tipping,
                                  #   balance.ts (all gameplay tunables in one place)
    types/player.ts               # MoveInput, MoveState, NetPlayer, NetProp, NetObjective, statuses, buttons
    rules.ts                      # allowedButtons(role, status, phase): same input rules on both sides
    physics/doors.ts              # DoorColliders: open/closed leaf colliders (server + client prediction)
    protocols/messages.ts         # input wire format (+ transform target), notices, validation
    props/
      types.ts                    # PropType (catalogue entry) vs PropInstance (placed prop)
      catalog.ts                  # the 30 prop types; collision derived from geometry
      placement.ts                # Milestone 8 seeded, validated prop layout (generatePropLayout)
      physics.ts                  # forms, PropColliders, crosshair ray, fit test, exit search
      bounds.ts                   # shape vertices, scaling, bounds
    map/
      types.ts                    # MapDefinition, shape/light/decor types
      geometry.ts                 # shared vertex generators, rect subtraction, euler->quat
      builders.ts                 # wall(), stairs(), slab(), gableRoof(), place()…
      furniture.ts                # palette + furniture/prop kits
      farm/                       # layout.ts, terrain.ts (+cellar), farmhouse.ts, barn.ts,
                                  #   cornfield.ts, silo.ts, yard.ts, orchard.ts, pasture.ts,
                                  #   props.ts (119 placements + placement slots),
                                  #   sitePositions.ts + objectives.ts (7 machines, 4 prisons, 2 doors),
                                  #   interactives.ts (doors, light switches, distraction devices),
                                  #   farmMap.ts (FARM_MAP)
    physics/world.ts              # Rapier world from a MapDefinition (colliderDescForShape)
    physics/movement.ts           # stepMovement(): the one movement function both sides run (any form)
  server/src/
    index.ts, config.ts
    rooms/NiddyRoom.ts            # room lifecycle, input handling, 60 Hz tick (+ cost logging),
                                  #   per-client views (flushPlayers / flushEntities)
    rooms/PlayerRecord.ts         # server-only player record (the rules run on these)
    schemas/RoomState.ts          # synchronised state: public players, gated bodies / teams / entities
    systems/VisibilitySystem.ts   # who may see whom (distance, line of sight, hysteresis)
    systems/InputQueue.ts         # per-player input buffer, dedupe, anti-speedhack budget
    systems/PropSystem.ts         # prop ownership + transformation lifecycle (the only writer)
    systems/MatchSystem.ts        # lobby/countdown/preparation/active/ended, fair hunter selection, end conditions
    systems/RoundSystem.ts        # objectives, downed, capture, cage, rescue, escape (timed interactions)
    systems/AbilitySystem.ts      # Prop Scan, slam shockwave, decoys (placement, limits, expiry)
    systems/InteractionSystem.ts  # doors, light groups, distraction devices (press E)
    systems/HeadJumpSystem.ts     # Milestone 8 head-jump detection, stun, immunity, cooldown
    systems/CombatSystem.ts       # hunter swings: validation, damage, knockback
    systems/roomCodes.ts          # room-code allocation
    physics/PlayerBodies.ts       # Rapier world (map + prop colliders), player bodies and forms
  client/
    index.html                    # lobby / HUD / pause markup
    src/main.ts                   # app shell: lobby <-> session, render loop, debug hook
    public/assets/                # built .glb files (npm run assets)
    src/core/                     # config, Renderer, GameSession (fixed-step loop, crosshair,
                                  #   prop driving, camera transitions), quality.ts (presets)
    src/render/                   # detail textures, surfaces, height fog, PostFX
    src/assets/                   # AssetLoader (glTF + fallback), procedural kits
    src/camera/                   # FirstPersonLook (pointer lock)
    src/player/                   # KeyboardInput, LocalPlayer (prediction), RemotePlayer (interpolation),
                                  #   CharacterRig (procedural animated characters)
    src/networking/               # NetworkClient, ServerClock, views.ts (filtered state -> client model)
    src/fx/Effects.ts             # pooled particles, synthesised sounds, ambience, thunder, volume/mute
    src/fx/AbilityFx.ts           # scan pulse, slam danger ring and shockwave (reused meshes)
    src/world/                    # Environment (lights/sky), staticGeometry (merged mesh), decor
                                  #   (instancing), PropView (all props in one BatchedMesh),
                                  #   RoundView (machine/prison/door lamps, door leaves, escape rings),
                                  #   LightView (switchable groups, flicker, lightning), DoorView,
                                  #   DeviceView (bell, crate stack, tractor), Rain, BlobShadows
    src/ui/                       # Lobby, Hud, styles
  tests/                          # see the table above; routes.ts is shared by map + explore tests
    fixtures/testLevel.ts         # the Milestone-1 test field, kept for the physics unit test
    support/netBot.ts             # headless predicting player for integration tests
  scripts/                        # glb.ts (minimal glTF writer), build-assets.ts
  docs/                           # milestone plans, network security audit, ASSETS.md
```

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

Milestones 2–7 added no new dependencies (Milestone 7's post-processing and glTF loading use
three's bundled examples). `BufferGeometryUtils` and `BatchedMesh` ship
with three.

## Known limitations

Gameplay and content expansion (Milestone 8):

- **Balance is untested with people.** Five of seven machines, the skill-check numbers, the
  7 s stun, the 15 s immunity and the 40 s cooldown are all guesses in `balance.ts`.
- **The head-jump uses the hunter's current server position**, not lag-compensated; a jumper with
  high latency must aim a little ahead of a running hunter.
- **Props jump 2–2.2 m**, so they can now reach some furniture tops and fence rails they couldn't
  before. Nothing is out of bounds, but some hiding spots are new.
- **Skill checks need a keyboard E press**; there is no alternative binding.
- **Seeded placement** keeps a prop's authored pose when no candidate fits (a few percent of
  props per match); those props sit where they always do.
- **Distance culling** hides props beyond 45–115 m (by size and quality level), already deep in
  fog; on Low a very attentive player may notice a small prop appear at the edge of the fog.
- **Escape doors are a pair**: they always open together, never one at a time.
- **Performance margins are thin** on the reference integrated GPU at 1920×1080: Low triangles
  at 96% of budget, the p95 frame time 0.1 ms over budget in one of three runs at each level.
  At 2560×1440 the 1080p budgets are exceeded (Medium/High p95 21–26 ms).
- **With more point lights in view than pool slots** (6 on Low), the farthest are dropped
  (faded, not popped). Only wide views of the farmhouse and yard reach that many.

Visuals, audio and network filtering (Milestone 7):

- **Copies and decoys are anonymous, not invisible.** The hunter receives every copy and decoy it
  could see as an `entity` with a random key, so a modified client still sees that an object is a
  player-made copy (not an original map prop) when one is in view. It never learns whose it is,
  whether it is a decoy, its owner's health, or anything out of view. Hiding a copy among the
  originals on the wire would mean sending every original as an entity too; see the audit.
- **Potentially visible means generous.** A survivor within 10 m or in line of sight of the
  hunter's eye or four points around it is sent, so a wall-hack shows survivors that are just
  around a corner. That is deliberate: tighter culling would make players pop in.
- **No edge antialiasing on Medium and High.** Post-processing renders to an off-screen target;
  4× MSAA there cost 13–25 ms per frame on the reference integrated GPU, so it's off. Low renders
  straight to the screen with the browser's antialiasing.
- **Real-time shadows only on High**, refreshed at 15 Hz (so a fast mover's shadow steps
  slightly). Low and Medium use blob shadows.
- **Characters are procedural** (boxes with code-driven animation), not authored models; no
  facial animation and no foot IK on stairs.
- **The p95 frame time on Low is close to its budget** in a six-player round with every effect at
  once (about 11.7–11.9 ms against 12 ms, measured pessimistically).
- **All audio is synthesised**; there are no recorded sounds and no reverb zones.

Abilities and environment (Milestone 6):

- **No third hunter ability.** The optional tracking ability is deferred: it would overlap with
  the scan.
- ~~A modified client can tell decoys and copies from originals~~: partly addressed in
  Milestone 7 (owners, prop ids and positions are no longer public; see above).
- **The hunter learns it was a decoy only by investing a capture** (or from where it stands
  still). Hits, slams and "downing" look identical; the HUD hides active vs down from the hunter
  for that reason.
- **Scan quarters are relative to where the hunter faced** when scanning. Turning afterwards
  doesn't rotate the radar.
- **Door leaves block players and props, but swing visually in 0.3 s while collision switches
  instantly.** Someone pressing against a door the moment it shuts is stopped a frame early.
- **The crate stack is visual only** (its pallet is solid, the crates are not), and the bell and
  tractor don't move anything.
- **Thunder is not directional.** (Since M7 other positional sounds are panned left/right.)
- **Lights fade on the client only.** The server state is on/off plus a flicker window, so a
  client that joins mid-flicker flickers in step with everyone else, but a fade already in
  progress starts from full.
- **Balance is untested with people.** Every new number is in `balance.ts`.

Rounds, objectives, capture and escape (Milestone 5):

- ~~**The hunter can camp the cage or the gate.**~~ Milestone 6 added anti-camping and Milestone 8 replaced it with four prisons, two doors and the head-jump. Originally: there is no anti-camping rule; the 90 s cage
  timeout and the 4-station choice are the only pressure valves. Needs playtesting.
- **Escape is passive:** standing in the zone for 3 s; no E press needed. Interact isn't
  required because the gate is the end goal and E is busy elsewhere.
- **Downed survivors can't crawl**, and a downed copy can't be picked up or moved, only captured.
- **One rescue frees one survivor** (the longest-caged). Rescuing several takes several channels.
- **Capture and rescue are not lag-compensated** either: they're judged from current server
  positions, which is fine at these ranges and durations.
- **The guidance arrow is 2D** (bearing only); it doesn't tell you a station is on another floor.
- **Station lamps are visible to the hunter**, by design: working an objective is a risk.
- **Balance is untested with people.** Round length, work time, objective count and capture
  rules are guesses, all in `balance.ts`.

Hunter and combat (Milestone 4):

- **Only disguised survivors can be hit**, as specified. A survivor running around in human form
  is safe from the club. `BALANCE.melee.canHitHumanSurvivors` turns that on.
- **Knockback reveals a disguise**, because the copy is pushed and an ordinary prop never moves.
  That is how it would look in reality; there is no other tell.
- ~~A modified client could read who is disguised~~: fixed in Milestone 7 by per-client
  filtering.
- **Spectators can only watch.**
- **Swing hits are not lag-compensated.** The server judges the swing at the tick it arrives, using
  everyone's current positions, while the hunter sees survivors 100 ms in the past. A fast-moving
  copy can be missed by a hair.
- **Tipping is visual only.** The collider stays upright, so a tipped copy can dip a corner into a
  wall for a moment.
- **Effects are simple:** square dust particles and synthesised sounds (no audio files).
- **Test hooks:** browser tests need a server started with `TEST_HOOKS=1`.

Props (Milestone 3):

- **Copies don't block anyone.** Like all players, a copy's collider is a sensor, so a human can
  walk through a copy while the original blocks.
- **One copier per original.** Two players can't copy the same prop at the same time.
- **Collision is a bounding cylinder.** Props turn freely without rotating into walls, and their
  visuals never clip. Long props like the hay bale (1.2 × 0.6 m, radius 0.69 m) stop a little
  before their visible edge, and the crosshair is equally generous.
- **The transform waits for the server** (about one round trip plus up to one input batch). The
  camera glide hides most of it.
- **Props don't cast moon shadows**, deliberately, since the shadow map is static. Ordinary and
  controlled props are lit identically.
- **Large props can't reach upstairs.** They don't fit the 1.2 m doors, the barn's 1 m loft
  stairs or the kitchen cellar stairs; the wheelbarrow doesn't fit any stairwell. By design,
  but it limits where large props can hide.
- **Props jump about as high as people**, so every size clears the 0.9 m paddock fence, and small
  props get onto furniture.
- **Prop orientation follows the view while moving**, rate-limited by size; there is no separate
  rotate key.
- **The third-person camera can see around corners a little.** It sits behind and above the
  prop, never inside geometry.
- **Headless tests can't use pointer lock**, so the browser tests click through the debug hook,
  which queues exactly what the mouse handler queues.

Carried over from Milestones 1–2:

- **Doors are static openings.** No interactive doors yet, as specified.
- **Players pass through each other.** Player colliders are sensors, because blocking would make
  prediction depend on other players' past positions.
- **Point lights are unshadowed**, so interior lamps also faintly light the outside of nearby
  walls. It reads as light spill, but it isn't physically accurate.
- **Static shadows.** The moon's shadow map is rendered once; since M7 moving things get blob
  shadows (and real-time shadows on High).
- **Some rooms are dim.** The bedrooms and hayloft are the darkest areas. Contents are
  identifiable, but brightness may need a pass on real monitors.
- **Some tight spots.** Doors are 1.2 m for a 0.7 m player capsule. The hallway passes beside the
  attic stairs at 1.3 m wide. Fine for walking, but tight when two players meet.
- **The kitchen stairwell railing** is a solid half-wall, which reads a bit like a counter.
- **Visual-only details have no collision:** rugs, lamp shades, the scarecrow's arms and the
  perimeter fence. The boundary collision is a separate invisible wall on the same line.
- **Hitches longer than 250 ms** (frozen tab, big network spike) cause a small, smoothed position
  correction.
- **Closing a tab** hides the player instantly, but the roster slot is held for the 10 s
  reconnection window unless the browser delivered its leave message.
- **Room codes are unique per server process.** Multi-process scaling would need Presence/Redis.
- **Client bundle:** `rapier3d-compat` inlines its WASM (~4.3 MB raw, ~1.6 MB gzipped).
- **Browser tests share one GPU.** All test players render on the same GPU, so 7+ simultaneous
  pages slow each other down. That's a test-harness limit, not a game one.
