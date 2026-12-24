# Network security audit (Milestone 7, Phase 1)

First written for Milestone 7; last checked against the code on 2026-12-17 (through the drivable
tractor). Update it in the same change as anything that alters what a client receives.

What each client is sent, and why. This is enforced on the server: every client has its own
Colyseus `StateView`, and anything outside it is **never encoded** for that client. It is not
hidden by the UI. Verified by `npm run test:net-security`, which records the state every
client decodes after every patch, and by role-aware checks in the other network suites.

## Synchronised state

| Part | Who receives it | Contents |
|---|---|---|
| Room fields | everyone | tick, phase, phase timer, round number, result, winner, escaped / captured / objective counts, round seconds, gates powered, any gate open, prop layout seed, Global Voice on/off |
| Tractor fields | everyone | the driver's session id, and position and heading **while parked only**. While driven the pose stays where the driver got on; the live position is the driver's body, which is filtered |
| Pickup fields | everyone | the same as the tractor's, plus whether its engine is dead |
| `objectives[]`, `gates[]` | everyone | progress, done, busy (deliberately public: working a station is a risk) |
| `prisons[]` | everyone | how many captives each holds |
| `doors[]`, `lights[]`, `devices[]` | everyone | open; on and flicker-until; last fired tick (arming is never synced) |
| `props[]` (originals) | everyone | resting pose (x, y, z, yaw) and prop flags (cupboard doors open). **No owner.** |
| `players` (public) | everyone | name, colour, connected, role, alive, ready, spawn counter, `publicStatus` (none / in_play / captured / escaped / eliminated / spectator; never "downed"), hunts this session, lobby role pick, microphone state, in-lineup flag |
| `bodies` (gated, key = session id) | see the rules below | position, velocity, look, facing, tilt, movement state (skill, stun, stamina, pose, roll, jump, steering), downed, driving, riding a horse, milking a cow or drinking, prop id, prop flags, sprinting, input ack, scan tick |
| `teams` (gated, key = session id) | see the rules below | health, disguise health, exact status, captures, action and progress, protection, ability cooldown, decoys left, carrying, tractor ride used, tractor fuel |
| `entities` (gated, random keys) | see the rules below | type, position, facing, tilt, prop flags. Copies of disguised survivors and decoys **in one identical format**. Random keys, re-rolled on every transform, never session ids. |
| `dogs` (gated, one entry) | everyone, except that during a round the hunter (and a spectator watching them) gets it only within 40 m (`BALANCE.dog.earshot`) or with a clear line of sight, kept 1 s | the farm dog's position, heading, mode, bark and bite counters. Never whom it is after |
| `horses` (gated, two entries) | as `dogs`, with `BALANCE.horse.earshot` | each horse's position, heading, mode and neigh counter |
| `cows` (gated, five entries) | in the lobby everyone; during a round only players (and whoever a spectator watches) within `BALANCE.cow.earshot`. Survivors too: a restless cow means the hunter is beside it | each cow's mode and moo counter. Never who is milking it: that is on the milker's body |

### Visibility rules (`server/src/systems/VisibilitySystem.ts`)

**Outside a round** (lobby, countdown, results), everyone receives every body and every team
entry. There is nothing to hide: roles are being assigned or the round is over.

**During a round:**

| Viewer | Bodies | Teams | Entities |
|---|---|---|---|
| **Hunter** | own; survivors **only in human form and only when potentially visible** (a tractor driver also within 40 m, `ENGINE_EARSHOT`, and the pickup's driver within 120 m, `BALANCE.truck.earshot`: the engine is heard) | own only | copies and decoys **only when potentially visible** |
| **Survivor** (active, downed or caged) | own, every teammate; the hunter only when potentially visible from them | own, every teammate | decoys only (teammates are drawn from their bodies) |
| **Survivor out of play** (escaped / eliminated) | as above; the hunter when potentially visible from any living teammate | own, every teammate | decoys |
| **Spectator** (joined mid-round) | own, the hunter, and what the hunter would be sent | own only | what the hunter would be sent |

**Potentially visible** means either:
- within 10 m; or
- a line of sight from the observer's eye to the target's middle, top, bottom or side edges;
  or from one of four "anticipation" points 1.2 m around the eye (only points the eye can
  reach without crossing a wall) to its middle, top or bottom.

Visibility is kept for 1 s after line of sight is lost, and re-evaluated every 10 ticks per
observer/target pair (staggered). Walls, closed doors and ordinary props block line of sight.
Copies and decoys follow exactly the same rule, so their arrival and departure look the same.

## Messages

| Message | Direction | Recipients | Contents |
|---|---|---|---|
| `input` | client → server | | input frames: seq, buttons, view yaw/pitch, optional transform target |
| `ready` | client → server | | lobby ready flag |
| `probe_reply` | client → server | | the number of a probe still unanswered; a late answer can only claim up to `BALANCE.melee.maxPingTicks` of rewind for a swing, `BALANCE.headJump.maxPingTicks` for a head-jump |
| `pick_role` | client → server | | lobby role choice |
| `lineup` | client → server | | back to the lineup / onto the farm |
| `voice_mic` | client → server | | own microphone state (becomes public) |
| `voice_mode` | client → server | | Global Voice on/off, with a per-player cooldown |
| `voice_signal` | client → server | | WebRTC offer / answer / ICE / bye for one peer |
| `test_teleport` | client → server | | only on a `TEST_HOOKS=1` server; otherwise the client is disconnected |
| `notice` | server → client | the requester | why their request was refused (code, input seq) |
| `attack` | server → client | the hunter; clients that receive the hunter's body; anyone within 25 m (audible). Everyone outside a round. | `{by, impact}`: identical for a wall, an ordinary prop, a decoy or a survivor |
| `hurt` | server → client | the struck survivor | damage, new human and disguise health, whether the disguise broke, the position of the hunter, or of the farm dog (`by: "dog"`), for the blow's direction |
| `hit` | server → client | the hunter, for each survivor or decoy their own swing or slam hit | `{target, damage, health, max}`. `target` is a key the hunter is already being sent: the anonymous entity key (copy or decoy alike), or the session id in human form. For a copy or decoy the numbers are the disguise's pool (`max` follows from the visible prop), identical hit for hit; a decoy starts as worn as its owner's disguise, so a worn pool proves nothing. The hit that empties it does show which it was: a survivor turns human (named by session id, `health: 0`), a decoy is destroyed (named by the entity key it had). A broken disguise with no room to turn back reports no further hits. In human form both numbers are human health as if the survivor had drunk no milk (`seenByHunter`). Nothing for a wall or an ordinary prop |
| `scan` | server → client | the hunter | `{count, quadrants}`: no ids, positions or distances |
| `skill_check` | server → client | the survivor doing the check | machine index and the needle's timing window |
| `voice_peers` | server → client | each client, its own list | session ids it may have a voice connection with |
| `voice_signal` | server → client | the addressed peer, only if the pair is allowed (`bye` always) | the relayed signal, sender stamped by the server. ICE candidates can contain IP addresses |
| `voice_config` | server → client | each client, on join and reconnect | STUN / TURN servers, with that player's TURN credentials if configured |
| `dread` | server → client | that survivor only | coarse hunter-proximity level from straight-line distance |
| `probe` | server → client | the hunter and every survivor, during a round | a number to send back, so the server can measure their ping (`PingMeter`). A counter of that client's own probes, at the same pace whatever their role, disguise or status, so it tells them nothing; nobody is told another player's ping |
| `event` | server → client | per kind, see below | |

| Event | Recipients |
|---|---|
| `captured`, `rescued`, `eliminated`, `escaped` (with `who`) | everyone (public outcomes; the cage and the gate are visible) |
| `objective_done`, `escape_open`, `hunter_released`, `thunder` | everyone |
| `downed`, `got_up` | survivors only (never the hunter or a spectator) |
| `picked_up`, `put_down`, `wriggled_free`, `jump_rescue` (with `who`) | everyone |
| `gates_powered` | everyone |
| `machine_fail` | everyone: which machine banged, never who |
| `skill_ok`, `skill_miss` | the survivor who did the check |
| `stunned`, `head_bonk` | everyone, **with the hunter's head position** (for positional sound), never who jumped |
| `birds`, `cupboard` | with the prop's position. From an original: everyone. From a copy or a decoy during a round: survivors, and clients already being sent that entity |
| `tractor_on`, `tractor_off` | everyone, with `who` and the tractor's position |
| `truck_on`, `truck_off` | everyone, with `who` and the pickup's position (where it was, or now is, parked) |
| `dog_chase`, `dog_lost` | only the survivor the dog picked / gave up on |
| `horse_threw` (with `who`) | the one thrown, and clients already being sent their body |
| `hay` (`at`) | everyone within `BALANCE.cow.feedHearRadius`; never who |
| `voice_mode` | everyone, with `who` |
| `scanned` | each survivor individually, with `detected` about themselves only |
| `decoy_found` (with where it stood) | the hunter who destroyed it and the decoy's owner |
| `decoy_gone`, `rigged` | the owner / the rigger |

## Fields deliberately excluded or moved

- **`props[].owner`** is removed. Nobody is told which original a player copies; teammates work
  it out from the bodies they receive.
- **The separate `decoys` map** (M6) is merged into anonymous `entities`. No owner, no
  decoy/copy flag, random keys.
- **A survivor's `health`, exact `status` (downed), `action`, cooldowns and decoy count** are
  team-only. The one exception is the `hit` message: what the pool the hunter just hit has left (a disguise's, or human health in human form).
- **A disguised survivor's position and prop id** are never sent to the hunter or to a
  spectator; only anonymous entities are, and only when potentially visible.
- **The hunter's body** is not sent to survivors who couldn't see the hunter. (A head-jump event
  does carry the hunter's position at that moment.)
- **Distraction arming** stays server-side; only the moment a device fires is public.

## What tests verify

- **`net-security`**:
  - the full decoded history of a six-player round, then a late spectator;
  - zero hunter patches with a survivor's team entry or a disguised body;
  - no "downed" in public state; no owner on props;
  - one entity format with random keys; re-keying on transform;
  - survivors never receive teammates' copies;
  - culling (a cellar hider is withheld until visible);
  - private messages and team-only events;
  - spectator rules and world sync;
  - reconnection while disguised, during objective work, after door and light changes, and
    while captured;
  - a driven tractor's position (withheld from a far hunter, sent to one close by), and the pickup's
    (the same with its longer earshot);
  - cupboard and birdhouse events from a copy (withheld from an out-of-sight hunter), and from
    an original (public).
- **`net-match`, `net-round`, `net-chaos`:** role-aware assertions (survivors see health and
  "downed"; the hunter never does; swing broadcasts only reach those who can see or hear).
- **`browser-chaos`:**
  - the hunter's renderer draws the survivor's copy and their decoy as two anonymous entities,
    with no copy tied to a player id;
  - across the farm, out of sight, the hunter receives neither.

## Remaining attack surfaces (known, accepted)

1. **Diffing against the map.** The map, and so every original prop's position, ships with the
   client. A cheat can flag any received entity that isn't an original, so a copy or decoy that
   is **potentially visible** is identifiable as "not an original" (it can't tell which of the
   two it is). This is the same information a careful player has from memory. Culling limits it
   to what could be seen anyway.
2. **The anticipation margin.** Entities and bodies can arrive up to about 1.2 m around a corner
   (or 1 s after leaving sight) before they could actually be seen. This is a deliberate trade
   against visible pop-in.
3. **The 10 m radius.** Within it, everything is sent regardless of walls (sound range).
4. **Movement as information.** A moving prop is a player or a knocked decoy. That is visible on
   screen anyway, and the decoy exists to blur it.
5. **Objectives are public.** Busy flags, progress and done are public by design: working a
   station is a risk.
6. **Hurt direction.** `hurt` carries the hunter's position to the victim, who was just hit by
   them.
7. **Timing side channels.** Events like `captured` or `escaped` are public. Swing broadcasts
   arrive for nearby hunters even out of sight (audible within 25 m, intended).
8. **Out-of-game collusion** (voice chat between a spectator and a player) can't be prevented by
   the server. Spectators get hunter-level information, so collusion only helps the hunter
   marginally.
