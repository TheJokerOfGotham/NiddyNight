# Client/server protocol

There is no REST API. Clients talk to the server over Colyseus 0.18 (WebSocket). Names and payload
types are defined in `shared/src/protocols/messages.ts`; that file is the source of truth.

## Joining

| Operation | How |
|---|---|
| Create a room | Colyseus create of `ROOM_NAME` (`niddy_room`); the room id is the 5-character code |
| Join | Colyseus `joinById(code)`; rooms are private (not listed), max `MAX_PLAYERS` |
| Options | `JoinOptions`: `name`, plus test-only options that are ignored unless the server has `TEST_HOOKS=1` |

There are no accounts or authentication. Knowing the code is what grants entry.

## Client → server (`ClientMessage`)

| Message | Payload | Accepted when | Validation |
|---|---|---|---|
| `input` | batched input frames, optional transform target, or analog throttle and steering while driving | always; buttons filtered by `allowedButtons` | `parseInputMessage`; repeated malformed input disconnects |
| `ready` | boolean | lobby, countdown | needs a role pick |
| `pick_role` | `"survivor"` \| `"hunter"` | lobby rules in `MatchSystem.pickRole` | `isRolePick`; hunter slot is exclusive |
| `lineup` | boolean | lobby, countdown | leaving the lineup needs a role pick |
| `rename` | string (your new name) | lobby, countdown; ignored otherwise | `sanitizePlayerName`; an empty name changes nothing |
| `voice_mic` | `MicState` | always | `isMicState` |
| `voice_signal` | `VoiceSignalOut` | only between peers allowed right now | `parseVoiceSignal`; sender id stamped by the server |
| `voice_mode` | boolean (Global Voice) | cooldown per player | boolean check |
| `probe_reply` | number (the id of a `probe`) | always | must be a probe still unanswered; anything else is ignored |
| `short_timers`, `time_limit`, `team_map` | boolean (room switches: short timers, round time limit, teammates on the minimap) | lobby, countdown (else notice `setting_locked`); cooldown per player (`setting_cooldown`) | boolean check; event `room_setting` with `setting` and `on` |
| `test_teleport` | `[x, y, z]` | handler exists only with `TEST_HOOKS=1` | finite numbers |

The room also caps messages per second per client (`maxMessagesPerSecond`), and the transport caps
message size (`server/src/index.ts`, sized for a WebRTC SDP).

## Server → client (`ServerMessage`)

| Message | Payload | Recipients |
|---|---|---|
| `notice` | `NoticeMessage` (a refusal code) | the requester |
| `attack` | `AttackMessage` | clients that can see or hear the swing |
| `hurt` | `HurtMessage` (`by: "dog"` for a bite) | the survivor who was hit |
| `hit` | `HitMessage` (`target`, `damage`, `health`, `max`: the disguise's pool for a copy or decoy, human health in human form) | the hunter, per survivor or decoy their swing or slam hit |
| `event` | `RoundEventMessage` | per `kind`; recipients are documented on each kind in `messages.ts` |
| `scan` | `ScanResultMessage` | the hunter |
| `skill_check` | `SkillCheckMessage` | the survivor doing the check |
| `voice_peers` | `string[]` of session ids | each client, its own list, when it changes |
| `voice_signal` | `VoiceSignalIn` | the addressed, permitted peer |
| `voice_config` | `VoiceConfigMessage` (ICE servers) | each client, on join and reconnect |
| `dread` | number (proximity level) | that survivor only |
| `probe` | number (an id to send back) | the hunter and every survivor, each on their own, every 0.5 s during a round |

## Synchronised state

Schema: `server/src/schemas/RoomState.ts` (`NiddyRoomState`). `bodies`, `teams`, `entities`, `dogs`, `horses` and `cows` are
filtered per client; everything else is public to the room. Who receives what, and why:
[network security audit](milestone-7-network-security.md). Client-side shapes: the `Net*` types in
`shared/src/types/player.ts`.
