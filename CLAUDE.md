# NiddyNight

Multiplayer prop-hunt game. npm workspaces: `client/` (Vite + TypeScript + Three.js), `server/` (Colyseus), `shared/` (game logic and constants used by both). Setup, gameplay and architecture are in [README.md](README.md).

## Commands

```sh
npm run dev:server        # game server on :2567
npm run dev:client        # client on http://localhost:5173
npm run typecheck         # all workspaces + tests
npm run build             # all workspaces
npm test                  # unit tests
npm run test:browser-ui   # UI end to end: needs client + server running, server with TEST_HOOKS=1
```

Other suites (network, browser, performance) are listed in `package.json` and described in the README.

## UI/UX: mandatory

The current UI, "Moonlit lantern", is the permanent visual and implementation standard for this project.

**Read [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) before adding or changing anything a player sees**: menus, HUD, dialogs, hints, settings, styles. It has the tokens, components, layouts, input rules and known exceptions.

### Principles

- Indigo night glass, one amber accent, Cinzel for titles and Inter for everything else. Blue means Survivor, coral means Hunter.
- Every menu works with mouse, keyboard only, and controller only.
- Key and button hints follow the player's bindings and current input device.
- UI scales for full screen: size in `rem`.
- Destructive actions are confirmed, with the safe choice highlighted.

### Reuse before creating

1. Look for an existing component, class or `Hud` method that does the job: `client/index.html`, `client/src/ui/`, `client/src/ui/styles.css`.
2. Use the CSS variables in `:root` for colors, fonts and radii.
3. Use the existing message surfaces (`flashNotice`, `feed`, `setPrompt`, `Confirm`) instead of new toasts, alerts or native browser dialogs.
4. Create a new component only when nothing fits, built from the same tokens and patterns.

### Do not

- Reintroduce any part of the pre-revamp UI.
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
