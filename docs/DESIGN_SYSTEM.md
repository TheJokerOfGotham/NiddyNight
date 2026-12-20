# NiddyNight UI Design System

This document describes the UI **as it is implemented**. It is the reference for anyone, human or AI agent, adding or changing anything a player sees on top of the 3D scene: menus, HUD, dialogs, hints, settings.

How to read it:

- **Convention** = what the code does today. Follow it.
- **Recommendation** = guidance for new work that the code does not fully or formally enforce. Labelled as such.
- **Undocumented** = the code does not settle it. Do not invent a rule and present it as established; see [section 17](#17-undocumented-no-established-convention).
- Known deviations from the conventions are listed in [section 16](#16-known-inconsistencies-in-the-current-implementation). They are not precedents.

If this document and the code disagree, the code is right: fix this document in the same change.

## 1. Source of truth

The revamped "Moonlit lantern" UI (introduced in commit `1c141f3`) is the authoritative design reference.

- New features **must** follow the current UI design.
- The old, basic pre-revamp UI **must never** be reintroduced, in whole or in part, including by copying markup or CSS from history before `1c141f3`.
- Existing design tokens and reusable components **must** be preferred over new ones.
- New components **must** visually integrate with the current design.
- Existing UI **must not** be redesigned as a side effect of unrelated work. A visual redesign needs to be the explicit task.

## 2. Architecture

| Concern | Location |
|---|---|
| All DOM markup for every screen | `client/index.html` |
| All styles and design tokens (single stylesheet) | `client/src/ui/styles.css` |
| Typed element lookup `el(id)` | `client/src/ui/dom.ts` |
| HUD, pause/settings shell, lobby panel, results, spectate bar, notices | `client/src/ui/Hud.ts` (`Hud`) |
| Title screen logic | `client/src/ui/Lobby.ts` (`Lobby`) |
| Menu navigation for keyboard, controller, mouse; prompt bar | `client/src/ui/MenuNav.ts` (`MenuNav`, `NavLayer`) |
| Confirm dialog, on-screen keyboard | `client/src/ui/Dialogs.ts` (`Confirm`, `OnScreenKeyboard`) |
| Settings controls and rebinding | `client/src/ui/SettingsView.ts` (`SettingsView`) |
| Key / mouse / controller glyphs | `client/src/ui/glyphs.ts` |
| Interface and mouse preferences | `client/src/ui/uiSettings.ts` |
| Full-screen buttons | `client/src/ui/fullscreen.ts` |
| Health bars over targets the hunter hit | `client/src/ui/HitHealth.ts` (`HitHealth`) |
| Minimap (generated SVG) | `client/src/ui/Minimap.ts` (`Minimap`) |
| How to Play slideshow and its content | `client/src/ui/Tutorial.ts`, `client/src/ui/tutorialSlides.ts` |
| Character lineup (3D scene plus projected name tags) | `client/src/ui/LineupView.ts` (`LineupView`) |
| Key and controller bindings | `client/src/input/bindings.ts` (`bindings`) |
| Which input device is in use | `client/src/input/device.ts` (`inputDevice`) |
| What the HUD shows in each game state | `client/src/core/GameSession.ts` (calls `Hud` setters) |
| App wiring | `client/src/main.ts` |

**Stack.** Vanilla TypeScript and DOM, one plain CSS file, bundled by Vite. No UI framework, CSS framework, preprocessor, CSS modules or CSS-in-JS.

**Pattern.** Screens are declared statically in `index.html` and shown or hidden with the `hidden` attribute (`[hidden] { display: none !important; }`). TypeScript classes look elements up by id and update them. Only repeated or data-driven elements (roster rows, feed lines, glyphs, bind rows, minimap) are created in code.

## 3. Design philosophy

Name: **Moonlit lantern**. A farm at night: indigo glass surfaces, lantern-amber for whatever the player should notice or press, a carved serif for titles and big numbers.

The principles visible in the implementation:

1. **The game stays visible.** Surfaces are translucent and the 3D scene renders behind the title screen and every overlay. The HUD hugs the edges and keeps the centre clear.
2. **One accent.** Amber means primary action, focus, selection or "look here". Blue and coral are reserved for the Survivor and Hunter roles. Green, yellow and red are reserved for state.
3. **Every input is first class.** Every menu works with mouse, keyboard only and controller only, with the same highlight and the same back behaviour.
4. **Self-explanatory.** Hints name the player's actual key or button, drawn as a glyph, and change with the device in use and with rebinding. Menus show a prompt bar for what the buttons do.
5. **Made for full screen.** Sizing is in `rem` off a root size that follows the viewport and the player's Interface size setting.
6. **Destructive actions are hard to hit by accident.** Red styling, a confirm dialog, and the safe answer highlighted first.

## 4. Color

Tokens are declared in `:root` in `client/src/ui/styles.css`. Use the variable, not the value.

### Surfaces and lines

| Token | Value | Used for |
|---|---|---|
| `--bg` | `#070b18` | Page background (also `theme-color` in `index.html`) |
| `--ink-0` | `rgba(9, 13, 30, 0.9)` | Most opaque HUD fills: bar tracks, `#notice` |
| `--ink-1` | `rgba(14, 20, 44, 0.86)` | HUD boxes that must stay readable: `#round-info`, `#match-banner`, `#prompt`, `.ab`, `#spectate-bar` |
| `--ink-2` | `rgba(22, 30, 62, 0.78)` | Declared; no current usage |
| `--glass` | `linear-gradient(180deg, rgba(26, 34, 70, 0.86), rgba(12, 17, 38, 0.9))` | `.panel` background |
| `--glass-soft` | `rgba(10, 15, 34, 0.68)` | Lighter HUD cards: `.hud-card`, `#voice-hud`, feed lines, `.ln-code`, `.pause-room` |
| `--line` | `rgba(160, 180, 255, 0.14)` | Default 1px border and dividers |
| `--line-strong` | `rgba(180, 196, 255, 0.26)` | Hover borders, inputs, ability slots, bar tracks |

Secondary (non-token) fills for controls and rows inside a panel are tints of the same periwinkle: `rgba(160, 180, 255, x)` with x = `0.03`–`0.08` at rest and `0.15` on button hover. Recessed fields (inputs, bind slots, the on-screen keyboard field) use `rgba(5, 8, 22, 0.5–0.6)`.

### Text

| Token | Value | Used for |
|---|---|---|
| `--text` | `#ecefff` | Primary text |
| `--muted` | `#9aa4c8` | Secondary text, labels, eyebrows, descriptions |
| `--faint` | `#6c769c` | Placeholders, credits, empty slots |

The wordmark and large menu titles (`.logo`, `.ln-brand`, `.pt-room`) use the literal `#e3e8fb`; there is no token for it.

### Accent

| Token | Value | Used for |
|---|---|---|
| `--accent` | `#f4a640` | Focus ring, primary buttons, room codes, active tab underline, spinner |
| `--accent-hi` | `#ffc76e` | Top of the primary gradient, slider thumbs, emphasised amber text, tutorial marks |
| `--accent-ink` | `#1e1204` | Text on an amber fill |
| `--accent-glow` | `rgba(244, 166, 64, 0.35)` | Glow under primary buttons, input focus halo |
| `--moon` | `#c9d6ff` | The moon on the title screen |

### Roles and state

| Token | Value | Meaning |
|---|---|---|
| `--survivor` | `#7fc8ff` | Survivor role: cards, badge, chips, win title |
| `--hunter` | `#ff7a66` | Hunter role: cards, badge, chips, win title, low timer |
| `--ok` | `#7ee08a` | Ready, done, success, ability ready, escaped |
| `--warn` | `#f2c14d` | Waiting, degraded connection, muted mic |
| `--danger` | `#ef5a4c` | Errors, disconnected, destructive buttons, critical health |

Player identity colors are not UI tokens: they come from `PLAYER_COLORS` in `@niddynight/shared`.

Some gameplay readouts have their own literal palettes next to their rules (health gradients, stamina, disguise health, skill check, minimap, scan, crosshair, controller face buttons). When editing one of those, keep its existing values; do not treat them as general-purpose colors.

## 5. Typography

| Token | Stack | Loaded weights |
|---|---|---|
| `--font-ui` | `"Inter", system-ui, -apple-system, "Segoe UI", sans-serif` | Variable 100–900 |
| `--font-display` | `"Cinzel", Georgia, "Times New Roman", serif` | 700 only |

Fonts are self-hosted, Latin subsets, in `client/public/fonts/` and preloaded in `index.html`. Do not add a font or load one from a CDN.

**Display (Cinzel)** is for: the wordmark, `h2` headings, role names on role cards, room codes, the round timer, the lobby countdown, the results title, the pause title, the blindfold eyebrow, tutorial slide headings. **Inter** is for everything else, including all buttons and body text.

Hierarchy as implemented:

| Level | Font / size / weight / tracking | Reference |
|---|---|---|
| Wordmark | Display, `clamp(2.6rem, 5.2vw, 5.2rem)`, 700, `0.06em` | `.logo` |
| Countdown | Display, `3.2rem` | `#lp-countdown` |
| Outcome title | Display, `2.4rem`, `0.06em` | `#results-title` |
| Screen title | Display, `2.2rem`, `0.08em` | `.pt-room` |
| Room code (large) | Display, `1.35rem`–`1.7rem`, `0.2em`–`0.22em`, amber | `#pause-code`, `#lp-code` |
| Panel heading | Display, `1.5rem`, `0.04em` | `h2` |
| Body / menu label | UI, `1rem`; menu labels 700 | `body`, `.mi-label` |
| Button | UI, `0.95rem`, 600 | `button` |
| Dense UI / HUD text | UI, `0.8rem`–`0.92rem` | `#prompt`, `.set-row` |
| Secondary line | UI, `0.72rem`–`0.85rem`, `--muted` | `.mi-sub`, `.muted`, `.bind-desc` |
| Eyebrow / section label | UI, `0.68rem`–`0.72rem`, 700–800, uppercase, `0.12em`–`0.16em`, `--muted` | `.eyebrow`, `.field-label`, `.set-group h3`, `.stat-label` |

Numbers that change in place (ping, timers, health, cooldowns, stats, slider values) use `font-variant-numeric: tabular-nums`.

## 6. Spacing and sizing

**Root size.** Everything scales from:

```css
html { font-size: calc(clamp(13px, min(1.48vh, 0.9vw), 30px) * var(--ui-scale, 1)); }
```

`--ui-scale` is the Interface size setting (0.8–1.4). **Convention: size new UI in `rem`** so it follows both the viewport and that setting. `px` appears for hairlines (1–2px), aim-point graphics, and a few older-styled areas (see section 16).

**Spacing.** `--edge: 1rem` is the only spacing token: the inset of anything anchored to a screen edge. There is no formal spacing scale. The values in recurring use are:

| Context | Value |
|---|---|
| `.panel` padding / gap | `1.6rem` / `0.85rem` |
| `.title-panel` padding / gap | `1.3rem` / `0.9rem` |
| Settings tab page padding / gap | `1.1rem 1.2rem 1.2rem` / `0.9rem` |
| `.set-group` padding / gap | `0.8rem 0.9rem` / `0.55rem` |
| `.hud-card` padding | `0.6rem 0.8rem` |
| Button padding (default / small) | `0.6rem 1rem` / `0.3rem 0.65rem` |
| `.menu-item` padding | `0.7rem 1rem` |
| Gap in a menu list | `0.5rem` |
| Gap between icon/dot and label | `0.35rem`–`0.5rem` |

**Recommendation:** for a new element, copy the padding and gap of the closest existing element of the same kind.

## 7. Shape, borders, shadows

| Token | Value | Used for |
|---|---|---|
| `--r-sm` | `0.4rem` | Small buttons, list rows, bind slots, feed lines |
| `--r` | `0.7rem` | Buttons, inputs, HUD cards, menu items, groups inside a panel |
| `--r-lg` | `1.1rem` | `.panel` |
| `--shadow` | `0 1.2rem 3.5rem rgba(0, 0, 0, 0.55)` | Panel elevation |

- Pills (badges, prompt bar) use `999px`; bar tracks use `1rem`; dots are `50%`.
- Borders are `1px solid var(--line)`, or `var(--line-strong)` where more definition is needed.
- A `.panel` has three parts: `--glass` fill, `--line` border, and `--shadow` plus `inset 0 1px 0 rgba(255, 255, 255, 0.06)`. It also gets a fading amber hairline on its top edge from `.panel::before`. Using the class gives all of this.
- Glows (`0 0 ~1rem` of the relevant color) signal active state: ready ability, selected role card, status dots.
- `backdrop-filter: blur(3px)` is used only on modal scrims (`.dialog-overlay`, `#tutorial`).

## 8. Buttons

Defined in the "Controls" section of `styles.css`. Compose classes on a native `<button type="button">`.

| Variant | Markup | Use for |
|---|---|---|
| Default | `<button>` | Secondary actions |
| Primary | `class="primary"` | The main action of a screen or panel: Create private room, Resume, Ready, Enter the farm, Done, Next |
| Danger | `class="danger"` | Destructive or leaving actions: Leave, Leave room |
| Ghost | `class="small ghost"` | Low-emphasis inline actions: Copy, Copy invite link |
| Small | `class="small"` (combinable) | Compact actions in panels and HUD: Mic, How to Play, Reset, Mute |
| Menu item | `class="menu-item"` (+ `primary` / `danger`) with `<span class="mi-label">` and optional `<span class="mi-sub">` | Full-width entries in a vertical menu: title menu, pause menu |

States:

| State | Treatment |
|---|---|
| Hover | Lighter fill and `--line-strong` border; primary lightens its gradient; danger strengthens its red |
| Pressed | `transform: translateY(1px)` |
| Disabled | `opacity: 0.45`, default cursor |
| Highlighted / focused | 2px `--accent` outline, 2px offset, soft amber glow (`.nav-focus` and `:focus-visible` share one rule). Menu items also get an amber dot on their left |
| Transition | `120ms` for colors and shadow, `80ms` for transform |

Disabled primary actions say why in their label where possible ("Pick a role first", "Pick a role to get ready").

A button that carries a key hint has two children: `<span class="btn-glyph" aria-hidden="true"></span><span class="btn-label">…</span>` (see `#lp-ready`, `#ln-enter`). Update `.btn-label`, never the button's `textContent`, or the glyph is destroyed.

## 9. Form controls

| Control | Convention |
|---|---|
| Text input | Native `<input>`: recessed dark fill, `--line-strong` border, `--r`; focus = amber border + `0 0 0 3px var(--accent-glow)`. Labelled with `.field` + `.field-label`, or a `.sr-only` label |
| Slider | Native `<input type="range">` (styled globally) inside a `.set-row`, with a `.set-val` readout |
| Link in running text | `<a class="text-link" data-nav>`; `data-nav` makes it reachable with keyboard and controller |
| Choice, including on/off | Native `<select>` inside a `.set-row`. **There are no checkboxes or toggle switches in this UI**; on/off settings are two-option selects |
| Binding slot | `.bind-slot` button showing a glyph; `.listening` while capturing |

A settings row is always: label, control, optional value.

```html
<div class="set-row">
  <label for="ui-scale">Interface size</label>
  <input id="ui-scale" type="range" min="80" max="140" step="5" value="100" />
  <span id="ui-scale-val" class="set-val">100%</span>
</div>
```

Rows are grouped in `<section class="set-group">` (add `wide` when the group has the page to itself; put an `<h3>` inside for a group title). Explanatory text under a group is `<p class="set-foot">`.

## 10. Panels, cards, overlays, dialogs

| Component | Class / id | Notes |
|---|---|---|
| Panel | `.panel` | The one container for menu-level content. Flex column. Modifier classes set width and layout (`.title-panel`, `.ln-panel`, `.results-panel`, `.dialog`) |
| Full-screen overlay | `.overlay` | Fixed, scrollable, radial dark scrim, centres its `.panel` with `margin: auto` |
| Modal overlay | `.overlay.dialog-overlay` | Adds a blurred scrim above other UI |
| HUD card | `.hud-card` | Small absolute-positioned card with `--glass-soft`. Not a `.panel`: no heavy shadow, no amber hairline |
| Group inside a panel | `.set-group` | Faint tinted box with a `--line` border. Do not nest `.panel` in `.panel` |
| Stat tile | `.stat` with `.stat-label` / `.stat-value` | Results screen numbers |
| Status dot | `.dot-status` + `ok` / `warn` / `bad` | Connection state |
| Role card | `.role-card.survivor` / `.role-card.hunter` | Selected via `aria-pressed="true"`; unavailable via `.taken` |
| Spinner | `.spinner` | Indeterminate loading |

### Which message surface to use

These already exist. Do not build a new toast or alert component.

| Need | Use | Behaviour |
|---|---|---|
| Short feedback to the player's own action ("why that didn't work") | `Hud.flashNotice(text)` | Near the crosshair, 1.8 s |
| A dog bite: red edge and tooth marks toward the dog | `Hud.flashBite(angle)` | Full screen, under the HUD, fades in 0.7 s |
| Hunter: the health of a survivor they just hit | `Hud.hitHealth` (`HitHealth`) | Bar over the target with the damage, marker on the crosshair; 3 s after the last hit |
| Something that happened in the round | `Hud.feed(text)` | Top right, fades after 6 s, max 5 lines |
| What the player can do right here, right now | `Hud.setPrompt(text)` | Persistent, bottom centre |
| Match phase / lobby status | `Hud.setMatch(role, banner)` | Top centre under the role badge |
| Persistent in-round warning | `Hud.setAlert(text)` | Top centre, red |
| Where to go next | `Hud.setGuide(text, angle)` | Top centre, with a direction arrow |
| App-level failure banner | `Hud.setBanner(text)` | Fixed top centre, red |
| Form error on the title screen | `.error` paragraph (`#lobby-error`) | Inline, `role="alert"` |
| A yes / no question | `Confirm.ask(opts, onOk)` | Modal; safe answer highlighted first; Esc, B and a scrim click cancel. **Never use `window.confirm` / `alert` / `prompt`** |
| Text entry on a controller | `OnScreenKeyboard.open(input, mode, label)` | Modal |

### Stacking order (CSS `z-index`)

| Layer | z-index |
|---|---|
| `#lineup` | 10 |
| `#hud` while the lineup is open (so `#notice` shows) | 11 |
| `#pause` (menu and settings) | 15 |
| `#reconnect` | 20 |
| `#fade` | 25 |
| `#spectate-bar` | 30 |
| `#banner` | 32 |
| `#tutorial` | 35 |
| `.dialog-overlay` (`#confirm`) | 40 |
| `#osk` | 41 |
| `.nav-prompts` | 45 |

Inside the HUD, `#blind` is 2, the elements that must stay usable above the blindfold are 3, and `#results` is 4. Input priority is a **separate** number: the `z` of each `NavLayer` (see section 12).

## 11. Screen layouts

Screens do **not** share one layout. Match the pattern of the screen you are working on.

| Screen | Root | Layout |
|---|---|---|
| Title | `#lobby.overlay.title-screen` | Centred column: moon, wordmark, tagline, one narrow panel (`min(25rem, 100%)`) with a vertical menu; footer with server status and credits |
| Lineup | `#lineup` | Full-bleed 3D scene; brand top left and room code top right; role-picker panel docked bottom centre (`min(38rem, …)`); name tags projected over characters |
| Warm-up lobby | `#lobby-panel.panel` inside `#hud` | Side panel docked left, `min(22rem, 40vw)`, over live gameplay |
| In-match HUD | `#hud` | Edge-anchored (table below). `pointer-events: none` except interactive cards |
| Pause and settings | `#pause.overlay` | Two columns: `17rem` menu column (scrolls when it is taller than the window; the focused item is scrolled into view) + settings panel with tabs (Controls, Controller, Audio, Graphics, Interface). The same element serves Settings from the title screen with `.title-mode` |
| Results | `#results.overlay` in `#hud` | Centred panel, `min(34rem, 100%)`, centre-aligned: outcome, stat tiles, per-player outcomes |
| Spectating | `#spectate-bar` | Horizontal bar, bottom right |
| How to Play | `#tutorial.overlay` | Centred wide panel built around a 16:9 screenshot, with role tabs and dot pagination |
| Confirm / keyboard | `#confirm`, `#osk` | Centred modal |
| Reconnect | `#reconnect.overlay` | Centred panel with spinner, no actions |

HUD zones. Put new HUD information in the zone that already owns that kind of information:

| Zone | Owns |
|---|---|
| Top left | Room code, player roster (`.room-card`) |
| Top centre | Role, timer and objectives, banners, guidance, alerts (`.hud-top`, a stacking column) |
| Top right | Connection, then the event feed (`.net-card`, `#feed`) |
| Centre | Crosshair (white dot; amber ring = can copy; slashed red ring = taken) and things tied to aiming or a current action (cooldown, scan, progress, notice, skill check) |
| Bottom left | Voice and the player's own state: health, the milk's extra health (`#milk-health`, above it, hidden at 0), stamina, disguise health (`.hud-vitals`) |
| Bottom centre | Contextual prompt and minimap (`#prompt`, `#minimap`) |
| Bottom right | Abilities (`#abilities`); the spectate bar when spectating |

## 12. Interaction and input

These are functional requirements of the design. Breaking them breaks the UI even if it looks right.

**Menu navigation.** Any new menu, overlay or dialog with controls registers a `NavLayer` with the shared `MenuNav` (`nav.register({...})`). Examples: `Confirm` in `Dialogs.ts`, `Lobby.attachNav`, `Hud.attachNav`. The open layer with the highest `z` receives input. Current values: title 10, pause 20, on-screen keyboard 45, confirm 50, binding capture 60. How to Play is not a layer: it blocks `MenuNav` while open and handles its own keys.

| Action | Keyboard | Controller | Mouse |
|---|---|---|---|
| Move highlight | Arrows, Tab | D-pad, left stick | Hover |
| Select | Enter, Space | A | Click |
| Back | Esc | B | Back button, or scrim click on dialogs |
| Switch tabs | PgUp / PgDn | LB / RB | Click |
| Change a slider or select | Left / Right | D-pad left / right | Native |

- Navigable elements are `button`, `input`, `select` and `[data-nav]`. Use native controls and they work; `data-nav-skip` excludes one. A clickable `<div>` without `data-nav` is unreachable on a controller.
- The highlight is the class `nav-focus`, deliberately separate from browser focus. **Enter is the Ready key on the farm**, so a button left focused would fire on Enter as well. Do not add `.focus()` calls on buttons in in-room UI; use `nav.focus(el, source)`. `Hud` blurs buttons after clicks in the lobby panel, lineup and pause menu for this reason.
- Esc during play is owned by `GameSession` and pointer lock; the pause layer sets `escBack: false`.
- Layers can override the prompt bar's contents with `prompts()`; the default is Move / Select / Back.

**Key and button names.** Never write a rebindable key into UI text. Build the hint from the bindings and render it with `glyphs.ts`:

```ts
import { actionTok, renderRich } from "./glyphs.js";

// Correct: follows rebinding, and shows a controller button on a controller.
renderRich(node, `Press ${actionTok(inputDevice.current, "interact", "interact")} to open`);

// Wrong: stale after a rebind, and meaningless on a controller.
node.textContent = "Press E to open";
```

`Hud.setPrompt`, `Hud.feed` and `Hud.flashNotice` already render glyph tokens. Hints that stay on screen must refresh on device change and rebinding (see `Hud.setInputHints` and `bindings.version`). Keys that are fixed by design (Esc, left click, lineup 1/2, spectate 1–9, Start) may use `keyTok` / `mouseTok` / `padTok` directly.

**New bindable actions** are added to `KEY_ACTIONS` / `DEFAULT_KEYS` and, if applicable, `PAD_ACTIONS` / `DEFAULT_PAD` in `client/src/input/bindings.ts`; the settings tables are generated from them. Do not listen for a hard-coded `e.code` for a gameplay action. Existing default mappings are not to be changed as a side effect of other work.

**Persistence.** Player preferences live in `localStorage` under `niddynight.*` keys, read and written inside `try/catch` with validation and a default (see `uiSettings.ts`).

**Untrusted text.** Player names and anything else from the network are set with `textContent` or `renderRich`. Do not interpolate them into `innerHTML`.

**Per-frame updates.** `Hud` setters are called every frame and compare against a cached key or value before touching the DOM. New setters called from the frame loop must do the same.

## 13. Animation and motion

Motion is short and functional. CSS only, apart from per-frame values driven by game state.

| Effect | Timing | Reference |
|---|---|---|
| Control hover / color change | `120ms` | `button` |
| Press | `80ms` | `button:active` |
| Dialog entrance | `160ms ease-out`, fade + scale from 0.97 | `dialog-in` |
| Tutorial panel entrance | `180ms ease-out` | `tut-pop` |
| Notice entrance | `220ms ease-out` | `notice-pop` |
| Lineup ↔ farm fade to black | `0.35s ease` | `#fade` |
| Health bar change | `150ms ease-out` | `#health-fill` |
| Downed get-up fill (translucent `--danger` red over the health bar) | `250ms linear` | `#health-down` |
| Feed line lifetime | `6s` | `feedfade` |
| Spinner | `0.9s linear infinite` | `spin` |
| Attention loops | `0.5s`–`1.8s`, alternating or ease-in-out | `headjump-pulse`, `timer-low`, `listen`, `tut-pulse` |
| Ambient (title moon) | `6s ease-in-out infinite alternate` | `moon-breathe` |

**Reduced motion.** `html.reduce-motion` (from the Interface setting or the OS preference) collapses all CSS animation and transition durations. An animation whose *end state is invisible* must also be switched off explicitly under that class, as is done for `#feed div`; otherwise the element vanishes immediately.

## 14. Responsive behaviour

The primary target is a desktop browser in full screen. Scaling is handled first by the `rem` root size; media queries only fix specific layouts that run out of room.

| Query | What changes |
|---|---|
| `max-height: 760px` | Compact tutorial panel; tutorial key hints hidden |
| `max-height: 640px` | Tighter title and lineup; role card subtitles hidden; pause layout takes more height |
| `max-height: 520px` | Tighter `.panel` padding; smaller minimap |
| `max-width: 1000px` | Narrower pause menu column; settings aside stacks under the main column |
| `max-width: 720px` | Pause layout becomes one column; narrower room card; ping moves to the bottom; tutorial footer wraps |

Other conventions: panel widths are `min(<rem>, 100%)` or similar so they never overflow; overlays scroll; long names truncate with `overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0`. There is no touch or mobile layout.

## 15. Naming, do's and don'ts

**Naming (convention):**

- Classes and ids are lowercase kebab-case.
- Ids identify single elements that TypeScript looks up; classes carry reusable styling. Both are used as style hooks.
- Parts of a component share a short prefix: `lp-` lobby panel, `ln-` lineup, `tut-` How to Play, `mm-` minimap, `osk-` on-screen keyboard, `vh-` voice HUD, `sb-` spectate bar, `mi-` menu item, `sc-` skill check, `bind-` rebinding, `set-` settings rows, `np-` prompt bar.
- State is a modifier class (`active`, `selected`, `ready`, `done`, `away`, `is-ready`) or an ARIA attribute (`aria-pressed`). Check what the component you are editing already uses.
- `styles.css` is divided into sections by `/* ---- Section name */` banner comments. Add rules to the section they belong to.
- Ids are referenced by the browser tests in `tests/browser-*.ts`. Renaming or removing one is a breaking change.

**Do / don't:**

| Do | Don't |
|---|---|
| `color: var(--muted);` | `color: #9aa4c8;` or a new grey |
| `border-radius: var(--r);` | `border-radius: 10px;` on a new card |
| `padding: 0.6rem 0.8rem;` | `padding: 10px 13px;` (won't follow Interface size) |
| `<button class="small ghost">` | A new `.my-feature-btn` with its own fill, border and hover |
| `<div class="panel">` for a new menu panel | A hand-rolled box with a new gradient and shadow |
| `confirm.ask({...}, onOk)` | `if (window.confirm("Sure?"))` |
| `hud.flashNotice("Door is locked")` | A new absolutely positioned toast |
| `actionTok(device, "interact", "interact")` + `renderRich` | `"Press E"` |
| `nameEl.textContent = player.name` | ``row.innerHTML = `<b>${player.name}</b>` `` |
| `<select>` with On / Off for a boolean setting | A custom toggle switch |
| `--survivor` / `--hunter` for role-specific UI only | Blue or coral as decorative accents |
| Register a `NavLayer` for a new overlay | An overlay that only closes with a mouse click |
| Style in `styles.css` | Inline `style=""` for anything but runtime values (player color, progress, position) |

## 16. Known inconsistencies in the current implementation

Recorded so that agents do not mistake them for conventions or copy them. **Do not fix them as a side effect of unrelated work.** Fix one only when that is the task.

1. **Near-duplicate state colors.** Besides `--ok` (`#7ee08a`), greens include `#6ad07a`, `#6fdc85`, `#6fdc7e`, `#7dff8f`, `#8ff09c`. Besides `--hunter` / `--danger`, reds and corals include `#ff8a75`, `#ff8d80`, `#ff9d92`, `#ff9a7a`, `#ff5a4a`, `#ff4b3a`. New work uses the tokens.
2. **Accent glows are written out** as `rgba(244, 166, 64, x)` at many alphas instead of being derived from `--accent`.
3. **`px` sizing in some areas.** How to Play (most font sizes, paddings, radii), lineup name tags (`.ln-tag`) and the minimap counter (`.mm-count`) use `px`, so parts of them do not follow the Interface size setting, although the settings screen says it scales every menu and the HUD.
4. **Off-token radii** appear alongside the three radius tokens (for example `0.25rem` chips, `10px` / `7px` in How to Play, `8px` on name tags).
5. **Stacking and input priority disagree for the two dialogs.** CSS puts `#osk` (41) above `#confirm` (40), while `MenuNav` gives confirm (50) priority over the on-screen keyboard (45).
6. **Some text bypasses the glyph/binding system.** The mute notice in `GameSession` is the literal `"Sound off (M)"` even if Sound is rebound, and the "Always" help text on the Controller settings tab says `A`, `B`, `LB / RB` even on a PlayStation controller.
7. **Selected state is drawn differently by component**: amber underline (settings `.tab`), filled pill with a role-colored underline (`.tut-tab`), role-colored border and glow (`.role-card`), amber border and tint (spectate `.selected`).
8. **State class names are mixed**: `.on` is a red-tinted "muted" state, `.is-ready` is green on `#lp-ready` but amber on `#voice-global`.
9. **The `rc-` prefix is shared** by the room card (`.rc-count`) and role cards (`.rc-icon`, `.rc-title`), and role cards are grouped in `.lp-roles` although they live in the lineup.
10. **Several separate dot and spinner implementations**: `.dot-status`, `#player-list .dot`, `#lp-roster .dot`, `.ln-dot`, `.sb-dot`; `.spinner` and `.tut-stage.loading::before`.
11. **Two sets of controller button constants**: `PAD_BUTTON` in `input/bindings.ts` and `PAD` in `player/GamepadInput.ts`.
12. **Text outside the font system**: in-world player name labels are drawn on a canvas in `system-ui` (`player/RemotePlayer.ts`), and the fatal start-up error in `main.ts` is inline-styled with `system-ui` and `#e2574c`.
13. **Unused token**: `--ink-2` is declared and never used.

## 17. Undocumented: no established convention

The code does not determine the following. If a task needs one of these decided, state the choice explicitly in the change description rather than presenting it as existing practice.

- A spacing scale or type scale as tokens (only `--edge`, radii and font families are tokenised).
- A policy for choosing new `z-index` values beyond the existing ladder.
- Touch / mobile layouts and a minimum supported resolution.
- A light theme or high-contrast theme.
- Measured contrast ratios or a target accessibility conformance level.
- Localisation: all strings are inline English and the bundled fonts are Latin subsets.
- A general icon set. Existing icons are one-off inline SVGs, CSS shapes or Unicode characters.
- UI sound effects for menu interactions.
- How reduced motion should apply to motion driven from TypeScript or the 3D scene (the `reduce-motion` class only affects CSS animations and transitions).
