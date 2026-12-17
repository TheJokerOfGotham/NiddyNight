---
paths:
  - "shared/**"
---

# Working in `shared/`

This code runs on both the server (Node) and the client (Chromium), and client prediction assumes both get the same answer.

- No DOM, Three.js, Colyseus or Node-only APIs here.
- `stepMovement()` must stay deterministic: it reads only its arguments and the collision world. No `Math.random()`, clocks or client-only state.
- A new `MoveState` field must be added to the whole sync loop: see `docs/DATA_FLOW.md`, "Adding predicted movement state".
- Collision values derived from trig go through `quantize()` (`map/geometry.ts`).
- Gameplay numbers go in `constants/` (mostly `BALANCE`), not inline.
- After changing `shared/`: `npm run build -w @niddynight/shared`, and restart a running server.

Subsystem entry points and tests: `docs/SYSTEMS.md`. Reusable helpers: `docs/COMPONENTS.md`.
