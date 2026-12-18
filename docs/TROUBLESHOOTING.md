# Troubleshooting

Failure modes specific to this project, with the cause. Add one when a diagnosis took real effort.

| Symptom | Cause | Fix |
|---|---|---|
| Player rubber-bands or snaps after a movement change | A `MoveState` field is missing from part of the sync loop, or movement reads something only one side has | Walk [DATA_FLOW › Adding predicted movement state](DATA_FLOW.md#adding-predicted-movement-state). `DEBUG_CORRECTIONS=1` makes the test bot log corrections |
| Client and server disagree about one collision by a centimetre | Unquantised `sin`/`cos` output in collision geometry | `quantize()`; check with `npm run test:browser-props` (fingerprint) |
| A prop copy gets small corrections after a form change, or near box-shaped props | A collider kept a stale rotation (a former box form's heading), or the client's prop colliders didn't get the networked yaw | `setColliderForm` resets the rotation; mirror the full pose, yaw included, like `GameSession` (and `tests/support/netBot.ts`) do |
| A collider was added or removed but raycasts / fit tests ignore it | Rapier scene queries see static changes only after the query structures refresh | Refresh like `PropColliders` / `TractorCollider` do (the latter calls `world.step()`) |
| Change in `shared/` has no effect on a running server or built code | `shared/dist` is stale, or the server wasn't restarted | `npm run build -w @niddynight/shared`, restart the server |
| A field is set on the server but is `undefined` on some clients | It lives in a filtered map and that client's view doesn't hold the entry, or `views.ts` doesn't copy it | Check `VisibilitySystem` rules and `client/src/networking/views.ts` |
| Per-round state leaks into the next match | It isn't reset on both the `start` and `reset` match events | Reset in `NiddyRoom.updateMatch` for both; clean up in `onLeave` |
| Browser test hangs on a mouse action | Headless Chromium never grants pointer lock | Use the `window.__niddy` hooks (`click()`, `ready()`, …) |
| Browser test fails midway for no reason in the diff | A client file was edited during the run and Vite reloaded the page | Re-run without editing |
| Test hooks (teleport, `?hunter=1`, `?fast=1`) do nothing | Server not started with `TEST_HOOKS=1` | Restart it with the variable |
| Tractor won't mount in a `?lineup=skip` session | That debug flag skips the lineup on the client only; the server still has the player in the lineup | Enter the farm without the flag |
| A bot-based test waits forever for a state change while idle | The bot reconciles only when a new input `ack` arrives | Keep ticking idle frames while waiting |
| Voice never connects for some players | Symmetric NAT or strict firewall, no TURN relay configured | Set `TURN_*` on the server ([CONFIGURATION](CONFIGURATION.md)) |
| A controller's buttons are scrambled | The browser exposes the pad without the standard mapping | `client/src/player/padLayouts.ts`; [README › Controller](../README.md#controller) |
