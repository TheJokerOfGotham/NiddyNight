# Configuration

Names only. Never commit values of secrets; `.env` files are git-ignored.

## Server environment (`server/.env`, template: `server/.env.example`)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `PORT` | no | `2567` | WebSocket port |
| `HOST` | no | `0.0.0.0` | Bind address |
| `SIMULATED_LATENCY_MS` | no | `0` | Artificial latency, development only |
| `TEST_HOOKS` | no | unset | `1` enables teleport, hunter preference and short timings. **Never in production** |
| `VOICE_STUN_URLS` | no | a public Google STUN server | Comma-separated; `none` disables |
| `TURN_URLS` | no | unset | TURN relay URLs for voice |
| `TURN_SHARED_SECRET` | with `TURN_URLS`, or the pair below | unset | **Secret.** coturn shared secret; per-player credentials are minted from it |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | alternative to the above | unset | **Secret.** Static TURN credentials |
| `TURN_TTL` | no | `3600` | Lifetime in seconds of minted credentials |

Read in `server/src/config.ts` and `server/src/voiceIce.ts`.

## Client build-time (`client/.env`, template: `client/.env.example`)

`VITE_*` values are baked into the public JavaScript bundle, so they must not hold secrets.

| Variable | Default | Purpose |
|---|---|---|
| `VITE_SERVER_URL` | `ws(s)://<page hostname>:2567` | Game server URL |
| `VITE_ICE_SERVERS` | unset | Extra ICE servers as a JSON array. Prefer the server's `TURN_*` settings |

## URL flags

| Flag | Works | Effect |
|---|---|---|
| `?room=CODE` | always | Pre-fills the join code |
| `?voice=0` | always | Voice off in this browser |
| `?ice=none` | always | Host ICE candidates only |
| `?debug=1` | always (implicit in dev) | Exposes `window.__niddy` |
| `?hunter=1`, `?fast=1`, `?thunder=N`, `?dog=0` | debug + a `TEST_HOOKS=1` server | Test setup |
| `?lineup=skip` | debug | Skips the character lineup. The server still considers the player in the lineup, so warm-up-only actions such as the tractor are refused |

## Browser storage

Keys are part of players' saved settings; renaming one silently resets it for everyone.

| Key | Owner |
|---|---|
| `niddynight.name` | `client/src/ui/Lobby.ts` |
| `niddynight.ui` | `client/src/ui/uiSettings.ts` |
| `niddynight.keys`, `niddynight.padmap` | `client/src/input/bindings.ts` |
| `niddynight.pad`, `niddynight.padLayouts` | `client/src/player/GamepadInput.ts` |
| `niddynight.quality` | `client/src/core/quality.ts` |
| `niddynight.debug.colliders` (F4 playtest view) | `client/src/core/GameSession.ts` |
| `niddynight.audio`, `niddynight.volume` (older, read for migration) | `client/src/fx/Effects.ts` |
| `niddynight.tutorial` | `client/src/ui/Tutorial.ts` |

## Other configuration

- Gameplay tunables and feature switches: `shared/src/constants/balance.ts` (for example `BALANCE.melee.canHitHumanSurvivors`).
- Graphics presets: `client/src/core/quality.ts`.
- Test-only environment variables (`SERVER_URL`, `CLIENT_URL`, `OUT`, `GPU`, per-suite ports): see [TESTING.md](TESTING.md).
