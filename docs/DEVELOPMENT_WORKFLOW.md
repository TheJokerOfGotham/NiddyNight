# Development workflow

## Setup and daily commands

Node 20+, npm workspaces. From the repository root:

| Task | Command |
|---|---|
| Install | `npm install` |
| Server, watch mode, `:2567` | `npm run dev:server` |
| Client, `:5173` | `npm run dev:client` |
| Typecheck all workspaces and tests | `npm run typecheck` |
| Unit tests | `npm test` |
| Production build | `npm run build` |
| Run the built server | `npm run start:server` |
| Preview the built client, `:4173` | `npm run preview -w @niddynight/client` |
| Regenerate the two `.glb` assets | `npm run assets` |
| Re-measure the sounds after adding or changing one (needs ffmpeg) | `npm run audio:levels` |
| Check documentation links and paths | `node scripts/check-docs.mjs` |
| Browser tests, once per machine | `npx playwright install chromium` |

There is no linter or formatter configured. Match the surrounding code; `tsconfig.base.json` sets
strict TypeScript. Imports between TypeScript files use `.js` extensions.

`@niddynight/shared` resolves to its sources under the `source` condition (Vite, and `tsx
--conditions=source`) and to `shared/dist` otherwise. If something sees stale shared code, run
`npm run build -w @niddynight/shared`.

## Branches, commits, pull requests

As practised in this repository's history:

- `master` is the main branch. Work happens on a short topic branch (`faster-rolling`,
  `human-hits-voice-turn`) and lands through a GitHub pull request.
- Commit subjects are a plain sentence naming the player-visible or technical change.
- Start from an up-to-date `master`: `git checkout master && git pull --ff-only`.

## Working in parallel

- One agent or developer per working directory. A second concurrent task gets its own branch in
  its own worktree: `git worktree add ../NiddyNight-<task> -b <task> master`.
- Worktrees share ports: give a second dev server its own `PORT`, and point its client and tests
  at it (`VITE_SERVER_URL`, `SERVER_URL`, `CLIENT_URL`).
- Run `git status` first. Uncommitted changes you didn't make belong to someone; leave them.
- `GameSession.ts`, `NiddyRoom.ts`, `balance.ts`, `README.md` and `docs/INDEX.md` are the likeliest
  conflict points. Keep edits to them small, and resolve doc conflicts by checking the source.

## Before opening a pull request

1. `npm run typecheck`, `npm test`, `npm run build`.
2. The network and browser suites for the area ([TESTING.md](TESTING.md)). CI doesn't run these.
3. Read your own diff for unrelated changes.
4. Docs updated where the change affects them ([INDEX › Keeping this up to date](INDEX.md#keeping-this-up-to-date)).
5. In the description, say what was verified and what wasn't.

## CI

`.github/workflows/ci.yml` runs on every pull request and on pushes to `master`: docs check,
typecheck, unit tests, build. It reports a status; blocking a merge or a deploy on it is a GitHub
branch-protection or hosting setting, not something the workflow does.

## Deployment

What the repository itself establishes: `npm run build` produces `server/dist/` (a Node process,
started with `npm run start:server`) and `client/dist/` (static files). The server does not serve
the client, so they are hosted as two pieces, and the client build needs `VITE_SERVER_URL` set to
the public `wss://` URL unless it shares a host with the server on port 2567. Server settings come
from the environment ([CONFIGURATION.md](CONFIGURATION.md)).

The project is hosted on Render and `master` is what deploys, so **treat a merge to `master` as a
release**. The Render service definitions, build settings, monitoring and rollback procedure are
configured outside this repository and are **not documented here**; ask a maintainer.

The server runs on Render's free plan: after 15 minutes without traffic it is stopped, and the next visitor
waits about a minute for it ([TROUBLESHOOTING.md](TROUBLESHOOTING.md)).

Operational constraints: rooms are in memory, so a server restart or deploy ends running games,
and only one server process is supported.
