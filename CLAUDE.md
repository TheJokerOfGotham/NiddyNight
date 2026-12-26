# NiddyNight

Multiplayer prop-hunt game. npm workspaces: `client/` (Vite + TypeScript + Three.js), `server/` (Colyseus), `shared/` (game logic and constants used by both). Setup, gameplay and architecture are in [README.md](README.md).

## Commands

```sh
npm run dev:server        # game server on :2567
npm run dev:client        # client on http://localhost:5173
npm run typecheck         # all workspaces + tests
npm run build             # all workspaces
npm test                  # unit tests
npm run test:all          # every suite side by side, needs nothing running; -- --changed for what you touched
npm run test:browser-ui   # UI end to end: needs client + server running, server with TEST_HOOKS=1
```

Other suites (network, browser, performance) are listed in `package.json` and described in the README.

## Finding your way

Load context progressively; don't read all of `docs/` or explore the whole repository.

1. This file, plus the rules in `.claude/rules/` that load for the files you touch (`ui`, `shared`, `server`, `tests`).
2. [docs/INDEX.md](docs/INDEX.md): look up your task to get the one or two documents and the source files to read.
3. Read the actual implementation and its consumers before changing anything.

Source code is the truth for current behaviour and tests for expected behaviour. Docs are for navigation and intent; when they disagree with the code, check, then fix the doc or report it. `docs/*-plan.md` files are historical plans, not descriptions of the current game.

## Architectural invariants

Detail and reasons: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#invariants).

- The server is authoritative; clients send input and intent, and every client message is validated.
- Client and server run the same `stepMovement()` from `shared/`. A new `MoveState` field must go through the whole loop ([docs/DATA_FLOW.md](docs/DATA_FLOW.md#adding-predicted-movement-state)).
- Information a role must not know is never sent to it. Disguised players and decoys stay indistinguishable.
- Trig-derived collision values go through `quantize()`.
- Secrets stay out of the repository, docs and `VITE_*` variables. `TEST_HOOKS` is never enabled in production.

## UI/UX: mandatory

The current minimal UI (plain words over the scene) is the permanent visual and implementation standard for this project.

**Read [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) before adding or changing anything a player sees**: menus, HUD, dialogs, hints, settings, styles. It has the tokens, components, layouts, input rules and known exceptions.

### Principles

- White text, hand-cut titles and menus (Londrina Solid) with plain small text (Barlow Semi Condensed), set from the left edge, straight on the scene: no panels, borders or tabs. One amber accent. Blue means Survivor, coral means Hunter.
- Say as little as possible: a key and a verb, an icon or a bar, shown only when it applies. No explaining sentences; How to play is the one place that explains, opened from the title screen or the pause menu, never by itself.
- Every menu works with mouse, keyboard only, and controller only.
- Key and button hints follow the player's bindings and current input device.
- UI scales for full screen: size in `rem`.
- Destructive actions are confirmed, with the safe choice highlighted.

### Reuse before creating

1. Look for an existing component, class or `Hud` method that does the job: `client/index.html`, `client/src/ui/`, `client/src/ui/styles.css`.
2. Use the CSS variables in `:root` for colors, the font and margins.
3. Use the existing message surfaces (`flashNotice`, `feed`, `setPrompt`, `Confirm`) instead of new toasts, alerts or native browser dialogs.
4. Create a new component only when nothing fits, built from the same tokens and patterns.

### Do not

- Reintroduce any part of an earlier UI (glass panels, cards, tabs, Cinzel titles, prompt bars, descriptions).
- Restyle, rearrange or "modernise" existing UI as part of an unrelated task.
- Add a UI framework, CSS framework, font or icon library without being asked to.
- Hard-code a rebindable key in text or in an event handler; go through `client/src/input/bindings.ts`.
- Add an overlay with controls that is not registered with `MenuNav`.
- Put player names or other network text into `innerHTML`.

## Preserving functionality

- A visual change must not change behaviour. Keep existing actions, key bindings, controller support, pointer-lock and Esc handling, and saved `niddynight.*` settings working.
- Element ids in `client/index.html` are used by the TypeScript code and by `tests/browser-*.ts`. Search for usages before renaming or removing one.
- Do not edit or weaken a test to make a UI change pass unless the tested behaviour was meant to change.

## Scope and code quality

- Keep the diff to the task. Report unrelated problems instead of fixing them in the same change. Several people and agents work on this repository at once.
- Match the surrounding code: strict TypeScript, ES modules with `.js` import extensions, vanilla DOM, small classes per UI area, comments that explain why.
- Gameplay rules and balance numbers belong in `shared/`; the server is authoritative. UI code displays state and sends intent.

## Validating a UI change

1. `npm run typecheck` and `npm run build` pass.
2. Run the relevant tests (at least `npm run test:browser-ui` for menu or HUD changes; `npm run test:gamepad` for controller changes).
3. Run the game and look at the changed screen in full screen and in a smaller window.
4. Operate it with the mouse and with the keyboard alone; with a controller if one is available.
5. State what was verified and what was not. Do not report a UI change as working if it was never run.

If a change adds or alters a token, shared component or UI convention, update `docs/DESIGN_SYSTEM.md` in the same change.

## Working with other people and agents

- Check `git status` first. Never discard or overwrite changes you didn't make; no destructive Git operations without being asked.
- Concurrent tasks get their own branch and worktree. Don't assume someone else's branch is merged.
- `master` deploys. Work on a branch and land it through a pull request. Procedures: [docs/DEVELOPMENT_WORKFLOW.md](docs/DEVELOPMENT_WORKFLOW.md).

## Before and after a substantial change

- Before: find the existing implementation and reusable code ([docs/COMPONENTS.md](docs/COMPONENTS.md)), its consumers, the invariants it touches and the tests that cover it.
- After: `npm run typecheck`, the suites for the area ([docs/TESTING.md](docs/TESTING.md)), and a read of your own diff for unrelated changes.

## Documentation maintenance: mandatory

A change that alters something the docs state is not finished until the docs say the new thing, in the same task.

- Use [docs/INDEX.md › Keeping this up to date](docs/INDEX.md#keeping-this-up-to-date) to find what to review. Make targeted edits; link instead of duplicating.
- Don't delete, merge, rename, move or wholesale rewrite existing documents or rules without being asked. Propose it instead.
- After editing docs or moving files, run `node scripts/check-docs.mjs`.
- End the task with a short **Documentation** note: what you updated, what you reviewed and left unchanged, anything still pending. If nothing needed updating, say why.

## Project skills

When you use a skill in this project, it must be installed both here (`.claude/skills/`) and globally (`~/.claude/skills/`), and recorded in `skills-lock.json` where supported, so collaborators can restore it.

- Skills with no installable source (built-in, plugin, synced) are exempt.
- Install only what is missing, and **ask first**: name the skill, its source and both scopes, and wait for an explicit yes. Using a skill is not approval.
- Vet the source before asking: publisher, install count, repository stars, the security audits on skills.sh, and its `SKILL.md` and scripts.
- No `-y`/`--yes`, `--all` or `--bypass-audit`. If the installer needs an interactive answer you can't give, hand the user the command.

```sh
npx skills add <source> --skill <name> -a claude-code --copy      # project; writes skills-lock.json
npx skills add <source> --skill <name> -a claude-code --copy -g   # global
npx skills install -a claude-code --copy                          # restore from skills-lock.json
```

Always pass `--copy`: without it, restore replaces `.claude/skills/<name>` with a link into `.agents/`, which is not committed.

Commit `skills-lock.json` with the skill's folder in `.claude/skills/`; don't commit `.agents/`, where restore keeps its own copy. A clone therefore has the skills already. Restore only if one is missing or damaged, and commit or stash first: it overwrites local edits to locked skills. If a skill can't be recorded, say so and note its source rather than editing the lockfile by hand.
