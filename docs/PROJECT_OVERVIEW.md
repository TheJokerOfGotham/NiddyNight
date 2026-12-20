# Project overview

NiddyNight is a browser-based asymmetric multiplayer horror game on a night-time farm, for 2–6
players in a private room joined by a 5-character code. One **hunter** (first person, club)
against **survivors** who disguise themselves as farm props (third person), repair 5 of 7
machines, open an escape gate and get out before they are all captured or time runs out.

## Stack

| Layer | Technology |
|---|---|
| Client | TypeScript, Three.js, Vite, vanilla DOM UI, WebAudio, WebRTC (voice) |
| Server | TypeScript on Node 20+, Colyseus 0.18 over WebSocket |
| Shared | TypeScript + Rapier physics (WASM), run identically on client and server |
| Tests | Plain `tsx` scripts (no test framework); Playwright for browser suites |

No database, no accounts, no REST API of our own, no asset pipeline beyond two generated `.glb`
files. Room state lives in the server process; player preferences live in `localStorage`.

## Repository

```
shared/   rules, constants, map data, prop catalogue, movement + physics, wire protocol
server/   one Colyseus room class plus one system class per gameplay area
client/   rendering, input, prediction, UI, audio, voice
tests/    unit, network and browser suites
scripts/  asset generation, documentation checker
docs/     this knowledge base, design system, milestone records
```

## Execution in one paragraph

The browser samples input at 60 Hz, moves the local player immediately with the shared
`stepMovement()`, and sends the inputs to the server. The server's `NiddyRoom` runs a 60 Hz fixed
step: it simulates the same inputs, runs each gameplay system, and patches a per-client filtered
state back at 30 Hz. The client reconciles its own player against that state and interpolates
everyone else 100 ms in the past.

## Main features → owning subsystem

| Feature | Subsystem |
|---|---|
| Lobby, role picks, round phases, win conditions | [Match](SYSTEMS.md#match-lifecycle-and-roles) |
| Machines, skill checks, prisons, rescue, escape gates | [Round](SYSTEMS.md#round-objectives-capture-escape) |
| Disguising as props, tipping, rolling | [Props](SYSTEMS.md#props-and-disguises) |
| Club hits, health, head-jump stun | [Combat](SYSTEMS.md#combat-health-and-head-jump) |
| Scan, slam, decoys, burst | [Abilities](SYSTEMS.md#abilities) |
| Doors, lights, distractions | [Interactions](SYSTEMS.md#press-e-interactions) |
| Drivable tractor | [Tractor](SYSTEMS.md#tractor) |
| Broken pickup (one ride a round) | [Broken pickup](SYSTEMS.md#broken-pickup) |
| Farm dog (chases and bites survivors near the yard) | [Farm dog](SYSTEMS.md#farm-dog) |
| Two horses in the field (throw off whoever gets on) | [Horses](SYSTEMS.md#horses) |
| Cows in the dairy barn (milk one for extra health; they warn of the hunter) | [Cows](SYSTEMS.md#cows) |
| Team / global voice chat, proximity dread | [Voice](SYSTEMS.md#voice-and-hunter-proximity) |

External integrations: a public STUN server (and optionally a TURN relay) for voice. Nothing else.

Next: [ARCHITECTURE.md](ARCHITECTURE.md). Setup: [README › Setup](../README.md#setup).
