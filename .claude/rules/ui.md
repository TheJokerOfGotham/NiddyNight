---
paths:
  - "client/index.html"
  - "client/src/ui/**"
  - "client/src/input/**"
  - "client/src/main.ts"
  - "client/src/core/GameSession.ts"
  - "client/src/camera/FirstPersonLook.ts"
  - "client/src/player/GamepadInput.ts"
  - "client/src/player/KeyboardInput.ts"
  - "client/src/player/padLayouts.ts"
  - "client/public/fonts/**"
  - "client/public/tutorial/**"
---

# Working on UI files

These files make up, or directly drive, the game's UI.

## Before editing

1. Read `docs/DESIGN_SYSTEM.md`. It is the reference for tokens, components, layouts and input behaviour.
2. Read the existing implementation of the screen or component being changed: its markup in `client/index.html`, its rules in `client/src/ui/styles.css`, and its class in `client/src/ui/`.
3. Search for something that already does the job before creating a component, class or helper.

## While editing

- Colors, the font and margins come from the variables in `:root`. Sizes are in `rem`.
- Reuse `.screen`, `.page`, `.menu` / `.menu-item`, `.foot-btn`, `.icon-btn`, `.set-row`, `.bar`, `.ring` and `icon()`. No panels, borders or tabs.
- Write a word, not a sentence. Show a hint only while its key does something.
- Messages go through `Hud.flashNotice`, `Hud.feed`, `Hud.setPrompt` and the other existing surfaces; yes/no questions through `Confirm.ask`.
- New overlays with controls register a `NavLayer` with `MenuNav`.
- Key and button hints are `data-hint` spans (`hints.ts`) or built with `glyphs.ts` from `bindings`, never typed as literal key names for rebindable actions.
- Enter is the Ready key in a room: do not leave buttons browser-focused in in-room UI.
- Network-provided text is rendered with `textContent` or `renderRich`, never interpolated into `innerHTML`.
- `Hud` setters that run every frame must skip DOM writes when nothing changed.
- New animations must behave under `html.reduce-motion`.
- Change only the UI the task calls for. The inconsistencies listed in the design system are known; do not fix them in passing and do not copy them.

## Before finishing

- `npm run typecheck` and `npm run build`.
- `npm run test:browser-ui` for menu or HUD changes (needs client and server running, server with `TEST_HOOKS=1`); `npm run test:gamepad` for controller changes.
- Look at the result in the running game, and operate it with the keyboard alone as well as the mouse.
- If a token, shared component or convention changed, update `docs/DESIGN_SYSTEM.md` in the same change.
- Report anything that could not be verified.
