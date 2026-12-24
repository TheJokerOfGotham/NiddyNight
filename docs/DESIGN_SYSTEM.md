# NiddyNight UI Design System

This document describes the UI **as it is implemented**. It is the reference for anyone, human or AI agent, adding or changing anything a player sees on top of the 3D scene: menus, HUD, dialogs, hints, settings.

How to read it:

- **Convention** = what the code does today. Follow it.
- **Recommendation** = guidance for new work that the code does not fully or formally enforce. Labelled as such.
- **Undocumented** = the code does not settle it. Do not invent a rule and present it as established; see [section 17](#17-undocumented-no-established-convention).
- Known deviations from the conventions are listed in [section 16](#16-known-inconsistencies-in-the-current-implementation). They are not precedents.

If this document and the code disagree, the code is right: fix this document in the same change.

## 1. Source of truth

The minimal UI ("plain words over the scene") is the authoritative design reference. It replaced the "Moonlit lantern" UI (glass panels, Cinzel titles, explanatory lines) because that one was cluttered and explained too much.

- New features **must** follow the current UI design.
- Earlier UIs **must never** be reintroduced, in whole or in part, including by copying markup or CSS from history.
- Existing design tokens and reusable components **must** be preferred over new ones.
- New components **must** visually integrate with the current design.
- Existing UI **must not** be redesigned as a side effect of unrelated work. A visual redesign needs to be the explicit task.

## 2. Architecture

| Concern | Location |
|---|---|
| All DOM markup for every screen | `client/index.html` |
| All styles and design tokens (single stylesheet) | `client/src/ui/styles.css` |
| Typed element lookup `el(id)` | `client/src/ui/dom.ts` |
| HUD, the menu's lists (pause and settings), lobby, results, spectate line, notices | `client/src/ui/Hud.ts` (`Hud`) |
| Title screen logic | `client/src/ui/Lobby.ts` (`Lobby`) |
| Menu navigation for keyboard, controller, mouse | `client/src/ui/MenuNav.ts` (`MenuNav`, `NavLayer`) |
| Confirm dialog, on-screen keyboard | `client/src/ui/Dialogs.ts` (`Confirm`, `OnScreenKeyboard`) |
| Settings controls and rebinding | `client/src/ui/SettingsView.ts` (`SettingsView`) |
| Key / mouse / controller glyphs | `client/src/ui/glyphs.ts` |
| Key hints written in the markup (`data-hint`) | `client/src/ui/hints.ts` (`syncHints`) |
| Icons (the SVG sprite `#icons` in `index.html`) | `client/src/ui/icons.ts` (`icon(name)`) |
| Interface and mouse preferences | `client/src/ui/uiSettings.ts` |
| The Full screen switch | `client/src/ui/fullscreen.ts` |
| Health bars over targets the hunter hit | `client/src/ui/HitHealth.ts` (`HitHealth`) |
| Minimap (marks in SVG over a picture painted from the map data) | `client/src/ui/Minimap.ts` (`Minimap`), `client/src/ui/minimapGround.ts` |
| How to play slideshow and its content | `client/src/ui/Tutorial.ts`, `client/src/ui/tutorialSlides.ts` |
| Character lineup (3D scene plus projected names) | `client/src/ui/LineupView.ts` (`LineupView`) |
| Key and controller bindings | `client/src/input/bindings.ts` (`bindings`) |
| Which input device is in use | `client/src/input/device.ts` (`inputDevice`) |
| What the HUD shows in each game state | `client/src/core/GameSession.ts` (calls `Hud` setters) |
| App wiring | `client/src/main.ts` |

**Stack.** Vanilla TypeScript and DOM, one plain CSS file, bundled by Vite. No UI framework, CSS framework, preprocessor, CSS modules or CSS-in-JS.

**Pattern.** Screens are declared statically in `index.html` and shown or hidden with the `hidden` attribute (`[hidden] { display: none !important; }`). TypeScript classes look elements up by id and update them. Only repeated or data-driven elements (player rows, ability slots, feed lines, glyphs, bind rows, minimap) are created in code.

## 3. Design philosophy

White words set straight on the scene, from the left edge: hand-cut letters for titles and menus, a plain face for small text. The interface shows what is there and which key does it, and leaves the rest to the player.

1. **The game stays visible.** No panels, cards or outlines. Menus put a dark gradient behind the left side of the scene; the HUD sits in the corners and the centre stays clear. Behind the title screen the camera (`client/src/main.ts`) looks at the farmhouse porch at night, with the subject in the right half so the menu side stays dark; it sways slightly and stands still under reduced motion.
2. **Say it once, in as few words as possible.** A key and a verb ("E Repair"), a bar, an icon or a number instead of a sentence. No "press this to do that", no text about what the player can already see, no descriptions under settings. How things work is explained in one place only: How to play, opened from the title screen or the pause menu.
3. **Show it only when it can be used.** The prompt appears when E would do something; ability slots appear when their key works; warnings (ping, server status, what blocks the start) appear only when something is wrong.
4. **One accent.** Amber means progress, selection or "look here". Blue is the Survivor, coral is the Hunter and anything that is wrong or dangerous.
5. **Lists, not tabs.** Menus are lists that lead to lists (Settings, Controls, Keyboard); Back goes up one.
6. **Every input is first class.** Mouse, keyboard only and controller only, with the same highlight and the same back behaviour. Hints draw the player's own key or button.
7. **Made for full screen.** Sizing is in `rem` off a root size that follows the window and the Interface size setting.
8. **Destructive actions are hard to hit by accident.** A confirm question with the safe answer highlighted first.

## 4. Color

Tokens are declared in `:root` in `client/src/ui/styles.css`. Use the variable, not the value.

| Token | Value | Used for |
|---|---|---|
| `--bg` | `#070910` | Page background |
| `--ink` | `#0b0d14` | Text on light surfaces: keys, amber fills |
| `--text` | `#fff` | Primary text |
| `--dim` | `rgba(255, 255, 255, 0.72)` | List entries that aren't selected, secondary text |
| `--empty` | `rgba(255, 255, 255, 0.28)` | An empty bar, a step not done yet |
| `--shade` | `rgba(9, 13, 20, 0.62)` | Behind small round things on the HUD: ability icons |
| `--key` | `#f3f4f7` | Key and button glyphs |
| `--accent` | `#f4a640` | Progress, selection, "look here" |
| `--survivor` | `#7fc8ff` | Survivor role |
| `--hunter` | `#ff7a66` | Hunter role |
| `--danger` | `var(--hunter)` | Muted or blocked microphone, low time, down, errors |

Menu backgrounds are gradients of `rgba(7, 9, 16, x)`, strongest at the left (`.screen`, `.screen.deep`). How to play slides stand on the flat `#151924`.

Player identity colors are not UI tokens: they come from `PLAYER_COLORS` in `@niddynight/shared`.

The full-screen tints (`#vignette`, `#bite`, `#dread`) have their own literal palettes next to their rules. When editing one of those, keep its existing values; do not treat them as general-purpose colors.

## 5. Typography

Two typefaces, self-hosted Latin subsets in `client/public/fonts/`, preloaded in `index.html`: **Londrina Solid** (`--font-title`) for everything large (wordmark, page titles, menus, round clock, countdown, room codes), and **Barlow Semi Condensed** 500 and 600 (`--font`) for everything else, including asides, player names, settings rows and key hints. Londrina has a single cut: a selected entry shows by its dot and white, not by weight. `size-adjust` in the `@font-face` rules evens out their sizes. Do not add a font or load one from a CDN. No uppercase labels, no wide tracking (room codes excepted, so they can be read out).

| Level | Size / weight | Reference |
|---|---|---|
| Wordmark, outcome | `7rem`, title face | `.logo`, `#results-title` |
| Countdown, blindfold | Large number, 600 | `.big-count` |
| Page title | `2.75rem`, title face | `.page-title` |
| Menu entry | `2rem`, title face | `.menu` |
| Settings row, bottom line | `1.3rem`–`1.5rem`, 400 | `.set-row`, `.foot-btn`, `.bind-row` |
| Beside a title or entry | `1.2rem`, `--dim` | `.aside` |
| HUD text | about `1.15rem` | `body` |

Numbers that change in place use `font-variant-numeric: tabular-nums`. Only `--font` has such figures; Londrina's differ in width, so do not right-align or center a running number in it.

## 6. Spacing and sizing

**Root size.** Everything scales from:

```css
html { font-size: calc(clamp(13px, min(1.48vh, 0.9vw), 30px) * var(--ui-scale, 1)); }
```

`--ui-scale` is the Interface size setting (0.8–1.4). **Convention: size new UI in `rem`** so it follows both the viewport and that setting. `px` appears for hairlines (1–2px), aim-point graphics, and a few older-styled areas (see section 16).

**Spacing.** Two margins are tokens: `--side` (menus, `5.5rem`; less in narrow windows) and `--edge` (the HUD, `2.1rem`). Everything in a menu starts at the same left edge. There is no other formal scale: copy the gap of the closest existing element of the same kind.

## 7. Shape, borders, shadows

- No borders or boxes around content. A line is only ever a bar, a ring or the caret of a text field.
- `--r` (`0.5rem`) is the only radius token. Bars and segments are fully rounded; ability icons are circles.
- `--shadow` is a text shadow that keeps HUD text readable over a bright scene. No elevation shadows, glows or blur.
- Icons come from the sprite `#icons` in `index.html` (24x24, stroked with `currentColor`), used through `icon(name)` or `<svg class="icon"><use href="#i-name" /></svg>`. Add a new one there in the same stroke.

## 8. Buttons

A button is its label. Compose these classes on a native `<button type="button">`:

| Kind | Markup | Use for |
|---|---|---|
| Menu entry | `class="menu-item"` in `<nav class="menu">`, optionally with an `.aside` | Every list: title, pause, settings, roles, confirm |
| Bottom line | `class="foot-btn"` in `<footer class="foot">` with `<span data-hint="…">` | Back, Ready, Warm up, Next: a key and its word. `dim` for minor ones (Reset, Credits) |
| Icon | `class="icon-btn"` with an `aria-label` | Mute, copy |

| State | Treatment |
|---|---|
| Highlighted (`.nav-focus`) | White and weight 600, with an amber dot before a menu entry; there is no outline |
| Chosen (`aria-pressed="true"`) | The same; a role takes its role color |
| Disabled | `opacity: 0.45` |

**Key hints in markup:** `<span data-hint="back"></span>` is filled by `syncHints()` with the key or button for the device in use and the current bindings. Names are in `hints.ts`. Where a label changes, put it in its own `.btn-label`; never set the button's `textContent`, which would remove the hint.

## 9. Form controls

| Control | Convention |
|---|---|
| Text input | Native `<input>` without a box; the player name looks like text with a pencil icon, the room code is drawn as slots (`#code-slots`) over the real input |
| Slider | Native `<input type="range">` in a `.set-row`; no number beside it |
| On / off | Native `<input type="checkbox">` in a `.set-row`, drawn as a switch. If the state belongs to the server or the voice chat, the click only asks and the switch moves when it changes there (`Hud`) |
| One of a few | `role="radiogroup"` with `button[role="radio"]` (Quality) |
| One of many | Native `<select>` (controller layout) |
| Link in running text | `<a data-nav>`; `data-nav` makes it reachable with keyboard and controller |
| Binding | `.bind-row` with `.bind-slot` buttons; `.listening` while capturing ("Press a key") |

A settings row is a `<label class="set-row">` with the name and the control. No explanations, no values, no group boxes. If a name needs explaining, find a better name.

## 10. Panels, cards, overlays, dialogs

| Component | Class / id | Notes |
|---|---|---|
| Screen | `.screen` (`.deep` over the game or another screen) | Fixed, gradient from the left, `.page-title` + `.menu` or `.rows` + `.foot` |
| Page | `.page[data-page]` in `#pause` | One list of the menu. `data-go="name"` opens it; `PARENT` in `Hud.ts` says where Back leads; `data-for` shows a bottom-line button on one page only. A long page scrolls above the bottom line |
| Bar | `.bar` | Health, stamina, fuel: a thin line, no number |
| Ring | `.ring` | Around a key: progress of a hold (`#action`), the skill check (`#skillcheck`) |
| Mark | `.marker` | A diamond and a distance at a place in the world; at the edge of the screen when the place is out of view |
| Ability | `.ab` in `#abilities` | Icon, cooldown ring, key under it; built from `Hud.setAbilities` |

### Which message surface to use

These already exist. Do not build a new toast or alert component.

| Need | Use | Behaviour |
|---|---|---|
| Why the player's own action didn't work | `Hud.flashNotice(text)` | Below the crosshair, 1.8 s; two or three words |
| A dog bite: red edge and tooth marks toward the dog | `Hud.flashBite(angle)` | Full screen, under the HUD, fades in 0.7 s |
| Hunter: the health of a survivor they just hit | `Hud.hitHealth` (`HitHealth`) | Bar over the target, marker on the crosshair; 3 s after the last hit |
| Something that happened in the round | `Hud.feed(text)` | Top right, 6 s, max 4 lines; not for what the HUD already shows |
| What E does here | `Hud.setPrompt(text)` | Key and one verb, right of the crosshair, only when it can be done |
| The player's or the round's state | `Hud.setRoundInfo(…, status)` | One word under the clock: Hide, Down, Carried, Captured, Out, Gate open |
| Where to go | `Hud.setGuide(which, mark)` | Amber: next machine, switch or gate. Coral: a prison |
| App-level failure | `Hud.setBanner(text)` | Top left, coral |
| Error on the title screen | `#lobby-error` | Under the menu, `role="alert"` |
| The server is asleep or unreachable | `#server-status` (`Lobby.showServer`) | Under the menu, only when it doesn't answer at once: "Waiting for the server…", coral when given up |
| A yes / no question | `Confirm.ask({ title, ok, cancel }, onOk)` | A title and two entries, the safe one highlighted first; Esc and B cancel. **Never use `window.confirm` / `alert` / `prompt`** |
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
| `#confirm` | 40 |
| `#osk` | 41 |

Inside the HUD, `#blind` is 2, the elements that must stay usable above the blindfold are 3, and `#results` is 4. What is behind a menu is hidden rather than layered (the `body:has(…)` rules in `styles.css`). Input priority is a **separate** number: the `z` of each `NavLayer` (see section 12).

## 11. Screen layouts

Every screen has the same skeleton: title at the top left, list under it, one line of keys at the bottom left.

| Screen | Root | Layout |
|---|---|---|
| Title | `#lobby.screen` | Wordmark, menu; the player's name at the bottom. Join room is a page of its own with the code |
| Lineup | `#lineup` | Room code, then the two roles at the left; the characters fill the space to the right, names above them |
| Warm-up lobby | `#lobby-panel` in `#hud` | Top left: room code, names with a check when ready. Bottom left: Ready |
| In-match HUD | `#hud` | Corners (table below). `pointer-events: none` except its buttons |
| Pause and settings | `#pause.screen.deep` | Lists; the first one also shows the room code and the players at the right of the menu. The same element serves Settings from the title screen (`.title-mode`) |
| Results | `#results.screen` | Outcome, a reason only when the list doesn't show it, a line per player |
| Spectating | `#spectate-bar` | A line of names at the bottom left |
| How to play | `#tutorial.screen.deep` | Roles, then slides: text left, picture right, segments under it |
| Confirm / keyboard | `#confirm`, `#osk` | The same skeleton |
| Reconnect | `#reconnect` | A title and a spinner |

HUD zones. Put new HUD information in the zone that already owns that kind of information, and first ask whether it is needed at all:

| Zone | Owns |
|---|---|
| Top left | Clock, a bar per machine needed, the hunter's figures for survivors in play, one word of status (`#round-info`) |
| Top right | Microphone (`#mic-state`, `#ln-mic` in the lineup: heard by the team, crossed out when muted or blocked, amber when everyone hears); under it the ping while it is bad (`#ping`) and the event feed |
| Centre | Crosshair (white dot; amber ring = can copy; slashed coral ring = taken) and what belongs to aiming or the current action: prompt, rings, cooldown, scan, notice, stun |
| Bottom left | Minimap: a round view of the ground around you that turns so the way you face is up, painted in greys so only the marks have colour; marks beyond it wait, smaller, on the rim; its key (no hint on the HUD) opens the whole farm (`#bigmap`) over the scene, and the key, Esc or B closes it (Back, bottom right); under the ground both show the cellar instead, and marks on the other level are fainter (`.other`), without a label; Settings › Interface › Map offers the older still, north-up map in its own colours (`.mm-old`, kept at the user's request); Ready before the round; the names when spectating |
| Bottom middle | The player's bars (`.hud-vitals`): health, milk, disguise, stamina, fuel. Those under the health bar are as long as health and milk together (`--span`) |
| Bottom right | What the keys do now (`#abilities`) |

## 12. Interaction and input

These are functional requirements of the design. Breaking them breaks the UI even if it looks right.

**Menu navigation.** Any new menu, overlay or dialog with controls registers a `NavLayer` with the shared `MenuNav` (`nav.register({...})`). Examples: `Confirm` in `Dialogs.ts`, `Lobby.attachNav`, `Hud.attachNav`. The open layer with the highest `z` receives input. Current values: title 10, pause 20, How to play 35, on-screen keyboard 45, confirm 50, binding capture 60.

| Action | Keyboard | Controller | Mouse |
|---|---|---|---|
| Move highlight | Arrows, Tab | D-pad, left stick | Hover |
| Select | Enter, Space | A | Click |
| Back (one list up) | Esc | B | Back |
| Change a slider, switch or select | Left / Right | D-pad left / right | Native |

- Navigable elements are `button`, `input`, `select` and `[data-nav]`. Use native controls and they work; `data-nav-skip` excludes one. A clickable `<div>` without `data-nav` is unreachable on a controller.
- The highlight is the class `nav-focus`, deliberately separate from browser focus. **Enter is the Ready key on the farm**, so a button left focused would fire on Enter as well. Do not add `.focus()` calls on buttons in in-room UI; use `nav.focus(el, source)`. `Hud` blurs buttons after clicks in the lobby panel, lineup and pause menu for this reason.
- Every overlay closes with the key that backs out of it (Esc, B) and shows it: a `.foot` line with Back. Esc during play is owned by `GameSession` and pointer lock; the pause layer's `escBack()` is false on its first list, where `GameSession` closes the menu (`resume()`). The browser may refuse the mouse for about a second after its own Esc: `captureMouse()` waits until Esc is released (the browser would free the mouse again) and keeps asking, the view turns with the free mouse meanwhile, and the next key or click captures it. Never show the menu again because a capture failed.
- While the pause menu is open it owns the keys: movement and actions are ignored (`Hud.menuOpen`). A controller button that closes something is not also a game press (`GamepadInput.spendHeld()`).
- `enterSelects()` lets Enter press the highlight straight away. Menus have it: Enter is Ready only in play.
- After opening another list, `nav.refocus(el)` puts the highlight on it (Back returns to the entry it came from).

**Sounds and taps.** `MenuNav` reports what the player did (`onFeedback`: `move`, `select`, `back`, `change`), and `main.ts` turns it into a sound (`fx/MenuAudio.ts`) and, for a controller, a light tap (`GamepadInput.tap`). A menu registered with `MenuNav` has both without any code; do not play sounds from a menu yourself.

- One action, one sound. Nothing sounds when nothing happened, when the highlight is placed by the game, or when a list changes under a resting mouse.
- Going back is recognised by the `data-hint="back"` glyph inside the button; other buttons that go back (a dialog's safe choice) carry `data-nav-back`. A layer's `back()` returns `false` when there was nowhere to go.
- Keys a layer handles itself (`keyFirst`, `padFirst`) call `nav.tell(kind)`. A menu over the game sets `announce`, so Esc and Start sound too.
- Keep them quiet: under the music, and taps on the small motor only, at most 0.3 for 32 ms. Settings › Audio (Master, Effects, mute) and Vibration control them; there is no switch of their own.

**Key and button names.** Never write a rebindable key into UI text. Build the hint from the bindings and render it with `glyphs.ts`:

```ts
import { actionTok, renderRich } from "./glyphs.js";

// Correct: follows rebinding, and shows a controller button on a controller.
renderRich(node, `${actionTok(inputDevice.current, "interact", "interact")}Open`);

// Wrong: stale after a rebind, and meaningless on a controller.
node.textContent = "Press E to open";
```

`Hud.setPrompt`, `Hud.feed` and `Hud.flashNotice` already render glyph tokens. Hints that stay on screen must refresh on device change and rebinding (`data-hint` does; in code, put `hintKey()` in the cached key). Keys that are fixed by design (Esc, left click, lineup 1/2, spectate 1–9, Start) may use `keyTok` / `mouseTok` / `padTok` directly.

**New bindable actions** are added to `KEY_ACTIONS` / `DEFAULT_KEYS` and, if applicable, `PAD_ACTIONS` / `DEFAULT_PAD` in `client/src/input/bindings.ts`; the settings tables are generated from them. Do not listen for a hard-coded `e.code` for a gameplay action. Existing default mappings are not to be changed as a side effect of other work.

**Persistence.** Player preferences live in `localStorage` under `niddynight.*` keys, read and written inside `try/catch` with validation and a default (see `uiSettings.ts`).

**Untrusted text.** Player names and anything else from the network are set with `textContent` or `renderRich`. Do not interpolate them into `innerHTML`.

**Per-frame updates.** `Hud` setters are called every frame and compare against a cached key or value before touching the DOM. New setters called from the frame loop must do the same.

## 13. Animation and motion

Motion is short and functional. CSS only, apart from per-frame values driven by game state.

| Effect | Timing | Reference |
|---|---|---|
| Crosshair opening into a ring | `120ms ease-out` | `#crosshair.target` |
| Notice entrance | `notice-pop`, fade | `#notice` |
| Lineup ↔ farm fade to black | `0.35s ease` | `#fade` |
| Health bar change | `150ms ease-out` | `#health-fill` |
| Downed get-up fill | `250ms linear` | `#health-down` |
| Feed line lifetime | `6s` | `feedfade` |
| Spinner | `spin`, linear, infinite | `#reconnect` |
| Slide picture | `160ms` | `.tut-stage img` |

Menus switch instantly.

**Reduced motion.** `html.reduce-motion` (from the Interface setting or the OS preference) collapses all CSS animation and transition durations. An animation whose *end state is invisible* must also be switched off explicitly under that class, as is done for `#feed div`; otherwise the element vanishes immediately.

## 14. Responsive behaviour

The primary target is a desktop browser in full screen. Scaling is handled first by the `rem` root size; media queries only fix specific layouts that run out of room.

| Query | What changes |
|---|---|
| `max-height: 680px` | Less space above titles and lists; tighter binding rows |
| `max-width: 1100px` | Smaller side margin; narrower binding columns, slide text and picture |
| `max-width: 760px` | The room's players go under the pause menu; slide text above the picture |

Other conventions: screens and long lists scroll; long names truncate with `overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0`. There is no touch or mobile layout.

## 15. Naming, do's and don'ts

**Naming (convention):**

- Classes and ids are lowercase kebab-case.
- Ids identify single elements that TypeScript looks up; classes carry reusable styling. Both are used as style hooks.
- Parts of a component share a short prefix: `lp-` lobby panel, `ln-` lineup, `tut-` How to Play, `mm-` minimap, `osk-` on-screen keyboard, `sc-` skill check, `ab-` abilities, `bind-` rebinding, `set-` settings rows, `pl-` player list.
- State is a modifier class (`selected`, `ready`, `cooling`, `done`, `gone`, `away`, `is-ready`) or an ARIA attribute (`aria-pressed`). Check what the component you are editing already uses.
- `styles.css` is divided into sections by `/* ---- Section name */` banner comments. Add rules to the section they belong to.
- Ids are referenced by the browser tests in `tests/browser-*.ts`. Renaming or removing one is a breaking change.

**Do / don't:**

| Do | Don't |
|---|---|
| `color: var(--dim);` | A new grey |
| `padding: 0.6rem 0.8rem;` | `padding: 10px 13px;` (won't follow Interface size) |
| `<button class="menu-item">` in a `.menu` | A button with a fill or a border |
| Another list behind `data-go` | Tabs, a panel, a card |
| "E Repair" | "Press E to repair the cider press" |
| `icon("mic")` with an `aria-label` | An icon with a caption, or an emoji |
| `confirm.ask({...}, onOk)` | `if (window.confirm("Sure?"))` |
| `hud.flashNotice("Out of sight")` | A new absolutely positioned toast |
| `actionTok(device, "interact", "interact")` + `renderRich` | `"Press E"` |
| `nameEl.textContent = player.name` | ``row.innerHTML = `<b>${player.name}</b>` `` |
| `<input type="checkbox">` in a `.set-row` for on / off | A select with On and Off |
| `--survivor` / `--hunter` for role-specific UI only | Blue or coral as decorative accents |
| Register a `NavLayer` for a new overlay | An overlay that only closes with a mouse click |
| Style in `styles.css` | Inline `style=""` for anything but runtime values (player color, progress, position) |

## 16. Known inconsistencies in the current implementation

Recorded so that agents do not mistake them for conventions or copy them. **Do not fix them as a side effect of unrelated work.** Fix one only when that is the task.

1. **Stacking and input priority disagree for the two dialogs.** CSS puts `#osk` (41) above `#confirm` (40), while `MenuNav` gives confirm (50) priority over the on-screen keyboard (45).
2. **Two sets of controller button constants**: `PAD_BUTTON` in `input/bindings.ts` and `PAD` in `player/GamepadInput.ts`.
3. **In-world name labels keep a dark plate** behind the name (drawn on a canvas in `player/RemotePlayer.ts`), and the fatal start-up error in `main.ts` is inline-styled.
4. **Esc in browser full screen leaves full screen** as well as opening the menu in browsers without Keyboard Lock (Firefox, Safari). In Chromium `fullscreen.ts` keeps Esc for the game.

## 17. Undocumented: no established convention

The code does not determine the following. If a task needs one of these decided, state the choice explicitly in the change description rather than presenting it as existing practice.

- A spacing scale or type scale as tokens (only the two margins, one radius and the font are tokenised).
- A policy for choosing new `z-index` values beyond the existing ladder.
- Touch / mobile layouts and a minimum supported resolution.
- A light theme or high-contrast theme.
- Measured contrast ratios or a target accessibility conformance level.
- Localisation: all strings are inline English and the bundled fonts are Latin subsets.
- How reduced motion should apply to motion driven from TypeScript or the 3D scene (the `reduce-motion` class only affects CSS animations and transitions).
