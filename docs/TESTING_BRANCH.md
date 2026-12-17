# The `testing` branch

`testing` is a long-lived branch for a separate Render deploy used for playtesting. **It is never merged into `master`** and gets no pull request. It is `master` plus the changes below; bring it up to date with `git checkout testing && git merge master`.

Every change is marked with a "Testing branch" comment in the code, so `git grep -n -i "testing branch"` lists them.

| Change | Where | How it works |
|---|---|---|
| No round time limit | [`balance.ts`](../shared/src/constants/balance.ts) (`match.roundTicks: 0`), [`MatchSystem.ts`](../server/src/systems/MatchSystem.ts) | `roundTicks` 0 means untimed: a round ends only when survivors escape or every survivor is out. While the round is untimed, `phaseEndsTick` holds the release tick, and the HUD clock counts up from it ([`GameSession.ts`](../client/src/core/GameSession.ts), `updateHud`). Test rooms (`fastRound`) still have a timer. |
| Red collision outlines | [`CollisionDebug.ts`](../client/src/world/CollisionDebug.ts), wired in `GameSession` | Everything in the client's physics world (map, props, doors, tractor, your own body in third person) comes from Rapier's `debugRender()`. Remote players and prop copies are drawn from their form at the interpolated position. **F4** (action `colliders` in [`bindings.ts`](../client/src/input/bindings.ts), rebindable) toggles them; the state is saved in `localStorage` as `niddynight.debug.colliders`. On by default. |
| Two tabs can play at once | [`main.ts`](../client/src/main.ts) (frame loop), `GameSession` (`focusAway`) | A hidden tab gets no `requestAnimationFrame`, so a Blob worker timer keeps the game stepping (no drawing) while `document.hidden`. When the mouse is freed by switching tab or window instead of Esc, the pause menu stays closed. Click the game to look around again, or press Esc for the menu. |
| Shorter timers | [`balance.ts`](../shared/src/constants/balance.ts) | Hunter's blindfold / head start 5 s (master 20 s), Scan cooldown 5 s (25 s), Slam cooldown 5 s (18 s), head-jump cooldown per survivor 1 s (30 s), downed survivor gets up after 10 s (30 s). With the 1 s cooldown, only the hunter's 3 s immunity after a stun limits head-jumps. The How to Play slides take these numbers from `BALANCE` ([`tutorialSlides.ts`](../client/src/ui/tutorialSlides.ts)). |

Unit tests: [`match-unit.ts`](../tests/match-unit.ts) checks the timed round with an explicit 9-minute timing, and also checks that the default round is untimed. [`headjump-unit.ts`](../tests/headjump-unit.ts) checks whichever cooldown case the numbers give: a cooldown longer than stun + immunity, or (here) shorter.
