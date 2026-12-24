# Testing

No test framework: each suite is a `tsx` script that prints `PASS` / `FAIL` lines and exits
non-zero on failure. What each suite asserts, in detail: [README › Automated](../README.md#automated).

## Running them

```sh
npm run test:all                    # everything, side by side: builds once, starts its own servers
npm run test:all -- --changed       # the unit suites, and the others your changes since master touch
npm run test:all -- net-dog ui      # suites whose name contains one of these; or a layer: unit, net, browser
npm run test:all -- net-lobby --repeat 10   # hunt a check that fails now and then
```

The runner is `tests/run-all.ts` (its header lists every option). It uses ports from 25999 up, so normal dev
servers can stay on. What each suite printed is in `test-artifacts/all/<suite>.log`.

A suite that fails is run once more with nothing next to it. If it passes then, it is listed under "Passed only
alone" and doesn't fail the run: that check depends on how busy the computer is, so make it sturdier (below).

The browser suites and the ones marked "external server" can also be run by hand against servers of your own.

## Layers

| Layer | Files | Needs | Speed |
|---|---|---|---|
| Unit | `tests/*-unit.ts`, `tests/map-validation.ts`, `tests/physics-sanity.ts` | nothing; `npm test` runs all | run freely |
| Network, self-hosted | `net-match`, `net-round`, `net-chaos`, `net-security`, `net-lobby`, `net-lag` | nothing; each starts its own server on its own port | slower |
| Network, external server | `net-integration` (`test:net`), `net-props`, `net-tractor`, `net-truck`, `net-dog`, `net-horse`, `net-cow`, `net-prop-variety` | a running server (`SERVER_URL`); tractor, truck, dog, horse, cow and prop-variety need `TEST_HOOKS=1` | slower |
| Browser | `tests/browser-*.ts` | server with `TEST_HOOKS=1`, client dev server, Playwright Chromium | slowest |
| Performance and screenshots | `perf-m7.ts`, `area-screenshots.ts` | client, usually a server | manual tools |

`npm test` is the runner with **only the unit layer**, and that is the only layer CI runs (with typecheck, the build and the docs check).

## What to run for a change

| You changed | Run at least |
|---|---|
| Movement or anything predicted | `test:physics`, `test:prop-physics`, `test:separation`, `test:solid`, `test:net-props` |
| Round rules | `test:round`, `test:net-round` |
| Match phases, roles, lobby | `test:match`, `test:net-match`, `test:net-lobby` |
| Props, catalogue | `test:props`, `test:prop-variety`, `test:net-props` |
| Map or placement | `test:map`, `test:placement`, `test:solid`; `test:browser-props` if collision inputs changed |
| Abilities, doors, lights | `test:chaos`, `test:net-chaos` |
| Head-jump | `test:headjump`, `test:net-lag`, `test:net-round` |
| Tractor | `test:tractor`, `test:solid`, `test:net-tractor` |
| Broken pickup | `test:truck`, `test:net-truck`; `test:tractor` if `TractorSystem` changed |
| Farm dog | `test:dog`, `test:solid`, `test:net-dog` |
| Horses | `test:horse`, `test:solid`, `test:net-horse` |
| Cows, milking, milk health | `test:cow`, `test:net-cow`; placement changes: `test:map`, `test:placement` |
| Schema, messages, visibility | `test:net-security` plus the feature's `net-*` suite |
| Voice, proximity | `test:social`, `test:net-lobby`, `test:browser-voice` |
| Menus, HUD | `test:browser-ui` |
| Bindings, saved settings | `test:settings`, `test:browser-ui` |
| Waiting for a sleeping server | `test:wake`, `test:browser-ui` |
| Controller | `test:gamepad`; `test:tractor` if driving changed |
| A person or an animal: its model or animation | `npm run preview:characters -- <dir> [sheet ...]` takes contact sheets (needs the client dev server); `/preview.html` on that server shows any of them in any state, live |
| A model, a bundle or the map's drawing | `test:models`, `test:characters` for a person, `test:map`; `test:rolling` for a rollable prop; `test:fit` to compare looks with collision |
| Rendering | `test:browser-visual`; `test:perf-m7` if it could cost frame time |
| Docs only | `node scripts/check-docs.mjs` |

Always also: `npm run typecheck` (it covers `tests/`).

## Running against servers

Default targets are `ws://localhost:2567` and `http://localhost:5173`. To leave your normal dev
servers alone, run a second pair and point the suites at them:

```sh
PORT=2568 TEST_HOOKS=1 npm run dev:server
VITE_SERVER_URL=ws://localhost:2568 npm run dev -w @niddynight/client -- --port 5174
SERVER_URL=ws://localhost:2568 CLIENT_URL=http://localhost:5174 npm run test:browser-ui
```

- Restart a test server after changing `server/` or `shared/` if it isn't in watch mode.
- Don't edit client files while a browser suite runs: Vite reloads the page under it.
- `GPU=0` uses SwiftShader instead of the real GPU (much slower); `GPU=intel` the integrated one of a two-GPU Windows laptop. `OUT=dir` moves screenshots.

- The self-hosted suites ignore `SERVER_URL` and start the server from source. `BUILT_SERVER=1`
  makes them start the built one (`server/dist`), which is up sooner; run `npm run build` first.
- `npm run test:net-round -- B F` runs only those sections.

## Writing tests

- Waiting and starting a server are in `tests/support/harness.ts`. Wait for the state you check, all of it
  (`waitFor`), instead of sleeping and then looking; the runner makes those waits more patient.
- What makes a check fail now and then, and what to do:
  - The farm dog bites people and stands in the way: `calmDog: true` when creating the room (`?dog=0` in a page).
  - Props lie differently every round: `layoutSeed: 7`, unless the layout is what you test.
  - A camera glides after a teleport: aim only once it is still (`atRest`).
  - Clock time measures the other suites too: judge cost by `cpuMs()` or a `median`.
  - One client's state doesn't tell what another has received yet: wait for the client you ask.
- A bot's network tick (`NetBot.tick`, `hold`) is 33 ms on average, paced by the clock, but a single one can
  be late: don't assume a fixed delay in frames.
- Rules go in a unit suite against the system class; only test over the network what depends on
  the network, and in a browser what needs rendering or real input.
- A unit suite named `*-unit.ts` is found by the runner. A network or browser suite goes in the list in `tests/run-all.ts`.
- Assert against `BALANCE` / shared constants instead of copying numbers.
- Don't weaken a test to make a change pass unless the behaviour was meant to change.

## Not covered automatically

- Balance and game feel.
- Real networks: NAT traversal and TURN (the voice suite uses host candidates on one machine).
- Browsers other than Chromium, and physical controllers (`test:gamepad` is a unit suite).
- Deployment.
- Frame-time budgets: measured by hand with the perf tools, not gated.
