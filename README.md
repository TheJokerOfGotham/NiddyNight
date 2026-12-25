# NiddyNight

Browser-based asymmetric multiplayer horror game (2–6 players, first-person, stylised low-poly).

**Current state: Milestone 8, gameplay and content expansion** (on top of Milestone 7's visual
overhaul, Milestone 6's abilities, doors, lights and distractions, and Milestone 5's complete
round). Players create a private room, share a 5-character code and join (up to 6). The setting
is a night-time farm of about 138 × 108 m: farmhouse (living room, kitchen, two bedrooms,
bathroom, attic), barn with hayloft, a two-part corn maze, silo yard, an underground root cellar
with three exits, an orchard with a cider-press shed, and an east pasture with a stable, a
machine shed, a coop, a water tower and an abandoned dairy barn.

Everyone warms up in the lobby; when at least two players are ready, a round starts with one
**hunter** and 1–5 **survivors**:

- **Survivors** get a 20 s head start to hide while the hunter is blindfolded. They disguise
  themselves as copies of any of the farm's 198 props of 44 types (third-person camera; the
  original stays put as a decoy). The props are rearranged by a fresh seed every match. Survivors
  must repair **5 of the 7 machines**, passing **skill checks** on the way (press E when the
  needle crosses the window), to **power the two escape gates** (north and east), then open one
  at its switch (30 s of work, progress kept) and escape through it.
- **The hunter** searches in first person and clubs suspicious objects. Hits break a disguise
  first (a bigger one takes more), then **down** the survivor (three from full health); pressing **E** next to it **picks them up**, and the
  hunter **carries** them to any of **four prisons** and locks them in at its lock. A teammate can
  **rescue** them at that prison's lock. Landing on the hunter's head as a prop (**head-jump**)
  stuns the hunter for 3 s and drops the survivor being carried (it never opens a prison). A
  second capture is permanent.
- **Survivors win** if at least one escapes. **The hunter wins** if every survivor is captured or
  out, or the 9-minute timer runs out first. A results screen follows, then the lobby.
- **Abilities (Milestone 6):** the hunter has **Prop Scan** (Q) and **Ground Slam** (F);
  disguised survivors can drop a **Decoy** (Q) and **Burst** (F). Five doors open and close, three
  switches darken parts of the farm, and survivors can rig a bell or a crate
  stack as distractions (and drive the barn tractor once a round; see Tractor). Thunder rolls, lights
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
| `VOICE_STUN_URLS` | server environment | Google's public STUN server | Voice STUN servers, comma-separated (`none` disables) |
| `TURN_URLS` | server environment | unset | Voice TURN relay URLs (`turn:` / `turns:`, comma-separated), for players behind strict NATs or firewalls. Needs credentials: |
| `TURN_SHARED_SECRET` | server environment | unset | coturn `use-auth-secret` secret: the server mints short-lived credentials per player (`TURN_TTL` seconds, default 3600) |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | server environment | unset | Static TURN credentials instead (e.g. a hosted TURN service) |
| `TEST_HOOKS` | environment | unset | `1` enables test-only hooks (pick Hunter on joining, teleport) used by the browser/match tests. Never set in real play |
| `VITE_SERVER_URL` | `client/.env` | `ws://<page host>:2567` | Server WebSocket URL (baked in at build time) |
| `VITE_ICE_SERVERS` | `client/.env` | none | Extra voice ICE servers baked into the client, a JSON array of `RTCIceServer` (prefer the server's `TURN_*` settings: they change without a rebuild and keep secrets out of the client). `?ice=none` uses host candidates only; `?voice=0` turns voice off for that browser |

Copy the `.env.example` files to `.env` to change them. With the defaults, friends on the same
LAN can open `http://<your-LAN-IP>:5173` and connect automatically.

## Controls

These are the default keys. Every keyboard action can be **rebound** in **Settings → Controls → Keyboard**
(a primary and an alternate key each) and every controller action in **Settings → Controls → Controller**;
picking a key that is already in use swaps the two, and **Reset** restores this table.
Bindings are remembered on this computer (`niddynight.keys`, `niddynight.padmap`;
`client/src/input/bindings.ts`). Hints, prompts and the tutorial always show your own keys.

| Input | Action |
|---|---|
| Click / **Play** | Capture mouse (Pointer Lock) |
| W A S D | Move |
| Mouse | Look |
| Space | Jump (hold to re-jump on landing). As a prop: about 2 m, high enough to land on the hunter's head (head-jump), tipping as it takes off and lands; press again in the air for one more jump |
| Shift | Sprint (humans and the hunter; props can't sprint) |
| C | **Rollable prop** (barrel, drum, tyre, keg, bucket, cans, log stump, propane tank) moving at least 60% of walk speed: press to tip onto its side and roll; **press again to stand back up**. A press held before you move off tips it as soon as you're fast enough; holding C never toggles twice. While lying: W/S push, A/D or mouse steer, Space stands up (or hops while rolling fast) |
| Enter | Lineup: go to the farm (after picking a role). Farm warm-up: ready / not ready |
| 1 · 2 (or ↑ · ↓) | Lineup: pick **Survivor** · **Hunter** |
| T | Mute / unmute your microphone (also the microphone icon in the lineup and Settings → Audio) |
| V | During a match: switch **Global Voice** on / off for the whole room |
| Left click | **Survivor** (and everyone in the lobby): become a copy of the prop under the crosshair (the crosshair opens into an **amber ring** over one you can copy, a **slashed red ring** over one someone is already copying, or over their copy); clicking another prop while transformed switches. **Hunter:** swing the club. **Spectating:** watch the next player |
| 1–9 / click a name | **Out of the round (eliminated or escaped):** watch that teammate. The **spectate bar** (bottom left) lists the survivors still in play, with the watched one highlighted; it stays clickable with the mouse released (Esc) |
| R | Return to normal form (the copy disappears, you stand where it was) |
| E (hold) | **Survivor:** work a machine, open a powered escape gate at its switch, or rescue at a prison lock (gates and rescues also work while disguised; machines only in human form). **Hunter:** lock up the carried survivor at a prison lock |
| E (press, hunter) | Pick up a downed survivor within reach (one press); while carrying, away from a prison lock, put them down again |
| E (press, during a skill check) | Stop the needle: inside the window is a success, anywhere else a miss (the machine bangs) |
| E (press) | Open / close a door, flip a light switch; **survivor:** rig a distraction (it goes off 3 s later), milk a cow (once a round), or put hay in its trough. A hold-E channel nearby always wins. With none of those in reach: open / close a **small cupboard** (an original or anyone's copy), or send a **birdhouse**'s birds flying |
| Q | **Hunter:** Prop Scan. **Survivor (disguised):** drop a decoy |
| F | **Hunter:** Ground Slam. **Survivor (disguised):** burst |
| M | The whole map, over the scene; again to close it (play goes on) |
| N | Mute / unmute the sound (volumes in Settings → Audio; quality and full screen in Settings → Graphics) |
| Esc | Open the menu, and close it again: straight back to play (in full screen in Chrome or Edge too, without leaving it; hold Esc to leave full screen). You stand still while the menu is open (Leave room is here and asks to confirm; on the farm warm-up **Room → Change role** goes back to the lineup). In the lineup the cursor is free and Esc opens / closes the menu |
| F3 | Network stats overlay (fps, ping, pending inputs, prediction corrections) |
| F4 | Playtest view: red collision outlines and object id labels (off by default, remembered; see [docs/TESTING_BRANCH.md](docs/TESTING_BRANCH.md)) |

### Controller

Any controller the browser exposes through the Gamepad API (standard mapping; Xbox names,
PlayStation in brackets). It feeds the same button bitmask as the keyboard
(`client/src/player/GamepadInput.ts`); only driving the tractor is analog, sent as two extra
numbers in the input frame. No pointer lock is needed: once you play on the controller, the menu opens only with Start.

**Controllers the browser doesn't map** (many budget / Android-style pads such as the EvoFox One S,
BETOP or ShanWan come through raw, so B reads as A, RB as RT and RT as Start) are translated to
the standard layout first (`client/src/player/padLayouts.ts`): by the browser's own mapping, a
known USB id, or the pad's shape (Xbox raw, generic Android-style HID gamepad, DirectInput). If a
pad is still read wrong, pick its layout under **Layout** in Settings → Controls → Controller
(remembered per controller); the line beside the title names the pad and shows the buttons held right now.

| Controller | Action |
|---|---|
| Left stick · right stick | Move (8 directions, like WASD) · look |
| RT (R2) | Survivor: copy the prop under the crosshair · Hunter: swing |
| LT (L2) | Sprint (normal form) · roll (round props; props can't sprint) |
| A (✕) | Jump |
| B (○) | Return to normal form |
| X (□) | Interact (hold, as E) · skill checks (press) |
| Y (△) | Ready / not ready (farm warm-up) |
| LB (L1) · RB (R1) | Hunter: Prop Scan · Ground Slam · Survivor (disguised): decoy · burst |
| D-pad ↑ · ↓ | Mute your mic · Global Voice on/off |
| View (Create) | The whole map, open / close |
| D-pad ← · → | Lineup: Survivor · Hunter · spectating: switch who you watch (also LB / RB) |
| On the tractor | RT (R2) drive · LT (L2) brake / reverse · left stick steer, all analog (the triggers follow the RT / LT bindings above; the stick pushed up or down drives too) · X (□) get off |
| Start | Menu: D-pad / left stick move between controls (← / → also move sliders and lists), A chooses, B goes back |

In the lineup **A** goes to the farm and **Y** changes your name. The How to play slides take ← / → and B. The whole game,
title screen included, works on a controller alone: **A on the name or room-code field opens an
on-screen keyboard** (A types, X deletes, Y adds a space, Start or Done finishes; a complete room
code moves on to Join).

**Menus work the same on every input** (`client/src/ui/MenuNav.ts`): the highlight (white, with an
amber dot) moves with the D-pad / left stick or the arrow keys (Tab too), A or Enter selects, B or
Esc goes back one list, and the mouse hovers and clicks as usual.

**Settings** (the Esc / Start menu, and **Settings** on the title screen;
`client/src/ui/SettingsView.ts`) is a list that leads to lists:

- **Controls → Keyboard:** primary and alternate key per action (Esc cancels, Delete clears a slot).
- **Controls → Mouse:** sensitivity (25–300%) and invert vertical.
- **Controls → Controller:** button bindings (Start and Home stay reserved),
  sensitivity (25–200%), invert vertical, vibration, and the layout (Auto or a fixed one); beside
  the title, the pad's name and the buttons held right now.
- **Audio:** master (with mute), ambience, effects, voice, microphone; credits.
- **Graphics:** quality and full screen.
- **Interface:** interface size (80–140%, scales every menu and the HUD), skill check size
  (80–180%, on its own) and reduce motion (follows the system until it is switched),
  and the minimap: new (turns with you) or old (whole farm, north up).

- **Hints follow the device:** every hint draws your bound key as a keycap, or the controller button
  as a button icon while you're on the controller, and keys again as soon as you use the keyboard
  or mouse.
- **Vibration** (where the browser supports it): a faint tap for each menu step, choice and Back; a hit (stronger when the disguise breaks), being
  downed, being picked up, a head-jump stun (hunter), a skill check appearing and a missed one.

## The farm

```
                     north (-Z)                       z=-84
   ┌──────────────────────┬────────────────────────┬────────────────────────┐
   │ NORTH CORNFIELD      │ ORCHARD                │ EAST PASTURE           │
   │ x -46..-6            │ x -4..42               │ x 44..88, z -84..24    │
   │ irrigation pump (M)  │ cider press shed (M)   │ machine shed (M)       │
   │                      │ pickers' hut · pen (P) │ dairy barn · tower     │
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
  2.4 m tall at the paths and rises towards the middle of each stand (2.9 m in a single row), which
  blocks sight. People can't jump it; a prop's double jump gets it onto the top and over a row. Nobody can stay on top of it, you slide off into the nearest path. There are two clearings (scarecrow, broken
  cart), no dead ends, and five exits: two east to the yard, three south, one of which is
  stairwell B.
- **Silo yard:** two silos with a grain auger, a lean-to shed, a fuel tank, a tractor and a plough,
  pallets, hay and a floodlight.
- **Root cellar:** two storage rooms and corridors 2.4 m high, three ways in or out: stairwell A
  (yard, west of the house), stairwell B (into the corn maze) and stairs up through the kitchen
  floor. There are no dead ends: yard → A → cellar → kitchen → house → yard is a loop.
- **North cornfield (Milestone 8):** 16 more rows of maze (x −46..−6, z −80..−48), joined to the
  old field through gaps in its north edge. The middle clearing holds the irrigation pump.
- **Orchard (Milestone 8):** rows of fruit trees with solid trunks and canopies (over head height; nobody can stay on top: you slide off), a central lane (x 16.5–23.5)
  running to the north gate, the cider-press shed (a machine, with a lantern and a light switch),
  the pickers' hut and the orchard pen (a prison).
- **East pasture (Milestone 8):** the stable (doors west, east and south; stalls; a loft up a
  staircase; a light switch), the machine shed with the fuel pump, a chicken coop, the water
  tower, paddock fences, a log pile, the pasture pen (a prison) and the east gate.
- **Dairy barn** (`shared/src/map/farm/dairy.ts`, x 46..84, z −80..−67, north of the machine
  shed): an abandoned whitewashed barn with a rusty roof and a cupola, so it reads from afar.
  - Main barn: an always-open big doorway (south), a back door (north), stalls along both long
    walls, a hayloft over the north end up stairs along the east wall, a hanging bucket and tools.
  - Milking room (west): open to the main barn and to the west, a door south; milking stalls with
    pipework, a bulk milk tank, a wash station and a leaking pipe.
  - Feed room (east): open to the main barn, a door south; shelves, a grain bin that blocks sight,
    and a storage platform up a short stair.
  - Outside: a muddy yard with puddles and a manure cart, a cattle pen with a water trough and a hay
    rack, a lean-to over old equipment, a rusty bell and a second crate stack.
  - Five cows stand in its stalls, two in the milking room and three in the main barn; seven stalls
    are empty. See The cows.
  - Every room has two or more ways in and an open doorway, so none can be shut. It holds no
    machine, prison or spawn: it is a place to hide, with 55 props of its own.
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
shapes (boxes, N-sided cylinders and cones, triangular prisms, ramps, hipped blocks), point lights, spawn points, and a
description of visual-only vegetation. Higher-level builders (`wall()` with door/window openings,
`stairs()`, `gableRoof()`, `slab()` with holes, furniture kits) only produce these primitives.
`stairs()` draws its steps without collision and adds one invisible ramp along the middle of the
treads, so climbing is smooth rather than a run of autosteps. A prison cage collides as one
invisible box; its bars and roof are only drawn.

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
- A shape can be `slippery: true` (the orchard's canopies, the corn): whoever comes down on it, as a
  person or a prop, slides outwards and off at up to 4.5 m/s (`SLIDE` in
  `shared/src/constants/movement.ts`) and can't jump or come to rest there.
- The corn is made of `hip` shapes, invisible blocks with a hipped roof (a pyramid over a square, a ridge
  over a row), one for every largest rectangle of corn cells. They overlap into one roof that falls
  towards the nearest path everywhere, and the stalks are drawn as tall as it (`hipHeight()`).
- **The cellar is carved, not built.** The ground is a thick slab with the cellar rooms,
  corridors and stairwells cut out (`subtractRects`), so the cellar walls are the faces of the
  surrounding ground. Rooms get a thin ceiling slab whose top is the yard surface.
- The server builds its Rapier world from `FARM_MAP` at room creation. Every client does the same
  for prediction. Map data is a compiled module, so every client and the server always load the
  same map, whoever created the room.
- Out-of-world safety net: anyone below `killY` is put back at a free lobby spawn point by the server.

### Props: catalogue and instances

`shared/src/props/` separates prop **types** from prop **instances**.

- **Types** (`catalog.ts`, 44 of them; 15 added in Milestone 8, 7 in the prop-variety pass, 7 for the dairy barn): each `PropType` has an id, display name, geometry
  reference (a furniture kit from `shared/src/map/furniture.ts`, the same kits the static
  scenery uses), scale, material configuration (the map's flat-shaded vertex-colour Lambert
  material), size class, collision, movement tuning, rotation constraint (upright, yaw
  only) and transformation eligibility. Collision is *derived* from the geometry, so the visible
  object always fits inside it (`npm run test:map` checks this): an enclosing upright cylinder
  (`collision.radius`, `height`; spacing, placement, cameras and rays use it) and, unless the prop
  is round, a box (`collision.box`, half extents on the prop's own X and Z) that is what actually
  collides, turned with the prop's yaw. Round props (barrels, tyres, buckets...) collide as the
  cylinder. A copy's box turns with its heading; a turn that would push it into something is refused.
- **Instances** (`shared/src/map/farm/props.ts`, 198 of them): `{ id, type, pos, yaw }`. The id is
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
  trough. Their collision kits are built from the same furniture shapes as the others.
- **Dairy barn types:** milking stool (rocks while idle), milk crate (rattles when moved), coiled
  hose (rolls), wash basin, wooden pallet, big milk churn (the milk churn at 1.6×; wobbles for a
  long time when bumped, rolls) and a rubber boot. They are appended to the catalogue, because type
  indices are synced.

| Area | Props |
|---|---|
| Farmhouse | Wooden chair, wooden table, flower pot, table lamp, bucket (+ a wooden box in the attic) |
| Barn | Hay bale, wooden barrel, wooden crate, watering can, wooden stool (+ bucket, sack, wheelbarrow) |
| Outdoors | Tractor tyre, metal drum, wheelbarrow, sack, wooden box |
| Silo yard, cornfield, cellar | Drums, barrels, tyre, crate, sacks, boxes, a hay bale, a bucket |

| Size | Types | Speed | Collision radius |
|---|---|---|---|
| Small | flower pot, table lamp, bucket, watering can, stool, sack, wooden box | 4.5 m/s, quick turns | 0.18–0.40 m |
| Medium | chair, table, barrel, crate, drum | 3.8 m/s | 0.31–0.56 m |
| Large | hay bale, tyre, wheelbarrow | 3.1 m/s, sluggish | 0.59–0.78 m |

Survivors in human form walk at 4.5 m/s and sprint at 7.5; the hunter walks at 4.9 and sprints at
6.4. **Sprint stamina:** a survivor's sprint lasts 4 s on a full bar, which refills in 8 s while not
sprinting (also while disguised). Running it dry leaves them winded: no sprint until it is back to
30%. The hunter's sprint is unlimited, so long chases favour the hunter and short bursts the
survivor. The stamina is part of the shared movement step (predicted, no corrections) and shows as
a thin bar above the health bar while it isn't full (orange and pulsing when winded). Jump heights: human 1.06 m; since Milestone 8 props jump high enough to clear a 1.8 m
hunter's head (small 2.22 m, medium 2.11 m, large 1.99 m). **Double jump:** a disguised survivor can press Jump
again in the air, once, at 0.75 of the first jump's speed (`BALANCE.props.airJumpFactor`): 3.46 / 3.28 / 3.10 m in
all, also after walking off a ledge. Holding Jump doesn't trigger it (that re-jumps on landing), and only standing on something
again gives it back: not a wall, a slippery top, the bounce off the hunter's head, or a change of form. People, the hunter
and a prop that is lying or falling over have none (`MoveState.jumpHeld`, `airJumped`). Large props are too wide for the farmhouse's 1.2 m doors; small props fit
under the kitchen table, where a human can't go.

### Transformation lifecycle: copies

The farm's props are **originals that never move**. Transforming makes the player a **copy**:

```
 HUMAN ──click prop P (validated by server)──► COPY OF P ──R / click prop Q / leave──► HUMAN / COPY OF Q
```

- **Transform:** the server checks the request (below). The copy **appears beside P, with P's
  orientation**, so the player's body moves there and the camera glides after it. The player's
  collider becomes P's cylinder and their movement uses P's tuning. The original stays where it
  is, still solid and still visible, and it is as solid to its own copy as to everyone else.
  While someone is a copy of P, nobody else can copy P.
- **Where the copy appears** (`findCopySpot()` in `shared/src/props/physics.ts`, run only by the
  server; clients just receive the player's new position):
  - on a ring around P at 2·r (the two cylinders touching) + 10 cm, then +25 cm and +60 cm;
  - in 8 directions from P's own orientation: its left/right sides first, then the diagonals, then
    front/back, preferring within each tier the side facing the transforming player;
  - a spot counts only if it is inside the map bounds; has walkable ground (not another prop)
    under its centre and rim, within 15 cm of P's level, so it is never balanced on a post, wall
    top or ledge and a lamp's copy stays on the lamp's table; fits the full collider without
    touching walls, furniture, doors, decoys, P or other props; overlaps no other player (players
    are sensors, so they are checked separately); and is reachable from P in a straight line (never
    through a wall);
  - the copy rests exactly on that surface (no drop, no sinking);
  - **fallback:** if no spot beside P is valid, the copy appears where the player stands (if it
    fits and touches nobody); otherwise the transformation is refused with "no room".
  - Several transforms in one tick are handled one after another, so each later copy avoids the
    earlier ones. On the farm, a spot beside the original exists for about 96% of props across
    layouts; the rest (crowded shelves, stacked bales) use the fallback.
- **Rendering the copy:** one extra instance in the props batch, with the original's own geometry
  and material, so it looks exactly the same. The two never overlap, so there is no z-fighting;
  the browser tests check that the original's pixels are unchanged once its copy has walked
  away. The copy follows the player every frame, tipped by its pitch/roll, and is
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
  **amber ring**. If someone is already copying it, or the ray meets another player's copy (a cheap
  analytic test) → **slashed red ring**. Walls and other objects in front block it, which is the line-of-sight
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

### Landing topples and rolling (prop physics update)

- **More rotation in the air:** take-off tips harder (`takeoffScale` 0.2), the air spring is softer
  (`airStiffnessFactor` 0.12, `airDampingFactor` 0.5), steering in the air tips 6× more, and the
  air limit is separate from the ground one (`airMaxTiltDeg` 28° / 24° / 15°; ground stays 18° /
  13° / 8°). On the ground the limit is soft: the outward rate is removed, with no snap.
- **Topple on an angled landing:** on touch-down the lean is looked ahead by 0.15 s
  (`tilt + ω·0.15`, ω capped). If it reaches the prop's critical angle `atan(2r/h)` and the prop fell
  at ≥ 6 m/s, it falls over. A knockback hop never topples. Tall narrow things (drum, milk can, lamp)
  can topple; a tyre, keg or crate can't.
- **Poses** (`MoveState.pose`): upright → falling → lying → rising → upright. While falling or
  rising the tilt rate follows gravity about the base edge. While lying, the collider really is the
  prop on its side (a roller's cylinder, `Cylinder(h/2, r)`, or the box of one that doesn't roll,
  rotated onto the lean direction), so it rolls, collides and pushes like the real shape. While it
  falls or gets up the collider leans with it, tick by tick. Every pose change first checks the new
  shape fits (`intersectionsWithShape`); against a wall the foot slips away from it if there is room,
  otherwise the prop rocks back instead of clipping. One geometry (`shared/src/physics/pose.ts`)
  places the collider, the drawn prop, the body others bump into, the hunter's aim and the outlines.
- **Rolling** (rollable props only): no slip (spin += distance / r, stored in `heading`), slope
  gravity, rolling resistance 1.4 m/s², damping 0.15/s, sideways slide friction 9 m/s², steering
  1.6 rad/s, speed capped at min(1.1 × walk, 4.6 m/s, 13 rad/s × r). Non-rollable props that topple
  just lie there and get up on their own after 0.75 s still; rollable ones after 1.5 s still, or on
  Space.
- **Rendering:** remote clients see the copy lying and spinning through the usual tilt/heading
  fields; no new entity fields were added.

Because it runs in the shared step, tipping is deterministic, predicted and reconciled exactly
like position, and synchronised through four float fields of `PlayerState`. With 100 ms simulated
latency the client's tilt matches the server's to the bit. Wobbling on its base is visual only: the
collider stays upright until the prop actually falls over, so it never changes movement or collision.

### Prop variety and interactive physics

Seven new types (scarecrow, small cupboard, rocking horse, wooden ladder, grandfather clock,
birdhouse, round bale) and new behaviour for existing ones. Their shapes are the furniture kits in
`shared/src/map/furniture.ts`; they are drawn with models of the same size in the map's single
vertex-coloured material ([ASSET_PIPELINE](docs/ASSET_PIPELINE.md)). A type can now have **animated parts**
(`PropType.parts`: separate shapes turning about a pivot) and a **behaviour**
(`PropType.behaviour`: material, idle rocking, movement / ambient sound, water, birds, doors,
seat). Collision stays the type's upright box or cylinder (that shape on its side when it has fallen over),
which encloses the parts at rest.

| Prop | Behaviour |
|---|---|
| Wheelbarrow | Large but on a wheel: slow to push (3.5 m/s, slow turns) and rolls on when let go; the wheel part turns with the distance moved; a squeak every ~1 m |
| Oil drum (was "metal drum") | Rollable, low rolling resistance and damping: keeps its momentum and slows gradually; bowled over by a hit; metallic clang |
| Rocking chair, rocking horse | Rock gently while idle (same time-and-phase motion for originals and copies); a soft tip spring makes them rock after moving, jumping or landing, then settle; creaks |
| Scarecrow | Upright, cloth; arms sway in the wind. Placed in the cornfields and fields; the cornfield's decor scarecrows use the same model |
| Tractor tyre | Rollable with genuine angular momentum; steering fades with speed (`turnLoss` 0.75): hard to control fast; rubber thump |
| Hay bale, round bale | Hay; bowled over by a hit; the round bale is rollable (high resistance); straw puff on impacts |
| Watering can | Leaves a short-lived wet trail while it moves (pooled decals, fade in 6 s) and spills when it tips over |
| Small cupboard | Two doors that anyone opens / closes with E, on originals and copies alike; the door state is synced (`flags`) and every client animates the swing; creak event for everyone |
| Wooden ladder | Topples when struck or when it bumps into a wall at speed (`bumpTopple`); lies across the floor until it gets up; wooden clatter |
| Grandfather clock | Swinging pendulum; ticks with each swing (nearest two clocks within 10 m) |
| Milk can | Hollow metallic bonk |
| Wooden barrel | Rollable, bowled over by a hit |
| Farm bench | A character standing still on its seat sits down (client-side pose) |
| Toolbox | Lid rattles when it is moved, lands or is struck |
| Birdhouse | Birds burst out when it is disturbed (E, a strike, or a copy knocked over): a visual flutter and chirps for everyone, a 60 s cooldown |

- **Hits:** `TipProfile.hitTopple` props (barrel, drum, bales, ladder, birdhouse, keg) are knocked
  over by a swing or the slam instead of rocking; most of the push goes into the fall (40% of the
  horizontal knockback), so a struck drum ends up a couple of metres away rather than rolling off.
  Capture reach is pose-aware, like the swing, so a downed prop lying on its side can be captured.
- **Rolling tuning per type:** `PoseProfile.rollResistance`, `rollDamping`, `rollTurnRate`,
  `turnLoss` (defaults are the earlier shared values). All in the shared deterministic step, so
  predicted and reconciled exactly like before.
- **Server:** `server/src/systems/PropActions.ts` judges E presses on cupboards and birdhouses
  (nearest within 1.3 m of the cylinder, same floor, line of sight), keeps door flags for originals
  (`PropState.flags`) and for copies (`BodyState.flags` / the anonymous `EntityState.flags`, reset
  when the form changes), and emits `birds` / `cupboard` round events.
- **Client:** `client/src/world/PropView.ts` draws parts as extra instances in the same
  BatchedMesh (still one draw call), animates only visible props within 35 m and only rewrites
  matrices that changed. `client/src/world/PropFx.ts` derives sounds and effects from what is
  drawn: material impacts on landings, topples and hunter hits, rolling rumble, squeak, rattle,
  creak, clock ticks, water trail and spill. None of it uses the network.
- **Placement:** 26 new slots in context: clocks, cupboards and the rocking horse in the farmhouse
  and attic; ladders by the barn, stable, machine shed and silo lean-to; a bench in the barn;
  watering cans by the barn and stable; scarecrows, round bales and a tyre in the fields; birdhouses
  in the garden, orchard and pasture. All go through the same seeded placement (no overlaps, clear of
  routes and doorways, on a floor).

### Rounds and roles

- **Lobby, stage 1: the character lineup.** Joining a room puts you in the lineup, a separate
  night scene (its own small Three.js scene, `client/src/ui/LineupView.ts`, drawn instead of the
  farm) where everyone in the room stands side by side as their character: survivors in their
  colour, the Hunter pick in the hunter's coat. Name tags show the name, a connection dot (amber
  and blinking while reconnecting), the role pick and where they are (still in the lineup, on the
  farm, ready). The cursor is free here. Pick **Survivor** or **Hunter** on the two cards (or
  **1** / **2**); there is no default. Then **Enter the farm** (or **Enter**) fades to stage 2.
  Your name, under the room code, can be changed here (click it, or **Y** on a controller): everyone sees
  the new one, and it is remembered. Esc opens the menu (settings, room, leave).
- **Lobby, stage 2: the farm warm-up.** Everyone is a warm-up human (explore, practise
  transforming). The mouse works as in a match: captured, and Esc frees it and opens the menu.
  **Enter** (or the Ready button) toggles ready. The menu's **Room → Change role** returns you to the
  lineup to change role (it clears your ready). With at least 2 players, everyone picked and
  ready, and exactly one Hunter, a 3 s countdown starts; anyone un-readying, going back to the
  lineup, switching role or leaving cancels it.
- **Lineup flag (server):** `PlayerState.lineup` (public). Newcomers to the lobby start with it
  on (mid-match joiners spectate). `ClientMessage.Lineup` `true` goes back (clears ready), `false`
  enters the farm and needs a role pick; getting ready also clears it. After a match everyone
  stays on the farm; someone back in the lobby without a pick (a mid-match joiner) is sent to the
  lineup by their client.
- **Role selection (server-authoritative):** `MatchSystem.pickRole` decides every request.
  - There is one Hunter slot. Asking for it while someone else holds it is refused with a
    *"Someone else is already the Hunter"* notice; the Hunter card shows *Taken by <name>*.
  - Messages are handled one at a time on the server, so when several players ask at the same
    moment the first request wins and the others are told it's taken.
  - Switching to Survivor or leaving the room frees the slot at once. Unknown roles are ignored;
    during a match picks are locked (*role_locked*).
  - Every pick is part of the synchronised player state, so all clients show the same roster
    (each player's role tag, ready tick and mic state) and the same status line ("Waiting for Bob
    to pick a role", "Someone has to pick Hunter", "Roles set · 3/4 ready", …).
  - Picks stay between matches: after the results everyone keeps their role and just readies
    again.
- **Start (server):** the player who picked Hunter is the hunter; everyone else is a survivor.
  - Every transformation ends, health and round state are reset, and players are teleported
    to random spawns (`SpawnSystem`): the hunter to one of 5 points, each survivor to a different
    one of 11 spread over the farm, at least 25 m from the hunter (`BALANCE.spawn`). All spawns
    are validated clear of walls, props and each other.
  - Lobby spawns are random too: joining, and coming back after a round, puts everyone on a free
    point of the ring in the yard, or on the nearest free ground if all are taken.
  - Roles are fixed until the round ends. Someone joining mid-round spectates until the next one.
- **Phases** (server-owned; every client shows the same `phaseEndsTick`):

  | Phase | Length | What happens |
  |---|---|---|
  | `lobby` | until all ready | warm-up |
  | `countdown` | 3 s | cancelled by anyone un-readying or leaving |
  | `preparation` | 20 s | survivors hide and disguise; the hunter is held in place and blindfolded |
  | `active` | 9 min | objectives, combat, capture, rescue, escape |
  | `ended` | 10 s | results screen, then everyone back to the lobby (role picks kept, ready cleared) |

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
- **Hold E** at a machine for 90 s of work in total (alone; up to 4 survivors can work one machine, each at 80% speed: 56 s with two, 37.5 s with three, 28 s with four). The server checks every tick that the player
  is an active survivor within 1.7 m of the station's standing spot, on the same floor, with line
  of sight from the eye to the panel. It works the same in human form and disguised.
- **Interruptions:** moving more than 0.35 m, taking damage, being downed, leaving range or
  releasing E stops the work. After an interruption E must be released and pressed again.
  Progress is kept; work resumes where it stopped.
- **Teamwork:** up to four survivors can work one machine; with two or more each adds 0.8× (1.6×,
  2.4×, 3.2× in total). A fifth gets nothing.
- **Skill checks (Milestone 8):** every 4 s of work (±1 s), a check appears: a needle sweeps an
  arc in 1.1 s and the survivor presses **E** while it is inside the marked window. The needle's
  position is defined on the input-frame timeline, and the server judges the frame that carries
  the first fresh press of E, so latency doesn't change the outcome. A hit adds 4% of the
  machine; a miss (wrong moment, or no press) costs 10%, makes the machine **bang** (heard by
  everyone, at the machine, never naming who) and marks it on the hunter's HUD for 6 s. Each
  machine already repaired shrinks the window by 6% and speeds the needle by 5%. Releasing E or
  moving mid-check cancels the check without penalty. The check is sent only to its survivor.
- **Risk:** a station being worked flashes its lamp amber and throws sparks with a quiet rattle,
  for everyone, the hunter included. Done stations turn green (amber on the minimap).
- When the fifth is done, **the escape gates get power** (their lamps turn steady amber) and
  everyone is told. The gates stay shut until a survivor opens one (see Escape).

### Downed, capture and rescue

- **Downed:** the blow that takes a survivor to 0 health downs them instead of knocking them back.
  A disguise breaks before that, so they go down in human form. The
  character collapses (knees, then face down; it gets back up when they recover or are freed)
  and can't be hit again. A downed survivor can only **crawl**: the movement keys at 0.9 m/s
  (`BALANCE.downed.crawlSpeed`, shared `CRAWL_MOVE`), no sprint, jump, roll, interact, abilities
  or disguise; crawling makes no footsteps. Everyone else sees the body crawl (arms reaching in
  turn, legs pushing). The downed player's own view sinks to just above the ground, their
  hands crawl at the sides of the screen (`CrawlHands`), and the health bar fills with
  translucent red as the time to get back up runs out ("Down · up in N s"; the start and end
  ticks go to them and their team only, never the hunter). Crawling keeps them out of the
  hunter's reach. The downed player's screen closes in with a
  pulsing red vignette under a racing heartbeat and a dissonant drone until they're up, caged or
  out. Teammates get a "X is down!" feed message; the hunter gets nothing extra. A downed survivor nobody
  captures gets up after 30 s with 25 health.
- **Pick-up:** the hunter presses E within 2.2 m of a downed survivor (line of sight required):
  one press picks them up at once (`BALANCE.capture.channelTicks` is a one-tick channel), and that
  press does nothing else (no door or switch). The survivor (still in their prop form) now
  rides on the hunter's shoulder (status `carried`): no input, no prediction, held every tick at
  `carryPose()` (shared `rules.ts`). The hunter moves at 0.8 of their speed (`BALANCE.carry.speedFactor`:
  3.92 m/s), can't sprint or jump, and can still swing and use abilities. `moveParams()` picks this movement
  for each step from who is carried right now, so full speed and the jump are back the moment they let go. A hunter carries one survivor at a time.
- **Putting down:** carrying, the hunter presses E away from every prison lock (near one, E locks
  them up instead). The survivor lands about 1 m behind the hunter in human form, **still downed**,
  and their 30 s to get up starts again from zero (event `put_down`). That press does nothing else,
  and the next press picks them up again.
- **Lock-up:** the carrying hunter holds E for 1 s within 2.4 m of the lock of **any of the four
  prisons** (barn cage, west pen, orchard pen, pasture pen) that has a free slot. The survivor is
  placed in it in human form and their copy is removed. The hunter's HUD guides to the nearest
  prison with room.
- **Breaking free:** a survivor carried for 25 s struggles free (`BALANCE.carry.maxTicks`). They,
  like a survivor dropped by a head-jump, land about 1 m behind the hunter in human form with
  50 health and 4 s of protection.
- A survivor captured for the **second** time is out for the round
  (`BALANCE.capture.maxCaptures`), applied at lock-up. Someone left caged for 90 s is also out.
- **Rescue:** a survivor holds E at a prison's lock (outside it) for 5 s. Interrupted by
  movement, damage or leaving. The longest-held survivor in that prison is released just outside
  it with 50 health and 4 s of protection from hits.
- A prison's lamp flashes red while anyone is held there, and survivors' guidance points to it.

### Head-jump

- A **disguised survivor landing on the hunter's head** (the prop's base passing down through the
  top 30 cm of the hunter, head and shoulders, at ≥ 0.5 m/s, within the hunter's radius plus
  1.2× the prop's radius horizontally) **stuns the hunter for exactly 3 s** (180 ticks): no moving, jumping, sprinting, swinging, abilities or interacting, and any channel
  in progress is cancelled. If the hunter is **carrying** a survivor, they are dropped and freed
  (see Breaking free). It **never frees anyone from a prison**; only a rescue at the lock does.
  The jumper bounces off.
- **Judged by what the jumper saw** (`HeadJumpSystem`, geometry in `shared/src/headJump.ts`): a landing
  counts on the hunter where they are now, or where the jumper saw them. Others are drawn 100 ms late and
  an input takes about 2 ticks more to be played (`HEAD_JUMP_DRAW_TICKS`, 8 ticks), plus the jumper's ping as the
  server measures it, up to 150 ms (`BALANCE.headJump.maxPingTicks`). The rewound position is one the
  server simulated itself (`MotionHistory`, shared with swings), never from across a teleport, and the
  jumper must be no further from the hunter's present position than a sprint over that time explains.
  The prop has to come down through the crown between two ticks, each measured against the crown of its
  own tick, so a hunter who is jumping can be landed on too. The landing cue follows the same rule.
- **Limits:** one trigger per landing; the hunter has a 3 s grace after a stun ends (no
  instant re-stun: at most one stun per 9 s); each survivor can do it once every 30 s. With the hunter in the grace or already
  stunned, it's only a **bonk** (a sound, nothing else).
- **Feedback:** everyone hears the impact at the hunter's head and sees stars; the hunter gets a
  "Stunned" HUD with a countdown; a dropped survivor is announced in the feed.
- Movement masking lives in the shared `stepMovement` (`MoveState.stun`), so the hunter's own
  prediction freezes with the server and shows no corrections.

### Tractor

- The **barn tractor is drivable**. A survivor in normal form presses **E** next to it to get on;
  **each survivor gets one ride per round**. Getting off (E again), running out of **fuel (20 s)**
  or being hit ends the ride for good. The tractor stays wherever it was left, so a teammate who
  hasn't had their ride can take it from there. Every round it starts back in the barn.
- **Warm-up:** in the lobby (on the farm, before a match) anyone can drive it, as often as they
  like (same 20 s of fuel per ride). Warm-up rides don't count toward the round's one ride, and
  the match start puts it back in the barn.
- **Driving:** car controls, independent of the camera: **W** throttle, **S** brakes and then
  reverses (up to 4.5 m/s), **A/D** steer the front wheels. On a controller: **RT** drive, **LT**
  brake / reverse, left stick steer, all analog (half a trigger is half the speed). Top speed
  is **11.5 m/s**, far above the hunter's sprint (6.4 m/s); about 1 s gets it to ~5 m/s. Steering
  is a bicycle model (turn radius = 2.4 m wheelbase / tan(steer)): it turns only while rolling,
  along smooth arcs, with less steering lock at speed; the wheels turn in and straighten at a
  limited rate, and reversing swings the nose the other way. Let go and it coasts to a stop.
  The third-person camera swings back behind the tractor whenever you stop turning the view.
- **Walls and clutter:** it rolls over things up to 0.45 m high. Meeting a wall at an angle, the
  nose swings along it and it keeps its speed along the wall; met square, it stops until you
  reverse or steer away. It is a box, so its corners count: in a tight spot it shifts sideways a
  little to make room for a turn, and otherwise doesn't turn. A hard knock vibrates the controller.
- **One hunter hit knocks the driver off** for **45 damage**, thrown clear. A hit that takes them
  to zero downs them as usual. The engine is loud, heard across much of the farm.
- While driving: no disguising, no abilities, no channels (repairs, gates, rescues). The driver
  counts as a human survivor, so the hunter sees them, can hit them, and they can't head-jump.
- **How it works:** the driver's body *becomes* the tractor (`TRACTOR_FORM`: the same
  box it is parked as, turned with its heading, and `TRACTOR_MOVE` with car steering in the shared `stepMovement`; the steering angle is `MoveState.steer`), so the driver's
  own prediction matches the server exactly. Parked, it is a solid box (`TractorCollider`) in the
  server's and every client's physics world. The pose and driver are in the room state
  (`tractorX/Y/Z/Heading`, updated only while it is parked, and `tractorDriver`; a driven tractor
  is drawn from the driver's body, so clients that aren't sent the body don't learn where it is); `driving` is a body flag; `tractorUsed` and
  `tractorFuel` are team fields. Rules: `server/src/systems/TractorSystem.ts`; view:
  `client/src/world/TractorView.ts` (mesh plus the driver seated at the wheel).

### The broken pickup

- The **old pickup by the backyard** still goes, once. A survivor in normal form presses **E** next
  to it and drives it like the tractor (same controls, on a controller too). It has **one ride in it
  per round, for the whole team**: after **30 s** the engine dies with bangs, steam and black smoke,
  and the wreck stays where it stopped. Getting off or being knocked off (45 damage, as on the
  tractor) kills the engine early. It doesn't use up anyone's tractor ride. Every round it is back
  by the backyard, running.
- **Warm-up:** in the lobby (on the farm) anyone can drive it; the engine dies after the same 30 s
  and can be cranked again 10 s later.
- Top speed **8.5 m/s**: quicker than the hunter's sprint, slower and lazier than the tractor. It is
  **very loud**: the rattle, the backfires, the start and the death carry about 120 m, most of the farm.
- **How it works:** `TruckSystem` extends `TractorSystem` with the once-only rule; the driver's body
  becomes `TRUCK_FORM`, a box the size of its body (body flags `driving` and `truck`; `tractorFuel` counts the engine's life).
  Parked, it collides with two boxes, body and cab (`TRUCK.boxes`), so its bed can be stood on. Room
  state: `truckX/Y/Z/Heading` (only while parked), `truckDriver`, `truckDead`. Balance:
  `BALANCE.truck`. Model: `shared/src/map/truck.ts`; view and smoke: `client/src/world/TruckView.ts`.
- Anyone standing where the tractor or the pickup parks is moved out beside it.

### The farm dog

- A black and white **husky** lives in the kennel in the main yard. It wanders the yard, sniffs, pees
  against walls and posts, sits, lies down, stretches and scratches, in the lobby too.
- **In a round it goes for survivors, never the hunter.** One who comes within **8 m** with nothing
  solid between is growled at for 0.6 s, then chased. It sticks to that one survivor until it gives up.
  Everyone else can walk past.
- **It is solid**, to people, moving props and the tractor and pickup alike: go round it. It doesn't
  walk into anyone, and never moves a disguised player who is holding still.
- **Disguised and still is safe.** A prop that moves near it is noticed, and holding still as a prop
  for 1.5 s ends a chase (but the hunter can see where the dog stopped).
- **Getting away:** it runs at 5.6 m/s, quicker than a walk (4.5) and slower than a sprint (7.5). It
  gives up 14 m behind, 26 m from the middle of the yard, after 4 s at someone it can't reach (on top
  of something, in the farmhouse), or after 25 s. Then it trots back to its kennel and ignores everyone for 6 s.
- **Bites** cost **5 health**, at most one every 1.5 s, and never take anyone below 10: the dog can't
  down you. On a disguise they wear only its own health down, don't interrupt a repair, and show as a red edge
  and tooth marks on the side the dog is on.
- **Noise:** its barking carries about **40 m**, to the hunter too.
- **How it works:** `DogSystem` (server) moves it over a 0.5 m grid of the yard's ground, so raised
  floors are out of its reach; originals, copies and decoys are the same obstacle to it. Room state:
  `dogs` (one entry, sent to the hunter only within earshot or in plain sight). Balance: `BALANCE.dog`;
  kennel: `shared/src/map/farm/yard.ts`; view: `client/src/world/DogView.ts`.

### The horses

- Two horses, **one brown, one white**, live in the open field between the cornfield and the two silos.
  They graze, stand, walk and jog about, swish their tails and toss their heads, in the lobby too.
  Every 1 to 2 minutes one leaves **droppings**, which shrink away after a minute.
- **E next to one** and you climb on. It neighs, **bucks and spins for about 2.5 s** while you cling to its
  mane, then **rears up and throws you off** over its tail and bolts up to 14 m. Nothing you press helps.
  You land 3 to 4 m away and can move again 0.8 s after being thrown. In a round the fall costs a survivor
  **20 health** (milk first), but never takes them below 1; the hunter loses none. Survivors and the hunter
  can both get on; not as a prop, and not while the hunter carries someone.
- In first person you see your own arms and legs from climbing on until you are back on your feet. With
  **Reduce motion** the view turns with the horse but doesn't tip, the bucking is gentler and the fall is
  a plain drop, without your body.
- **Noise:** the neigh carries about **40 m**, to the hunter too.
- They look up at people within 6 m and trot off from anyone **sprinting** within 5 m. They never react
  to a disguised player, so they don't give one away. They are solid, to walkers, moving props and vehicles.
- **How it works:** `HorseSystem` (server), one per horse, on the same ground grid as the dog
  (`GroundAnimal`). Room state: `horses` (two entries, sent to the hunter only within earshot or in plain
  sight); event `horse_threw`. Balance: `BALANCE.horse`; field and homes: `shared/src/horses.ts`; view and
  droppings (drawn by each client, not synced): `client/src/world/HorseView.ts`.

### The cows

- Five cows in the dairy barn: **black and white, brown, black, cream, and brown and white**. They never
  leave their stalls: they stand, chew, eat, lie down, swish their tails and moo now and then. They are solid.
- **Milking (survivors, once per round each):** E beside a cow's udder, in normal form. You sit down on a
  stool, milk into a bucket for **8 s**, lift it and drink (2 s more). In first person you see your arms,
  hands and knees, the udder and the bucket filling.
  - It gives **20 extra health** on top of your own, in a bar of its own above the health bar. Hits take it
    first, it **never regenerates**, and it is gone if you go down. At full health the hunter needs
    four hits instead of three. The bar the hunter sees over someone in human form leaves the
    milk out. A disguise's own health goes before either; the price of its break takes milk first.
  - Getting up early (E, jump or a movement key) or being hit by the hunter loses the milk, but not the
    chance: start again. One milker per cow. In the warm-up it is practice, as often as you like.
  - The squirts are heard within about **15 m**, by the hunter too.
- **They warn of the hunter:** with the hunter within 9 m a cow gets restless and moos, at once and every few
  seconds, heard within about 30 m. They never react to a survivor or to a disguised player, so they don't
  give one away.
- **Hay (survivors):** E at a cow's trough. It eats for 40 s and stays quiet, with the hunter beside it too.
- **The wash station's tap** is a distraction that starts at once (see Environment).
- **How it works:** `CowSystem` (server), one per cow; `NiddyRoom.tryCow` / `holdMilker`. Every source of
  damage goes through `takeDamage` (`HealthSystem.ts`), milk first. Room state: `cows` (mode and moo
  counter, sent only to players within earshot); `milking` / `drinking` on the body; `milkHealth`, `milked`
  and `milkProgress` in the team details. Balance: `BALANCE.cow`, `BALANCE.milk`; stalls and
  measures: `shared/src/cows.ts`; views: `client/src/world/CowView.ts`, `MilkingSet.ts` (stool, bucket and
  milk, which exist only during the milking) and `client/src/player/milking.ts` (first person).

### Escape

- Two escape gates, the **north gate** (north fence, end of the orchard lane) and the **east
  gate** (east fence of the pasture). After 5 machines they are **powered** but stay shut.
- **Opening a gate:** a survivor holds E at the gate's switch (a panel with a red handle on the
  inner face of one gate post, 1.7 m reach, line of sight) for **30 s** of total work
  (`BALANCE.gate.workTicks`). Letting go, moving or taking damage stops the work but **keeps the
  progress**, per gate, so anyone can carry on later. Two survivors can work one switch (0.8 each
  per tick). No skill checks; the hunter can't use the switches. The gate's lamp flashes amber
  while worked and turns green when open; only that gate opens.
- Standing in an **open** gate's escape zone for 3 s escapes; leaving the zone restarts that
  timer. Standing at a shut gate does nothing. An escape plays a whoosh at that gate.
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
  between a walking and a sprinting survivor (whose sprint runs out after 4 s), and faster than every prop (4.5 / 3.8 / 3.1). Others
  see a darker, broader figure with glowing eyes and a club. The hunter sees the club in first
  person.
- **Attack input:** left click sets an `Attack` button bit on that tick's input frame, so the
  server judges the swing at exactly that tick, from the hunter's authoritative position and that
  frame's view direction. Client-reported hits or damage don't exist.
- **Server validation** (`server/src/systems/CombatSystem.ts`):
  - the attacker is the hunter, the match is active, the hunter is alive, and the 0.75 s cooldown
    has passed (clicks are also rate-limited locally, but the server is the authority);
  - a target must be a living, active survivor, with some point of their body within 2.4 m of
    the hunter's eye, inside a 32° cone around the view, and visible from the eye (no wall,
    furniture, door or ordinary prop in between);
  - **forgiveness** (`BALANCE.melee`): the body counts as 12 cm wider (`reachPadding`) and 15 cm
    taller at both ends (`verticalTolerance`) for reach and angle, but line of sight is tested to
    the real body, so the padding never reaches through a wall or a door;
  - **aim assist:** within 1.8 m of the body (`assistRange`) the cone widens to 42°
    (`assistConeHalfAngleDeg`). Nothing moves the camera, and no one further away is picked;
  - **swept:** the body is tested where it is now and where it was over the last 6 server ticks
    (`sweepTicks`, 100 ms), including halfway between ticks. So a fast mover (a rolling tyre) can't
    slip through between ticks, and what the hunter saw (others are drawn about 100 ms late)
    counts. The window is fixed by the server and never claimed by the client;
  - **ping:** that window is moved back by the hunter's round trip, up to 150 ms (`maxPingTicks`),
    so a swing is judged by where the hunter saw the survivor. It stays 100 ms long, so a slow connection
    gives no wider swing. The server measures everyone's ping itself (`PingMeter`: a numbered probe every
    0.5 s during a round, the best of the last six answers);
  - a hit from an
    earlier position also needs the survivor to be in sight now (ducking behind cover saves them),
    and a teleport or a change of form is never swept across;
  - one victim per swing: the survivor closest to the aim (then the nearest).
- **On a hit:**
  - 34 damage: off the disguise's own health if they wear one (below), else three hits down a survivor;
  - knockback of 4.5 m/s away from the hunter plus a small hop;
  - a tip impulse, so the copy visibly rocks.
- **What everyone sees:** a swing broadcasts only `{ by, impact }`, identical in shape whether it
  hit a wall, an ordinary prop or a disguised player. Every client plays the hunter's swing and the
  same dust puff and thump at the impact point. Only the struck survivor receives a `hurt` message
  (red screen edge, health and disguise bars).
  - When the hunter's swing or slam hits a survivor, only the hunter gets a `hit` message: what the
    target has left (a copy or decoy: the disguise's health; human form: theirs) floats over it as a bar with the damage, for 3 s after the last hit, and a marker
    flashes on the crosshair. A disguised survivor and a decoy get exactly the same bar; a wall or an
    ordinary prop gets none. The bar hides behind walls and goes when the server stops sending the target.
    When their own swing lands on anything (wall, prop or player alike),
    the view gives a short kick and a controller rumbles. The struck survivor's view jolts as the
    red edge flashes. Both kicks are skipped with "Reduce motion".
  - What gives a disguise away is the copy being knocked back, as it would in reality, and the
    health bar that comes with it.
- **Disguise health:** a disguise has its own pool by size (`BALANCE.propHealth`): small 30, medium
  60, large 90, so 1 / 2 / 3 swings. While it lasts it takes **all** damage (swing, slam, dog bite);
  human health and milk aren't touched. At 0 it breaks: the server puts the survivor back in human
  form, damage left over is lost, they can't disguise again for 5 s (`disguise_broken`), and it costs a
  fixed **20 human health** (`breakPenalty`, milk first, never below 1), so 80 are left from full health.
  Transforming or reverting never changes human health and is no repair: the next disguise starts as
  worn as the last (same fraction of its size's pool) until 10 s without damage (`mendTicks`) or a break.
  With no room to stand up, a broken disguise stays on and further hits reach the human.
  The struck survivor's HUD shows it as a thin bar; their team is sent it, the hunter only what they hit.
- **Regeneration:** human health regains 1 hp/s after 10 s without damage, only while the match is
  active and the survivor is active (not downed, captured or escaped). Any hit restarts the wait.
  Sprinting pauses it: no health comes back while sprinting, but the 10 s wait keeps counting.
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
| **Ground Slam** | hunter, F | An instant shockwave: everyone within 7 m is hit the moment F is pressed, with no wind-up or warning, so it can't be outrun; a bright sphere and ground ring of the real radius race outward. Then a 0.4 s recovery (held in place, no swinging). Survivors (disguised or in human form) and decoys inside the sphere (3D distance from the hunter's body centre, so jumping or standing on something is no escape) that the hunter's body centre can see (walls, floors and closed doors shield) are knocked back 6.5 m/s with a hop and a strong tip, and take 10 damage: off the disguise (which it can break) or human health, never below 1 (a slam never downs a survivor). | 18 s cooldown; on the ground; active round only |
| **Decoy** | disguised survivor, Q | A stationary copy of your current prop placed 1.3–2.4 m beside you on solid ground, where it fits (never at objectives, the cage lock, the cage, the escape zone, door swings, switches or devices). Hits and slams push and tip it exactly like a player and wear the same pool as the disguise it copies (starting as worn as that); the hit that empties it, where a survivor would turn back into a human, destroys it: it crumbles and is gone at once, and the hunter reads "It was a decoy". | 45 s lifetime, 20 s cooldown, 1 out at a time, 2 per round, 6 in the room |
| **Burst** | disguised survivor, F | 0.3 s at 2× the prop's walk speed (9.0 / 7.6 / 6.2 m/s for small / medium / large) in the input direction, or facing. | 6 s cooldown; on the ground; walls still stop it |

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

- **Doors:** farmhouse front, farmhouse west, bedroom 1, barn side (east), barn back (north),
  stable side door, and the dairy barn's back door, milking room door and feed room door.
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
  yard (switch on the floodlight pole), pasture (inside the stable's west doors), orchard (on a
  press-shed post), dairy barn (inside its big doorway).
  - The dairy barn's group is listed in `Interactives.flickery`: a faulty fitting that stutters
    every few seconds instead of now and then (client-side, deterministic from the server tick).
  - Press E to toggle. A group switched off comes back on by itself after 40 s with a 2 s flicker.
    There is no cooldown. A switch clicks one way going off and another coming on, heard from where it is. Moonlight and ambient light are never touched, so it gets darker, never
    pitch black.
  - The group's point lights change intensity (none are ever added or removed, so no shader
    recompiles). Its lamps and lit windows are one mesh that dims with it.
  - Lights also flicker briefly on events: an objective done (nearby group), the gate opening
    (all), a capture (barn), a slam (within 12 m). Flicker is a deterministic function of the
    server tick, so everyone sees the same flicker.
- **Distractions (survivors only):** the farm bell in the yard and the dairy barn's rusty bell
  (heard everywhere), and crate stacks in the silo yard and the dairy yard (topple with a crash,
  reset after 30 s; heard within 28 m), and the dairy barn's wash station tap (runs for 8 s; heard within
  18 m). `DeviceView` draws any number of bells and crate stacks. (The barn
  tractor used to be one; it is now drivable, see Tractor.)
  - Press E to rig it; it goes off **3 s later**, so the survivor is gone by then, and nothing
    says who rigged it. The tap runs at once.
  - Limits: 45 s per device, 20 s per survivor, 4 uses per device per round.

### No anti-camping (removed in Milestone 8)

Milestone 6's `CampingSystem` (watch meters at the cage and the gate, faster rescue and escape
when "guarded") is gone. Survivors answer a camping hunter differently now:

- **Four prisons** spread over the map, so one hunter can't watch every captive.
- **The head-jump:** a survivor can stun the hunter and free the survivor being carried before
  they reach a prison.
- **Two escape doors** about 90 m apart.
- A hunter standing at a prison gets no meter, no warning and no penalty; the chaos suite and
  the browser suite check that nothing triggers.

### Atmosphere and audio

- **Recorded sound:** every sound is a real recording (MP3, about 4 MB in all, in
  `client/public/assets/audio/`, credits in `CREDITS.txt` there), loaded by
  `client/src/fx/SoundBank.ts` on the first click and played through WebAudio. It goes
  through a master bus with separate **ambience** and **effects** buses, so Settings → Audio has
  master / ambience / effects sliders. They and **N** (mute) are remembered per browser
  (`localStorage` key `niddynight.audio`; the old single volume is migrated).
- **Mix:** `client/src/fx/mix.ts` lists how loud every sound is at its source, in LUFS. Recordings at the
  same peak differ by 20 dB in loudness, so each file is brought to that level from its measured loudness
  (`client/src/fx/loudness.ts`, written by `npm run audio:levels`; `-- --check` verifies it).
- **Spatial:** positional sounds are attenuated with distance and **panned left/right** relative
  to the listener's view. At most 24 voices play at once, through a limiter; past that, a new sound is
  dropped.
- **Ambience:** a wind bed with gusts, crickets, distant animals and timber creaks; muffled when
  you're indoors. **Footsteps** for every visible player (five recorded steps each for grass, wood and stone, varied per step), a
  pop when someone transforms, a metal clank on capture and an unlock on rescue, the gate's
  creak.
- **Thunder:** distant thunder at random 45–100 s intervals. The server times it, so everyone
  hears it together; each roll comes with a brief lightning flash (sky light boost).
- **Machinery:** a low hum near the finished generator and auger (distance-attenuated, two sources
  at most).
- **Ability and environment sounds:** sonar ping (scan), a thump plus a dust ring,
  shockwave sphere and ring, and camera shake within 10 m (slam), puff and whoosh (burst), a soft thunk heard
  only by the owner (decoy), creak and thud (doors), click (switches), the bell's strikes, the
  crates' crash, the driven tractor's diesel chug, the broken pickup's rattle, backfires and death,
  the farm dog's barks, growls, bites, sniffs, panting and whines, the horses' neighs, snorts, hooves
  and grazing, the cows' moos, milk squirting into the bucket, gulps, hay and the running tap.
- **Pooling:** particles are pooled (10 bursts); the scan sphere and shockwave are
  one reusable mesh each; nothing is allocated per frame.
- **Weather:** showers that come and go. Everything is derived from the server tick (`render/weather.ts`), so
  every player has the same night on every setting: cloud closes over the stars and the moon before the rain, each drop
  stops at the roof above it, and the ground stays wet for about two minutes afterwards (High).

### Voice chat

- **WebRTC, peer to peer.** Audio goes directly between browsers in a full mesh (at most 5
  connections each with 6 players). The Colyseus room only relays the signalling: offers,
  answers, batched ICE candidates and hang-ups. No audio ever passes through the server.
- **Who hears whom is decided by the server** (`server/src/systems/VoiceSystem.ts`, rules in
  `shared/src/social.ts`):

  | Phase | Default | Global Voice on |
  |---|---|---|
  | lobby, countdown, results | everyone hears everyone | — |
  | head start and live round | survivors hear survivors; the hunter hears nobody, nobody hears the hunter | everyone hears everyone |

  Each client is sent its list of allowed peers whenever it changes, and the server relays a
  signal only between an allowed pair (a hang-up always goes through), with the sender filled in by
  the server. When a pair loses permission both ends close the connection, and a new one can't be
  negotiated. Survivor calls already running are never touched by a mode switch.
- **Global Voice:** any player presses **V** during a match. The
  mode is part of the room state, so everyone's microphone icon turns amber while it is global, and
  the switch is announced in the feed. One toggle per player per second; it resets to off when
  the room returns to the lobby.
- **Microphone:** asked for once when you enter a room (echo cancellation, noise suppression and
  auto gain on; mono). Refusing it, or having no device, leaves you able to **listen**; your
  microphone icon stays crossed out. **T** mutes and unmutes without renegotiating (the outgoing track is swapped
  out). The menu's player list shows each player's microphone and who is speaking, and mutes
  a player for yourself; Settings → Audio has a **Voice** volume slider.
- **Bandwidth and resilience:** one Opus stream per peer, capped at 32 kbit/s. Candidates go out
  in batches every 120 ms (the server's message-rate limit is never approached). A connection
  that fails or stays disconnected for 4 s is rebuilt with back-off (1–8 s); one that isn't up
  within 12 s is retried. After a network drop, the game reconnects and voice rebuilds from the
  server's fresh peer list. Late joiners connect to everyone already talking. Leaving closes every
  connection and stops the microphone.
- **Signalling limits:** an SDP may be up to 16,000 characters and an ICE batch 16 candidates;
  malformed signals are dropped and count toward the usual violation limit. The WebSocket
  transport accepts messages up to ~20 KB for this (its 4 KB default is smaller than a typical
  browser SDP).

### Hunter proximity (survivors only)

- **What the server sends:** every tick it measures the 3D distance from the hunter to each
  survivor in play (active, downed or captured) during the head start and the round. It turns
  that into a coarse level 0–16 with a smoothstep between **22 m** (nothing) and **3 m** (full).
  Each survivor is sent only their own level, only when it changes and at most every 6 ticks
  (10 Hz). There is no distance, direction or position in it, so it can't be used to locate the
  hunter. The hunter, spectators and escaped players always get 0, as does everyone when the
  hunter leaves or the round ends. A reconnecting survivor is re-sent their current level.
- **Vignette:** a black radial overlay whose edge opacity follows the smoothed level, eased in so
  the first hint is subtle, up to 0.85 (the centre always stays clear). A second black layer throbs
  inward on every heartbeat, harder the closer the hunter is. The client smooths toward the
  server's level, rising over ~0.7 s and fading over ~1.6 s, so nothing changes abruptly. It is a
  CSS layer, so it costs the same on every quality level.
- **Heartbeat and music:** a quiet music bed ("Atmospheric game music" by BloodPixelHero, looped, part of the
  ambience bus) plays during the round. As the hunter approaches, it crossfades into a
  recorded lub-dub heartbeat whose rate rises from 58 to 138 bpm and whose loudness grows. The
  music dips to 15% at full dread, darkening through a lowpass, and returns to normal as the hunter moves away. In its place a
  chase layer builds: a recorded high-tension drone, louder as the hunter closes in. Beats are
  scheduled ahead on the audio clock (steady even when frames hitch), with a little variation in
  timing and pitch.
- **Menu music:** two tracks by Seth_Makes_Sounds take turns on the title screen and in the room (lineup, warm-up,
  countdown), crossfading over 2 s, and give way to the in-game music when the round starts (`client/src/fx/MenuAudio.ts`, streamed). Browsers allow sound only after the first click or key, so
  it starts then. It follows Master, Ambience and mute.
- **Menu sounds:** short wooden taps for moving the highlight, choosing, going back and stepping a slider, the same in
  every menu and on every input. They follow Master, Effects and mute.
- **Results music:** when a round ends, the music bed gives way to a short victory fanfare for the winning side and a
  mournful piece for the losing side (the team's result, so a captured survivor still wins if a teammate escaped). Each
  plays once, on the ambience bus, and fades if the lobby comes first. Spectators, and rounds without a winner, keep the bed.
- All tuning lives in `PROXIMITY` in `shared/src/social.ts`.

### HUD

- **Top left:** the clock (coral in the last minute; time elapsed in an untimed round), a bar per
  machine needed (amber once repaired) and one word of status: Hide, Down, Carried, Captured,
  Escaped, Out, Gate open. The hunter also gets a figure per survivor, dim once captured or gone,
  never positions; up or down looks the same, so it gives away nothing about survivors out of sight. Before the round: the room code and everyone's name, with a check when ready.
- **Minimap** (bottom left, during a round, survivor and hunter; `client/src/ui/Minimap.ts`): the
  ground 40 m around you from above, in a circle that turns so the way you face is up, in greys. The picture (`minimapGround.ts`) is painted
  once from the map data, so roofs, the corn's paths, tracks, trees and fences are the real ones;
  props are left out on purpose, since where they stand would give disguises away. On it: the 7
  machines (white, amber once repaired), both escape gates (amber once powered, without their bar
  once open), north, and you in the middle. Gates, teammates and machines still to do that are
  further away wait on the rim in their direction. A spectator's map follows whoever they watch.
  The map key (M, View on a controller) opens the **whole farm**: north up, with place names, the same
  marks and your arrow. It closes with the key, Esc (B on a controller) or the end of the round. You can
  still walk with it open, but the mouse doesn't turn the view until it closes.
  **Underground** (the cellar) both maps change to its rooms, passages and stairs, closer up in the
  corner, with the farm above only faint. Teammates and machines stay on the map on either level; the ones on
  the other level are fainter.
  **Settings → Interface → Map** has the **old** map too: the whole farm as plain blocks in the circle,
  north up and still, machines red until repaired, then green.
  Machine and gate states come from the synced room state, so it updates on every screen at once. A
  survivor also sees their teammates as smaller arrows in each player's colour, with a coral
  outline while down, carried or caged, unless the room's **Teammates on map** switch is off (menu,
  Room, between rounds; on in a new room). These come from the teammates' bodies the server already
  sends survivors, so the hunter never sees survivors on it and nobody sees the hunter.
- **Microphone** (top right): one icon. White: your team hears you; crossed out in coral: muted or
  blocked; amber waves: everyone hears you.
- **Bars** (bottom middle): thin ones for health, milk, the disguise, stamina and a vehicle's fuel. While down, the health bar fills with coral and shows the seconds left.
- **Marks in the world:** an amber diamond with the distance on the survivors' next machine, switch
  or gate (for the hunter: a machine that just banged), and a coral one on a prison with someone in
  it (for the hunter: where to take the survivor they carry). They slide along the edge of the
  screen when the place is out of view.
- **Crosshair:** what E does here as a key and a verb ("E Open", "E Repair"), only while it can be
  done; a ring around the key while something is being held; the skill check as a larger ring; the
  hunter's swing cooldown.
- **Bottom right:** the keys that do something right now, as icons with a cooldown ring: scan and
  slam for the hunter (and put down while carrying); drop disguise, decoy (with how many are left)
  and burst for a disguised survivor; get off on a vehicle or a cow.
- **Top right, under the microphone:** round events in a few words; the ping only from 250 ms. Survivor-only events never
  reach the hunter.
- **Hunter:** a black screen with the seconds left during the head start. **Scan:** four arcs around
  the crosshair lit for the quarters with a detection, and "N hiding", for 3 s.
- **Results:** who won, why when it isn't obvious, what became of every player, seconds to the next
  round.
- Nothing is ever drawn on or above a disguise, except the hunter's health bar over one they just
  hit (the same over a decoy).
- The look and its rules (two typefaces, no panels, everything from the left edge, say it once) are in
  [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md). Everything is sized in rem from the window size,
  so the UI scales with the screen and with the Interface size setting. Leaving a room asks first
  (Stay is the default).

### How to play tutorial

Optional, never shown automatically: **How to play** on the title screen and in the pause menu lists the
two roles; each opens a slideshow, **Survivor** (8 slides) and **Hunter** (7 slides), starting with
the character lineup (picking a role, going to the farm, getting ready). One slide per mechanic a new
player must know, describing how things work rather than how to play; the survivor's last slide
gathers the extras (cows, bells, lights, tractor, rolling, spectating).

- Each slide is a real in-game screenshot (1440×810 WebP, taken at High, up to ~55 KB, in
  `client/public/tutorial/`) with highlights, arrows and labels drawn over it, a heading and 2–3 short
  lines. The content is data in `client/src/ui/tutorialSlides.ts` (numbers checked against
  `balance.ts`; keep them in step); `client/src/ui/Tutorial.ts` renders it.
- `npm run tutorial:shots -- <dir> [name ...]` stages and retakes the pictures (all, or the named ones);
  it needs a client and a `TEST_HOOKS=1` server running. Look at them, and move the marks if things moved.
- ← → or Enter turn the pages, Esc goes back to the roles and then to the title. On a controller:
  D-pad ← →, A for Next, B back. Images load lazily, the neighbouring slides are preloaded.
- Key names in the slides are tokens (`{interact}`, `{primary}`, ...; `keyNames()` in
  `tutorialSlides.ts`) filled in from your bindings for the device in use: "hold E" on keyboard
  and mouse, "hold X" on a controller (drawn as keycaps / button icons), and the same for the
  labels.
- Finishing a role is saved in `localStorage` (`niddynight.tutorial`) and shown as a check beside it.
  Both can be replayed any time.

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
- **Atmosphere:** a sky baked into two small cube maps at start-up (the clouds are lit as they turn), height fog and
  low ground mist that hug the ground (Medium and High), rain, lightning lighting the scene. One texture of the farm
  seen from above (`Mist.ts`) says where there is a roof: it keeps rain, wet ground and mist out of the buildings.
- **Light in the air** (`LampGlow`): a halo round every lamp, faint cones under hanging ones, and what falls out of lit
  windows and open doors. One draw call, the same on every setting, dimmed with the lamp's light group.
- **Models:** props, furniture, vehicles, round sites, characters and animals are modelled by Blender
  scripts ([docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md)) and drawn in place of the shapes in
  `shared/`, which stay the collision and the fallback.
- **Characters:** cowboy survivors and the hunter (`CharacterRig`), one modelled skin each, animated in code
  (idle, walk, sprint, air, swing, slam, scan, flinch, slumped in the cage, collapsed and crawling). Each character is one
  skinned mesh: one draw call.
- **Shadows** (`ShadowRig`): the farm's moon shadows are drawn once. A second, small moon map around the
  camera holds what moves: characters and animals on every setting, props and vehicles too on High. Low
  and Medium put a soft blob under props and vehicles instead (coincident blobs are merged so a copy
  on its original casts exactly one). On High the three nearest lamps also throw shadows of furniture and props.
- **Post-processing:** Medium adds one full-screen pass (sRGB conversion plus a colour grade and
  a faint vignette) and smooths edges (FXAA); High adds half-resolution ambient occlusion and bloom with a high threshold.
- **Assets:** an asset pipeline for glTF binaries (`npm run assets` builds the decorative
  windpump and weathervane `.glb` files from code; `AssetLoader` falls back to procedural geometry
  if a file is missing). Licensing rules: [docs/ASSETS.md](docs/ASSETS.md).
- **Disguise rule:** props, copies and decoys share one material and one batch at every quality
  level; `browser-props` checks a copy uses its original's geometry, and `browser-props` and `browser-visual` check that copying leaves the original's pixels unchanged.

**Graphics quality** (Esc → Graphics, remembered per browser; `?quality=low|medium|high`
overrides it; the default is Medium):

| | Low | Medium | High |
|---|---|---|---|
| Max pixel ratio | 1 | 1.25 | 1.5 |
| Moon shadow map (farm, drawn once) | 2048 | 2048, softer | 4096, softer with distance |
| Moon shadows of people and animals | yes | yes | yes |
| Shadows of props and vehicles | blob | blob | moon, and the nearest 3 lamps |
| View distance | 0.75× | 1× | 1.15× |
| Fog | exponential | height fog | height fog |
| Vegetation | 45% | 75% | 100% |
| Stones, leaves and twigs on the ground | none | half, to 27 m | all, to 42 m |
| Short turf between the tufts | none | none | to 17 m |
| Rain: streaks / splashes | 900 / none | 1,700 / 400 | 2,400 / 700 |
| Ground mist | no | yes | yes |
| Wet ground | no | no | yes |
| Post-processing | none (graded in the materials) | grade + vignette + FXAA | ambient occlusion + bloom + grade + vignette, 4× MSAA |
| Map detail (bevels, trim, ground) | coarse | medium | fine |
| Detail textures | 64 px | 128 px, 4× aniso | 256 px, 8× aniso |
| Point lights (pool, M8) | 5 | 8 | 14 |
| Prop draw distance small / medium / large (M8) | 45 / 58 / 75 m | 60 / 78 / 100 m | 70 / 90 / 115 m |

Current figures: [docs/PERFORMANCE_BASELINE.md](docs/PERFORMANCE_BASELINE.md). The ones below are
those of Milestones 7 and 8.

Measured with `npm run test:perf-m7` (1920×1080, Intel Alder Lake integrated graphics). Average
frame cost (CPU+GPU, the same method as below) in the heaviest scene:
Low **7.3 ms**, Medium **9.6 ms**, High **11.7 ms**, within the Milestone 7 budgets (8 / 11 / 15 ms).
Full tables, percentiles, draw calls and the comparison with Milestone 6:
`test-artifacts/m7/perf/` and the Phase 6 report in
[docs/milestone-7-plan.md](docs/milestone-7-plan.md).

**Milestone 8.** The map roughly doubled (14 point lights, two corn fields, 119 props), which at
first put the 6-player round at 12.4 ms on Low. Three changes brought it back:

- **Point-light pool:** a fixed number of real point lights per setting (table above) is assigned before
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

Measured at the time with a tool since replaced by `npm run test:perf-m7` (production build). Each frame cost is N frames rendered back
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
  pre-allocated (6 bursts of 14 points), so a swing allocates only its short-lived audio nodes.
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
| `npm run test:all` | nothing (builds, starts its own servers) | all | Every suite below except the tools, side by side; `-- --changed`, `-- net browser`, `-- net-dog`: [docs/TESTING.md](docs/TESTING.md) |
| `npm test` | nothing | unit | Every unit suite below, side by side |
| `npm run test:settings` | nothing | unit | Key and controller bindings (swaps, refused keys, clearing, reset, what comes back after a restart, broken or old saved ones) and the saved interface preferences |
| `npm run test:wake` | nothing | unit | Waiting for a sleeping game server on a made-up clock: what the player is told and when, one request at a time and spaced out, giving up, trying again |
| `npm run test:characters` | nothing | unit | The survivor and hunter models at every quality level (same bones, fewer triangles, inside their bounds in every pose); the hunter's own view of a stun, also with Reduce motion |
| `npm run test:tractor` | nothing | unit | Tractor driving in the shared step (no turning on the spot, top speed above the hunter's sprint and capped, gradual acceleration, smooth steering arcs, S brakes then reverses, reverse steering, coasting, no jump or tilt, analog throttle and steering), walls and clutter (scraping along a wall, stopping square on, getting off it, rolling over low things, out of the barn without jamming), analog input validation, the C roll toggle (press tips, hold doesn't re-toggle, press again stands up), and the server ride rules on the real farm (refusals, mount, fuel, once per round, parked where left, a teammate takes over, one hit = 45 damage and off, drop-out, reset, solid when parked) |
| `npm run test:truck` | nothing | unit | The broken pickup on the real farm: solid when parked, one 30 s ride per round for everyone, every way a ride ends kills the engine, nobody is left stuck under it, warm-up restarts after a rest |
| `npm run test:dog` | nothing | unit | The farm dog on the real farm: what it notices, the chase and every way it ends, bites and their floor, going round obstacles, ten minutes of wandering |
| `npm run test:horse` | nothing | unit | The horses on the real farm: twenty minutes in their field, shying from runners only, the bucking, the rear and the bolt, when and where the rider is thrown, nobody walks into one, a still copy isn't shoved |
| `npm run test:cow` | nothing | unit | The cows: room for a milker at every stall, solid to walk into, half an hour of standing, chewing, eating and lying down, warning of the hunter, hay keeping them quiet; milk health lost first and never regenerated |
| `npm run test:social` | nothing | unit | Voice permission matrix (lobby / round / Global Voice, spectators), signal validation (sizes, kinds, spoofed sender dropped), the server's `VoiceSystem` (lists only on change, team split, global both ways, drop / reconnect / leave, results), dread levels at several distances (monotonic, one level at a time, whole range), smoothing (rise / fall times, no abrupt change, frame-rate independent, settles at zero), vignette bounds, heartbeat and music at 0 / ½ / 1 and back to normal |
| `npm run test:prop-physics` | nothing | unit | Prop speeds; jumps for every prop type; the double jump (height, once only, holding, landing, ledge, wall, corn, form changes, head bounce); landing topples (drum, milk can) vs. stable props (tyre, crate); knockback never topples; rolling (drum, tyre, bucket): lying collider, no-slip spin, speed cap, coasting, stopping, steering, hop, standing up, slopes, walls; determinism and replay; disguise health by size, breaking and its penalty, lockout, no repair by reverting, mending, regeneration |
| `npm run test:prop-variety` | nothing | unit | The prop-variety catalogue (every spec prop exists, parts and motions, materials, sounds, water / birds / doors / seat, hit and bump topples, rollables, parts within bounds); every new prop walks, jumps, lands upright, is stopped by a wall, and can be taken on and reverted on the farm; size agility; wheelbarrow coasting; round bale rolling; drum momentum vs. a default rollable; tyre steering lost at speed; a ladder toppling into a wall (a crate doesn't); knockOver; rockers rocking and settling; server PropActions on the farm: cupboard doors on originals and copies (cooldown, nearest wins, reset on form change), birds on E / strike / knock-over with cooldown |
| `npm run test:clock` | nothing | unit | Client server-clock estimate: late samples, snaps |
| `npm run test:rolling` | nothing | unit | Every rollable prop's model lies on the ground and stays round about its roll axis while it rolls |
| `npm run test:fit` | nothing | survey | Lists where the models stand out of, or fall short of, their collision (3 to 6 min; `--no-map`, `--all`); not part of `npm test` |
| `npm run test:physics` | nothing | unit | Movement mechanics on a small fixture level, for humans and every prop size: landing, jump height, sprint, a 17° ramp, a jumpable fence, prop jump heights, prop turn rates, sprint stamina (4 s of sprint, winded until 30%, 8 s refill, the hunter unlimited), **tipping** (bounded tilt and rate, settles exactly upright, no wobble when walking steadily, impacts, small > medium > large, humans never tip), determinism |
| `npm run test:match` | nothing | unit | Match rules (start needs 2 ready players, countdown/cancel, exactly one hunter (the player who picked it), role selection (exclusive Hunter slot, switching, simultaneous requests, leaving frees the slot, invalid requests, two-hunter guard, changes cancel the countdown, locked during a match, picks kept between matches), fixed roles, spectators, end conditions, back to lobby), random spawns (own point each, hunter distance, taken points skipped, more players than points) and combat rules in the real farm (valid hit, damage, knockback and tip, cooldown incl. same-tick swings, survivors can't attack, inactive match, range, cone, walls, ordinary props, human-form survivors take full damage, health floor and downing, downed/protected survivors can't be hit), round phases (head start, hunter held, timer, time-up, results and their numbers, every win condition) |
| `npm run test:round` | nothing | unit | Round rules in the real farm: objectives (range, floor, line of sight, persistent progress, interruption by movement / damage / leaving / release, two workers per machine, all 7 machines and all 21 five-of-seven combinations, both doors after 5), **skill checks** (start, success, miss, no press, mashing, frame-exact timing, interruptions, two workers, difficulty), **prisons** (nearest, overflow, rescue at each, simultaneous captures, timeouts), downing (frozen, recovery), capture (range, LOS, interruptions, cage slot, second capture permanent, cage timeout), the hunter's speed while carrying and after every way of letting go, rescue (interruptions, longest-caged first, health, protection), escape (closed gate, hold time, leaving the zone), disconnects while working / downed / captured / channelling |
| `npm run test:headjump` | nothing | unit | Milestone 8 head-jump in the real farm physics: a landing on the crown stuns for its exact length, movement / attack / abilities / interact masked, capture interrupted, the longest-held captive freed; misses (beside, sliding off, too slow, from below); one trigger per landing; immunity; per-survivor cooldown; nobody captured gives only a bonk; two jumpers at once; human-form survivors can't; a walking and sprinting hunter landed on as drawn at 0, 100 and 200 ms, nothing beside, behind or ahead of them, over the ping cap, or across a teleport; a jumping hunter |
| `npm run test:solid` | nothing | unit | What is solid, on the real farm: every prop type's collider follows it falling, rolling and getting up, also against walls; what others bump into is the prop on its side; nobody stays on a canopy or on the corn, whatever form they drop onto it in; the driven tractor and pickup are their parked box, and a minute's drive never ends inside anything; nobody walks, rolls or drives through the dog or a horse |
| `npm run test:separation` | nothing | unit | Soft body separation (`BALANCE.bodyPush`) in the real farm physics: overlapping bodies pushed apart symmetrically, a walker can't pass through someone in the open, a body pinned against a wall gives way without entering it, hunter / disguised survivor / decoy pairs collide, a prop on the hunter's crown isn't pushed off, the client's predicted share matches the server |
| `npm run test:placement` | nothing | unit | Milestone 8 seeded placement over hundreds of seeds: deterministic, every prop supported and overlap-free, machines, prison locks, escape zones, door swings, switches, spawns, keep-outs and walking routes clear, fallbacks valid, quantised poses; time per layout |
| `npm run test:chaos` | nothing | unit | Milestone 6 in the real farm physics: **scan** (only active disguised survivors in range; not ordinary props, decoys, human-form, downed or far ones; quarters relative to facing; result shape; cooldown; roles; phase; mid-slam), **slam** (held during the recovery, cooldown, air, radius, sphere: jumping or standing on a prop is no escape, above the sphere is, floors shield, knockback and tip, damage floor, walls shield, protection, human form hit too, decoys hit), **decoys** (disguise needed, placement beside you, no overlap, rests on the ground, cooldown, limits, expiry, allowance reset, keep-out at objectives / door swings / escape zone, a swing hits it like a player, the hunter is told the same as for a disguised survivor hit for hit, its empty pool downs it silently, capture reveals it, never escapes), **burst** (per size: capped speed, distance vs walking; facing; cooldown kept across transforms; walls; air; human form; input rules), **doors** (toggle, blocks movement, cooldown, reopen, anti-trap, range, both sides, reset), **lights** (toggle, groups independent, cooldown, auto-restore with flicker, switch back on, event flicker, groups near a spot), **distractions** (hunter can't, delay, never names who, cooldowns, use limit), a hunter waiting at a prison or door changes nothing |
| `npm run test:props` | nothing | unit | Prop catalogue and forms; server prop rules: valid/invalid/out-of-range/obstructed/occupied targets, the copy appears beside the original and can't walk into it, the original still blocks others; **where a copy appears** (open ground for small/medium/large, on the side facing the player, resting exactly on the ground; a wall on the preferred side; both sides blocked by a wall and a player; a narrow corridor; a pen with no room beside, so the copy appears where the player stands; refused when nowhere fits; the farmhouse kitchen; three transforms in one tick; every farm prop over 3 layouts), simultaneous claims, repeated clicks, cooldown, switching from third person; return to normal (copy gone, nearest spot that fits, no space, mid-jump); originals never move; leaving; third-person camera in the open and against a wall; prop movement by size, doors, under-table gaps, walls, stairs, determinism |
| `npm run test:map` | nothing | unit | Farm map: collision/visual parity (20k rays), spawns, match spawns (clear, grounded, reachable and free in 5 prop layouts, every hunter point far from enough survivor points), a bot walking every area (including the north corn, orchard and pasture) with props in place, blocking; prop placement: on a surface, no overlaps, visuals inside the collider, spread over every area; the routes walked again with 5 seeded layouts |
| `npm run test:net` | server | integration | Room codes, 6-player cap, input validation, rate limiting, leaving and abrupt disconnects |
| `npm run test:net-props` | server | integration | Prop transformation over the real protocol with 6 clients: simultaneous requests, repeated clicks, invalid/occupied/obstructed targets, state and ownership identical on every client, the copy appears beside the original at the same server-chosen spot on every client and the original never moves, copy movement sync and walls, return to normal, consented leave, drop + automatic reconnection, drop without return. Also starts its own server with 100 ms simulated latency: movement, **tipping** and the double jump stay identical to the server's |
| `npm run test:net-match` | nothing (starts its own server) | integration | A whole match with 6 clients: too few ready can't start, all ready → countdown → head start (hunter held) → active, exactly one hunter and identical roles on every client, lobby spawns and random role spawns (nobody shares one, hunter far away), the hunter can't transform, survivors can't attack, the hunter crosses the farm, a hit's damage/knockback/events reach the right clients, spammed swings vs. cooldown, an ordinary prop hit reveals nothing, out of range, downing for everyone, survivor and hunter disconnects, back to the lobby and a new round |
| `npm run test:net-tractor` | a server with `TEST_HOOKS=1` (`SERVER_URL`) | integration | The tractor with real clients: warm-up rides in the lobby (unlimited), then in a round get on with E, drive out of the barn with zero prediction corrections (buttons and analog controls), teammates see the driver, get off, can't get back on, a teammate takes it from where it was left, one hunter hit = 45 damage and off, the event reaches everyone |
| `npm run test:net-truck` | a server with `TEST_HOOKS=1` (`SERVER_URL`) | integration | The broken pickup with real clients: a full 30 s lobby ride with zero prediction corrections, the engine dying and being cranked again, a fresh truck for the round, one hunter hit knocks the driver off and it is dead for everyone |
| `npm run test:net-dog` | a server with `TEST_HOOKS=1` (`SERVER_URL`) | integration | The farm dog with real clients: leaves the hunter alone, bites one survivor without downing them, and is withheld from a far hunter |
| `npm run test:net-horse` | a server with `TEST_HOOKS=1` (`SERVER_URL`) | integration | The horses with real clients: E gets a survivor and the hunter on, they are held for 2 to 3 s and thrown off, which costs the survivor 20 health and the hunter none, a prop can't try, and a far hunter isn't sent them |
| `npm run test:net-cow` | a server with `TEST_HOOKS=1` (`SERVER_URL`) | integration | Milking with real clients: held on the stool, interrupted by moving and by a hit, the extra health, once each, one milker per cow; hay; the tap; who is and isn't sent the cows and the milker |
| `npm run test:net-round` | nothing (starts its own servers) | integration | Full rounds with real clients and short test timings: a 6-player round from lobby to results (head start, closed-gate escape refused, interrupted and contested objectives, gate opening, down → capture → reconnect in the cage → rescue → protection, four escapes, a permanent second capture, survivors' win, identical results everywhere, full reset to the lobby); disconnects in countdown, head start (hunter), active (while working, downed, captured; the last survivor) and results; a downed survivor crawling (slowly, no sprint or jump) and the get-up time sent to their team only; reconnection while downed and captured; the core flow with 80 ms latency and 5% lost inputs; hunter wins by capturing everyone and by time running out. Milestone 8: five of seven machines, skill checks over the wire (miss, mashing, co-workers; check messages only to their survivor), prisons, the head-jump with real clients, and seeded layouts identical on every client |
| `npm run test:net-chaos` | nothing (starts its own servers) | integration | Milestone 6 with six real clients: scan (result only to the hunter with just `{count, quadrants}`, personal warnings, cooldown), slam (the hunter's client predicts the lock, knockback and damage seen by all, range), burst (prediction agreement), decoys (synced as type + pose with no owner field, a hit is the same broadcast as any hit, no `hurt` to anyone, refusals to the requester only), doors (sync, blocked movement predicted without corrections, anti-trap), lights, the bell (rigger told, everyone gets the firing), capture, then a hunter waiting at the prison (Milestone 8: no alerts, no meter) and the rescue, thunder (same events for all), reconnects mid-burst and with a decoy out, the owner leaving removes their decoy, **leak checks** over every message each client received, the round ending with effects in flight; then everything again with 80 ms latency and 5% input loss |
| `npm run test:net-lag` | nothing (starts its own servers, `LAG_PORT` and the five ports after it) | integration | Swings at a sprinting survivor with 0, 80 and 150 ms of ping, aimed by what the hunter has on screen: in reach there is a hit, out of reach isn't; everyone in the round is probed at the same pace, and a client that doesn't answer gets no allowance. Then head-jumps on a walking and a sprinting hunter with 0, 100 and 200 ms, steered by what the jumper has on screen, with a small and a large prop: on the drawn hunter they land, beside them they don't |
| `npm run test:browser` | server + client | end to end | Lobby, keyboard movement, remote rendering and smoothness, sprint, jump seen by others, capacity message, tab close, Leave button |
| `npm run test:browser-props` | server (TEST_HOOKS=1) + client | end to end | Crosshair white dot / amber ring / slashed red ring, click to transform, the copy appearing beside its original (also on other screens), the original pixel-identical to before once the copy walks away, third-person camera and smooth transitions, capsule and label hidden, exactly one copy with the original's geometry, remote copy motion, **tipping scenarios for a small, medium and large prop** (bounded, smooth frame to frame, upright after landing, the same angle for the player and an observer, screenshots), R removes the copy, browser/server collision fingerprint |
| `npm run test:browser-match` | server (TEST_HOOKS=1) + client | end to end | **A full six-player round in the browser:** hunter and survivor pages + 4 bots, short timings. Lobby HUD, the survivor joining into the lineup, the real Survivor role card and "Enter the farm" button, the Enter key, countdown, head start (hide banner, hunter blindfolded and held), timer strip and hunter counts, guidance arrow, holding the real E key at the fuse box (work bar, busy lamp seen by the hunter), the gate opening, disguise, the M4 combat checks (ordinary vs disguised drum, effects, damage, knockback, hunter HUD reveals nothing), downed (human form, crawls slowly, the health bar's red get-up fill, red vignette and intense music), a one-press pick-up by the hunter, the lock-up, the cage, a bot's rescue (50 health), escape, results on both screens, back to the lobby; screenshots in `test-artifacts/m5/` |
| `npm run test:browser-chaos` | server (TEST_HOOKS=1) + client | end to end | Milestone 6 in a six-player browser round (hunter and survivor pages + 4 bots, real Q / F / E / N keys): ability HUD, decoy drawn as an identical copy on both screens, burst, scan radar and pulse and warning, radar gone after 3 s, slam shockwave and hit, door prompt and swing, breaker measured in pixels (darker, not black), bell, thunder heard by both, capture, then the hunter waiting at the prison with no meter or alert (Milestone 8), volume slider and mute remembered, no page errors; screenshots in `test-artifacts/m6/` |
| `npm run test:net-lobby` | nothing (starts its own server) | integration | Lobby roles, voice permissions and proximity with real clients: ready refused without a pick, picks synced to everyone, taken notice, switching, simultaneous Hunter requests, the hunter leaving frees the slot, invalid picks, no start without a Hunter, switching cancels the countdown, roles locked in a match; voice lists in the lobby and in a match, signals relayed (sender stamped) or refused per pair, bye always relayed, mic states, drop / reconnect, Global Voice on and off with cooldown, largest SDP through the transport, malformed signals dropped; dread levels against the authoritative distance, only to that survivor, never to the hunter, rate-limited, re-sent on reconnect, back to zero |
| `npm run test:browser-voice` | server (TEST_HOOKS=1) + client | end to end | **Real WebRTC between three Chromium pages** (fake microphone, host-only ICE) + 2 bots: lobby full mesh with audio measured, a late joiner, a player who refused the microphone (listens only), mic badges, mute / unmute on the same connection, muting one player locally, bandwidth per peer, the hunter cut off at the match start while the survivors' call carries on, Global Voice on and off, the vignette and heartbeat growing as the hunter approaches (smoothly, music dipping), only that survivor affected, easing back to normal, voice rebuilt after a network drop, frame rate, cleanup when a player leaves; screenshots in `test-artifacts/voice/` |
| `npm run test:net-prop-variety` | server (TEST_HOOKS=1) | integration | Cupboard doors on an original (flag synced to every client, creak event, cooldown, closing); birdhouse birds event for everyone with cooldown; in a round: a disguised survivor's cupboard copy opened by a teammate (body flag), the hunter seeing it only on the anonymous entity with the usual fields, flags reset on revert |
| `npm run test:browser-prop-variety` | server (TEST_HOOKS=1) + client | end to end | Two Chromium pages: the clock pendulum swinging and ticking, scarecrow arms swaying, a cupboard opened by one player swinging open on the other's screen with the creak, birds seen and heard by the other player, a watering-can copy's water trail appearing on the other screen and drying up, a cupboard copy with the same animated doors as the original opened by another player (seen on both screens), frame rate; screenshots in `test-artifacts/prop-variety/` |
| `npm run test:browser-spectate` | server (TEST_HOOKS=1) + client | end to end | A Chromium survivor and 4 bots: no bar while in play or caged; disguised, downed, captured, rescued, captured again and eliminated; then the spectate line bottom left lists the three survivors still in play (not the hunter or herself), watched one highlighted, "Out" under the clock; key 2 and clicking a name (over the pause menu) switch the camera; a teammate who is captured drops off and the view moves on; screenshots in `test-artifacts/spectate/` |
| `npm run test:net-security` | nothing (starts its own server) | integration | **Milestone 7 leak tests** over every state patch and message each client received: in the lobby everyone sees everything; in a round the hunter gets a nearby human-form survivor but never a disguised one (only anonymous entities), a survivor hidden in the cellar is culled until the hunter could see them; re-keyed copies on a disguise switch; reconnects (disguised, mid-objective, after door/light changes, captured) keep the right view; the spectator gets the hunter and nothing team-only; no owner on any prop, copies and decoys one entity type, random keys; scan and team-only messages only to their recipients; a driven tractor's position and cupboard / birdhouse events from a copy withheld from an out-of-sight hunter |
| `npm run test:browser-visual` | server (TEST_HOOKS=1) + client | end to end | Milestone 7 rendering: the decorative `.glb` assets load, and the procedural fallbacks fill in when they can't; at Low / Medium / High: post-processing, shadows and texture detail as specified, vegetation density, blob shadows, a copy beside its original, and the original pixel-identical to before once the copy walks away; frame cost rises with quality; no page errors |
| `npm run test:browser-ui` | server (TEST_HOOKS=1) + client | end to end | The title screen, its menus by keyboard alone (join, How to play, Settings), title music, menu sounds and controller taps, and in-round HUD at several resolutions (on screen, no overlaps), the character lineup (everyone side by side with name tags, the roles: Hunter taken by a bot, taken notice, picking Survivor enables "Warm up"; the fade to the farm with the mouse captured; Esc menu Room, "Change role"; Enter in the lineup), the farm lobby panel, the Ready button and countdown, Esc menu lists with a live quality change, the reconnect overlay after a network drop (same player restored), results with each player; no page errors |
| `npm run test:perf-m7` | server (TEST_HOOKS=1) + client | tool | Every scene at Low / Medium / High (Milestone 8 adds the orchard, north corn, stable, pasture and whole-map scenes): average, p95, draw calls, triangles, GPU resources, client CPU, server tick (`SERVER_LOG=<server output>`); writes `$OUT/perf-m7.md` (default `test-artifacts/m7/perf/`) |
| `npm run test:screens` | client | tool | Screenshots of every area (`QUALITY=low/medium/high`, `OUT=dir`) |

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
server started with `TEST_HOOKS=1`, `?hunter=1` picks the Hunter card on joining (if free) and
`__niddy.teleport(x, y, z)` moves the player, `?fast=1` (room creator) uses the short test
timings, `&thunder=N` makes thunder roll every N seconds and `?dog=0` keeps the farm dog asleep; a normal server ignores those and
disconnects anyone sending a teleport.

## Project structure

```
niddynight/
  shared/src/                     # imported by client AND server as @niddynight/shared
    constants/                    # rates, capacity, movement tuning, capsule size, prop rules + tipping,
                                  #   balance.ts (all gameplay tunables in one place)
    types/player.ts               # MoveInput, MoveState, NetPlayer, NetProp, NetObjective, statuses, buttons
    rules.ts                      # allowedButtons(role, status, phase): same input rules on both sides
    headJump.ts                   # head-jump geometry: crown, reach, how far back the hunter is judged
    social.ts                     # role picks, voice permissions (voiceAllowed), hunter-proximity levels and effect curves
    physics/doors.ts              # DoorColliders: open/closed leaf colliders (server + client prediction)
    protocols/messages.ts         # input wire format (+ transform target), notices, validation
    props/
      types.ts                    # PropType (catalogue entry) vs PropInstance (placed prop)
      catalog.ts                  # the 44 prop types; collision derived from geometry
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
                                  #   dairy.ts (dairy barn),
                                  #   props.ts (198 placements + placement slots),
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
    systems/SpawnSystem.ts        # random match starts, free lobby spawn points
    systems/MatchSystem.ts        # lobby/countdown/preparation/active/ended, role picks (one Hunter slot), end conditions
    systems/VoiceSystem.ts        # who may hear whom (voice peer lists, signalling permission)
    systems/RoundSystem.ts        # objectives, downed, capture, cage, rescue, escape (timed interactions)
    systems/AbilitySystem.ts      # Prop Scan, slam shockwave, decoys (placement, limits, expiry)
    systems/InteractionSystem.ts  # doors, light groups, distraction devices (press E)
    systems/HeadJumpSystem.ts     # Milestone 8 head-jump detection, stun, immunity, cooldown
    systems/MotionHistory.ts      # where every body was over the last ticks (swings and head-jumps are judged by it)
    systems/CombatSystem.ts       # hunter swings: validation, damage, knockback
    systems/roomCodes.ts          # room-code allocation
    physics/PlayerBodies.ts       # Rapier world (map + prop colliders), player bodies and forms
  client/
    index.html                    # lobby / HUD / pause markup
    src/main.ts                   # app shell: lobby <-> session, render loop, debug hook
    public/assets/                # built .glb files (npm run assets, and Blender: ../blender)
    src/core/                     # config, Renderer, GameSession (fixed-step loop, crosshair,
                                  #   prop driving, camera transitions), quality.ts (presets)
    src/render/                   # detail textures, surfaces, height fog, PostFX
    src/assets/                   # modelLibrary (Blender bundles), AssetLoader (glTF + fallback), procedural kits
    src/camera/                   # FirstPersonLook (pointer lock)
    src/player/                   # KeyboardInput, LocalPlayer (prediction), RemotePlayer (interpolation),
                                  #   CharacterRig (characters animated in code), CrawlHands (first-person hands while downed)
    src/networking/               # NetworkClient, ServerClock, views.ts (filtered state -> client model), VoiceChat (WebRTC mesh)
    src/fx/Effects.ts             # pooled particles, sounds, ambience, music, thunder, volume/mute
    src/fx/MenuAudio.ts           # title screen music and the menus' sounds
    src/fx/SoundBank.ts           # loads the recorded sounds (client/public/assets/audio)
    src/fx/AbilityFx.ts           # scan pulse, slam shockwave (reused meshes)
    src/world/                    # Environment (lights/sky), staticGeometry (merged mesh), decor
                                  #   (instancing), PropView (all props in one BatchedMesh),
                                  #   RoundView (machine/prison/door lamps, door leaves, escape rings),
                                  #   LightView (switchable groups, flicker, lightning), LampGlow (halos), DoorView,
                                  #   DeviceView (bell, crate stack), TractorView, sky, Rain, Mist, clutter, BlobShadows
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

Prop variety and interactive physics:

- **No hiding inside the cupboard.** Its doors open and close (on originals and copies), but the
  prop's collision is a solid cylinder; there is no interior space a survivor could enter.
- **Noisy props reveal movement on purpose.** A wheelbarrow squeaks, a toolbox rattles, a rolling
  drum rumbles and a watering can leaves a wet trail, for everyone nearby, including the hunter.
  Other disguised movement stays silent as before.
- **Open cupboard doors are visual only** and may clip into a nearby wall; they don't collide.
- **Bench sitting** is a pose for a character standing still on the seat (derived on each client);
  a survivor transformed *into* a bench is simply the bench.
- **The cornfield's decorative scarecrows** now use the prop model and lost their faintly glowing
  head.
- **Ambient sounds are client-side** and follow the same time-and-phase animation for originals and
  copies; they never use the network, so two clients can hear a clock tick a fraction apart.
- **Performance:** Low triangles in the heaviest view rose from about 191k to 195k (budget 200k).
  Prop animation measured no cost in A/B runs, but frame-time noise on the reference machine was
  high during measurement (Low "every effect at once" averaged 7.5–9.1 ms across runs, with and
  without animation, against an 8 ms budget).

Lobby, voice chat and hunter proximity:

- **No TURN server by default.** Voice uses Google's public STUN server, which connects most home
  networks. Players behind symmetric NATs, mobile hotspots or strict firewalls need a TURN relay:
  set `TURN_URLS` plus credentials in the server's environment (e.g. the Render dashboard); the
  server sends each player the list on joining. Without one their voice connection keeps
  retrying but never connects; the game itself is unaffected. A pair whose offer and answer
  went through gets 45 s to connect (only lost signalling restarts after 8 s).
- **Full mesh.** Each player uploads one stream per peer (≤ 5 × 32 kbit/s at 6 players), fine
  for this room size but not for large rooms.
- **Enforcement is by signalling.** The server never relays negotiation between players who may
  not hear each other, and honest clients hang up when permission ends. A modified client can't
  open a forbidden connection on its own; it would need the other end to cooperate as well.
- **Proximity ignores walls.** The level comes from straight-line 3D distance, so the hunter one
  floor below or behind a wall still raises it. That is a deliberate warning, never a location.
- **Anyone can switch Global Voice** during a match (once a second, announced to everyone);
  there is no vote or host control.
- **The music bed is new.** Before this, the game had ambience only; it sits on the ambience bus
  and its slider.

Gameplay and content expansion (Milestone 8):

- **Balance is untested with people.** Five of seven machines, the skill-check numbers, the
  3 s stun, the 3 s grace and the 30 s cooldown are all guesses in `balance.ts`, and so is
  everything about the tractor (`BALANCE.tractor`), the pickup (`BALANCE.truck`), the dog (`BALANCE.dog`),
  the horses (`BALANCE.horse`), and the cows and their milk (`BALANCE.cow`, `BALANCE.milk`).
- **A head-jump allows for at most 150 ms of the jumper's ping** (`BALANCE.headJump.maxPingTicks`). Beyond that
  a small prop has to aim a little ahead of a running hunter. The other side of it: a hunter can be
  stunned by a prop landing where they were up to 0.28 s ago, so up to 1.8 m further back than the normal
  landing zone at a full sprint, and further still on their own screen, which runs ahead of the server.
- **Props jump 2–2.2 m, and once more in the air**, so they reach furniture tops, fence rails, the tops of
  the corn and, helped by a burst, every roof, where the hunter can't follow.
  The invisible boundary walls are 24 m high, so nothing is out of bounds.
- ~~**Skill checks need a keyboard E press**~~: Interact can be rebound and works from a controller.
- **Seeded placement** keeps a prop's authored pose when no candidate fits (a few percent of
  props per match); those props sit where they always do.
- **Distance culling** hides props beyond 45–115 m (by size and quality level), already deep in
  fog; on Low a very attentive player may notice a small prop appear at the edge of the fog.
- **Escape doors are a pair**: they always open together, never one at a time.
- **Performance margins are thin** on the reference integrated GPU at 1920×1080: Low triangles
  at 96% of budget, the p95 frame time 0.1 ms over budget in one of three runs at each level.
  At 2560×1440 the 1080p budgets are exceeded (Medium/High p95 21–26 ms).
- **With more point lights in view than pool slots** (5 on Low), the farthest are dropped
  (faded, not popped). Only wide views of the farmhouse and yard reach that many.

Visuals, audio and network filtering (Milestone 7):

- **Copies and decoys are anonymous, not invisible.** The hunter receives every copy and decoy it
  could see as an `entity` with a random key, so a modified client still sees that an object is a
  player-made copy (not an original map prop) when one is in view. It never learns whose it is,
  whether it is a decoy (until its pool is empty: a survivor turns human, a decoy crumbles), its owner's human health, or anything out of view. Hiding a copy among the
  originals on the wire would mean sending every original as an entity too; see the audit.
- **Potentially visible means generous.** A survivor within 10 m or in line of sight of the
  hunter's eye or four points around it is sent, so a wall-hack shows survivors that are just
  around a corner. That is deliberate: tighter culling would make players pop in.
- **No multisampling on Medium.** 4× MSAA in the post-processing target cost 13–25 ms per frame on
  the reference integrated GPU, so only High has it; Medium smooths edges with FXAA. Low renders
  straight to the screen with the browser's antialiasing.
- **Props and vehicles throw real shadows only on High.** Low and Medium put a blob under them.
  People and animals throw the same moon shadow on every setting.
- **Characters are animated in code**; no facial animation and no foot IK on stairs.
- **The p95 frame time on Low is close to its budget** in a six-player round with every effect at
  once (about 11.7–11.9 ms against 12 ms, measured pessimistically).
- **No reverb zones:** recordings sound the same indoors and out (only the ambience is hushed).

Abilities and environment (Milestone 6):

- **No third hunter ability.** The optional tracking ability is deferred: it would overlap with
  the scan.
- ~~A modified client can tell decoys and copies from originals~~: partly addressed in
  Milestone 7 (owners, prop ids and positions are no longer public; see above).
- **The hunter learns it was a decoy only by destroying it** (or from where it stands still).
  Every hit before the last one looks identical to a hit on a disguised survivor.
- **Scan quarters are relative to where the hunter faced** when scanning. Turning afterwards
  doesn't rotate the radar.
- **Door leaves block players and props, but swing visually in 0.3 s while collision switches
  instantly.** Someone pressing against a door the moment it shuts is stopped a frame early.
- **The crate stack is visual only** (its pallet is solid, the crates are not), and the bell
  doesn't move anything. (The tractor has since become drivable; see Tractor.)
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
- **A downed survivor only crawls**, slowly; they can't be pushed or dragged, only picked up by the hunter.
- **One rescue frees one survivor** (the longest-caged). Rescuing several takes several channels.
- **Capture and rescue are not lag-compensated** either: they're judged from current server
  positions, which is fine at these ranges and durations.
- **The guidance arrow is 2D** (bearing only); it doesn't tell you a station is on another floor.
- **Station lamps are visible to the hunter**, by design: working an objective is a risk.
- **Balance is untested with people.** Round length, work time, objective count and capture
  rules are guesses, all in `balance.ts`.

Hunter and combat (Milestone 4):

- **Human-form survivors can be hit** at full damage, like disguised ones (the original spec
  protected them). `BALANCE.melee.canHitHumanSurvivors` switches it back off.
- **Knockback reveals a disguise**, because the copy is pushed and an ordinary prop never moves.
  That is how it would look in reality; there is no other tell.
- ~~A modified client could read who is disguised~~: fixed in Milestone 7 by per-client
  filtering.
- **Spectators can only watch.**
- **Swing hits allow for at most 150 ms of the hunter's ping** (`BALANCE.melee.maxPingTicks`). Beyond that
  a fast survivor can still be missed by a hair. The other side of it: a survivor is hit where the
  hunter saw them, 100 ms plus the hunter's ping ago, so a dodge has to be that much earlier (cover
  always saves them). A client that answers the probes late can claim up to those 150 ms, no more. The slam and the scan
  are judged by current positions. There is no wind-up: a swing is judged the moment it arrives, so
  the swing animation others see starts after the hit was decided.
- **Tipping is visual only.** The collider stays upright, so a tipped copy can dip a corner into a
  wall for a moment.
- **Effects are simple:** square dust particles.
- **Test hooks:** browser tests need a server started with `TEST_HOOKS=1`.

Props (Milestone 3):

- **Copies are pushed, not solid.** A copy (and a decoy) pushes and is pushed like any player
  (`BALANCE.bodyPush`), so walking into it no longer gives it away. But its collider is still a
  sensor: you can stand on top of the original prop, while on a copy you sink in and get pushed
  off the side.
- **One copier per original.** Two players can't copy the same prop at the same time.
- **The crosshair uses a bounding cylinder.** Long props like the hay bale (1.2 × 0.6 m, radius
  0.69 m) can be picked a little beyond their visible edge. They collide as a box.
- **The transform waits for the server** (about one round trip plus up to one input batch). The
  camera glide hides most of it.
- **Props cast moon shadows on High only.** Ordinary and controlled props are lit and shadowed identically.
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

- ~~**Doors are static openings.**~~ Milestone 6 added five doors that open and close.
- ~~**Players pass through each other.**~~ Bodies are now pushed apart after they move
  (`shared/src/physics/separation.ts`, `BALANCE.bodyPush`): walking into someone shoves you both,
  and a body pinned against a wall slides aside rather than blocking a door. The colliders stay
  sensors (rays, swings and the head-jump test ignore players). Downed, carried, caged and
  out-of-play players, tractor drivers and players in the lineup aren't pushed. The client
  predicts only its own share against where it draws the others, so a contact can cause a small
  correction. The dog and the horses are solid: whoever overlaps one is put back outside in the same
  tick (`blockPush`), drivers included.
- **Lamps shine a little through walls**, on every setting (on High walls are left out of the lamp
  shadows for the same picture everywhere). It reads as light spill, but it isn't physically accurate.
- **Some rooms are dim.** The bedrooms and hayloft are the darkest areas. Contents are
  identifiable, but brightness may need a pass on real monitors.
- **Some tight spots.** Doors are 1.2 m for a 0.7 m player capsule. The hallway passes beside the
  attic stairs at 1.3 m wide. Fine for walking, but tight when two players meet.
- **The kitchen stairwell railing** is a solid half-wall, which reads a bit like a counter.
- **Visual-only details have no collision:** rugs, lamp shades, wall trim, window frames, gutters,
  the water tower's braces, the scarecrow's arms and the perimeter fence. The
  boundary collision is a separate invisible wall on the same line.
- **Box-shaped props fit where their narrow side does:** a hay bale (1.2 × 0.6 m) goes through a
  1.2 m door end-first.
- **Hitches longer than 250 ms** (frozen tab, big network spike) cause a small, smoothed position
  correction.
- **Closing a tab** hides the player instantly, but the roster slot is held for the 10 s
  reconnection window unless the browser delivered its leave message.
- **Room codes are unique per server process.** Multi-process scaling would need Presence/Redis.
- **Models:** the Blender bundles are 2.9 MB to download, before the first screen is drawn. On a 5 Mbit/s line the game is
  ready after about 10 s; a menu button pressed before that waits and then works.
- **Client bundle:** `rapier3d-compat` inlines its WASM (~4.3 MB raw, ~1.6 MB gzipped).
- **Browser tests share one GPU.** All test players render on the same GPU, so 7+ simultaneous
  pages slow each other down. That's a test-harness limit, not a game one.
