---
paths:
  - "server/**"
---

# Working in `server/`

- The server is authoritative. Validate every client payload; never use a client's claim about hits, positions or outcomes.
- Before adding a synced field, event or message, decide who may know it. Role-sensitive data goes in the filtered `bodies` / `teams` / `entities` maps or to specific recipients, never public state or a broadcast. Read `docs/milestone-7-network-security.md` and run `npm run test:net-security`.
- Gameplay rules belong in a class in `systems/`, testable without a server. `NiddyRoom` wires them up.
- The order of work in `NiddyRoom.simulate()` matters: see `docs/ARCHITECTURE.md`, "The server tick".
- New per-round or per-player state must be reset on match `start` and `reset`, and cleaned up in `onLeave`.
- A new message, event kind or join option: update `docs/API_REFERENCE.md`.
