# Knowledge index

Start here to find what to read for a task. **Read the row for your task, not the whole folder.**
The README is ~1,500 lines: open the linked section, not the file.

## Task → what to read

| Task | Read | Then inspect |
|---|---|---|
| Get oriented (new to the project) | [PROJECT_OVERVIEW](PROJECT_OVERVIEW.md), [ARCHITECTURE](ARCHITECTURE.md) | — |
| Find the file for something | [CODEBASE_MAP](CODEBASE_MAP.md) | — |
| UI, HUD, menus, styles | [DESIGN_SYSTEM](DESIGN_SYSTEM.md), [rules/ui.md](../.claude/rules/ui.md) | `client/src/ui/` |
| Key bindings, controller | [DESIGN_SYSTEM](DESIGN_SYSTEM.md), [README › Controls](../README.md#controls) | `client/src/input/`, `client/src/player/GamepadInput.ts` |
| Movement, jumping, physics | [SYSTEMS › Movement](SYSTEMS.md#movement-and-prediction), [rules/shared.md](../.claude/rules/shared.md) | `shared/src/physics/movement.ts` |
| Props and disguises | [SYSTEMS › Props](SYSTEMS.md#props-and-disguises) | `server/src/systems/PropSystem.ts`, `shared/src/props/` |
| Round rules, capture, escape | [SYSTEMS › Round](SYSTEMS.md#round-objectives-capture-escape) | `server/src/systems/RoundSystem.ts` |
| Lobby, roles, match phases | [SYSTEMS › Match](SYSTEMS.md#match-lifecycle-and-roles) | `server/src/systems/MatchSystem.ts` |
| Combat, health, head-jump, abilities | [SYSTEMS › Combat](SYSTEMS.md#combat-health-and-head-jump), [SYSTEMS › Abilities](SYSTEMS.md#abilities) | the matching `server/src/systems/*System.ts` |
| Tractor | [SYSTEMS › Tractor](SYSTEMS.md#tractor) | `server/src/systems/TractorSystem.ts` |
| Broken pickup | [SYSTEMS › Broken pickup](SYSTEMS.md#broken-pickup) | `server/src/systems/TruckSystem.ts` |
| Farm dog | [SYSTEMS › Farm dog](SYSTEMS.md#farm-dog) | `server/src/systems/DogSystem.ts`, `client/src/world/DogView.ts` |
| Horses | [SYSTEMS › Horses](SYSTEMS.md#horses) | `server/src/systems/HorseSystem.ts`, `client/src/world/HorseView.ts` |
| Cows, milking, milk health | [SYSTEMS › Cows](SYSTEMS.md#cows) | `server/src/systems/CowSystem.ts`, `client/src/world/CowView.ts`, `client/src/world/MilkingSet.ts` |
| Doors, lights, distractions, cupboards | [SYSTEMS › Interactions](SYSTEMS.md#press-e-interactions) | `server/src/systems/InteractionSystem.ts` |
| Balance numbers | [ARCHITECTURE › Invariants](ARCHITECTURE.md#invariants) | `shared/src/constants/balance.ts` |
| Networking, a new synced field or message | [DATA_FLOW](DATA_FLOW.md), [API_REFERENCE](API_REFERENCE.md), [network security audit](milestone-7-network-security.md) | `server/src/schemas/RoomState.ts`, `shared/src/protocols/messages.ts` |
| Who is allowed to see what (anti-cheat) | [network security audit](milestone-7-network-security.md) | `server/src/systems/VisibilitySystem.ts` |
| Voice chat | [SYSTEMS › Voice](SYSTEMS.md#voice-and-hunter-proximity), [README › Voice chat](../README.md#voice-chat) | `server/src/systems/VoiceSystem.ts`, `client/src/networking/VoiceChat.ts` |
| Map, buildings, prop placement | [SYSTEMS › Map](SYSTEMS.md#map-and-prop-placement), [README › One map definition](../README.md#one-map-definition-two-consumers) | `shared/src/map/farm/` |
| Rendering, performance | [SYSTEMS › Rendering](SYSTEMS.md#rendering-and-audio), [README › Rendering and performance](../README.md#rendering-and-performance) | `client/src/world/`, `client/src/render/` |
| Models, textures, fonts, audio files | [ASSETS](ASSETS.md) | `client/public/` |
| Make or change a model, or judge how something should look | [ART_DIRECTION](ART_DIRECTION.md), [ASSET_PIPELINE](ASSET_PIPELINE.md) | `blender/scripts/`, `client/src/assets/modelLibrary.ts` |
| Reuse a helper or component | [COMPONENTS](COMPONENTS.md) | — |
| Env vars, ports, flags, saved settings | [CONFIGURATION](CONFIGURATION.md) | `server/src/config.ts`, `client/src/core/config.ts` |
| Run, build, branch, deploy | [DEVELOPMENT_WORKFLOW](DEVELOPMENT_WORKFLOW.md) | `package.json` |
| Choose or write tests | [TESTING](TESTING.md), [rules/tests.md](../.claude/rules/tests.md) | `tests/` |
| Fix a bug | [TROUBLESHOOTING](TROUBLESHOOTING.md), then the subsystem row above | — |
| "Why is it built this way?" | [DECISIONS](DECISIONS.md) | — |

## All documents, by type

The type says how far to trust a document. Source code beats all of them.

| Document | Type | Scope |
|---|---|---|
| [README.md](../README.md) | Current implementation, long form | Setup, controls, gameplay, deep architecture, test catalogue, known limitations |
| [CLAUDE.md](../CLAUDE.md) | Instructions | Rules for every agent session |
| [.claude/rules/](../.claude/rules/) | Instructions, path-scoped | Loaded when working on matching files: `ui`, `shared`, `server`, `tests` |
| [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) | Current implementation | One-page orientation |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Current implementation + invariants | How the parts fit, what must not break |
| [CODEBASE_MAP.md](CODEBASE_MAP.md) | Current implementation | Where things live |
| [SYSTEMS.md](SYSTEMS.md) | Current implementation | Per-subsystem entry points, constraints, tests |
| [DATA_FLOW.md](DATA_FLOW.md) | Current implementation | State ownership and how data moves |
| [COMPONENTS.md](COMPONENTS.md) | Current implementation | Reusable code |
| [API_REFERENCE.md](API_REFERENCE.md) | Current implementation | Client/server protocol |
| [CONFIGURATION.md](CONFIGURATION.md) | Current implementation | Env vars, URL flags, localStorage |
| [DEVELOPMENT_WORKFLOW.md](DEVELOPMENT_WORKFLOW.md) | Procedures | Commands, Git, deployment |
| [TESTING.md](TESTING.md) | Procedures | What to run for which change |
| [DECISIONS.md](DECISIONS.md) | Decision record | Significant choices and their recorded reasons |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Current implementation | Known failure modes |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Design guideline (binding) | The minimal UI standard |
| [TESTING_BRANCH.md](TESTING_BRANCH.md) | Current implementation | Playtest tools (from the former `testing` branch): collision outlines and id labels, the Short timers and Round time limit room switches, background tabs |
| [ASSETS.md](ASSETS.md) | Guideline + inventory | Asset origins, licences, rules for adding assets |
| [ART_DIRECTION.md](ART_DIRECTION.md) | Design guideline (binding) | The look of the 3D world |
| [ASSET_PIPELINE.md](ASSET_PIPELINE.md) | Procedures | Blender to game, budgets, performance targets |
| [ASSET_INVENTORY.md](ASSET_INVENTORY.md) | Inventory + art review | Every visual asset and its source |
| [ASSET_IMPROVEMENT_PLAN.md](ASSET_IMPROVEMENT_PLAN.md) | Historical plan | Priorities of the visual overhaul |
| [PERFORMANCE_BASELINE.md](PERFORMANCE_BASELINE.md) | Measurements | Frame cost before and after the visual overhaul |
| [CHARACTER_ANIMATION_OVERHAUL_REPORT.md](CHARACTER_ANIMATION_OVERHAUL_REPORT.md) | Report (December 2026) | People and animals: what was rebuilt, sources, cost per preset, tests and known limits |
| [GRAPHICS_OVERHAUL_REPORT.md](GRAPHICS_OVERHAUL_REPORT.md) | Report (December 2026) | What the graphics overhaul changed, its cost per preset, tests and known limits |
| [milestone-7-network-security.md](milestone-7-network-security.md) | Specification / audit, maintained | What each client is sent, and open anti-cheat issues |
| [milestone-6-plan.md](milestone-6-plan.md) | Historical plan | Abilities, doors, lights, distractions. Its anti-camping section was later removed |
| [milestone-7-plan.md](milestone-7-plan.md) | Historical plan + phase reports | Visual overhaul, network filtering, measurements at the time |
| [gameplay-expansion-plan.md](gameplay-expansion-plan.md) | Historical plan + phase reports | Milestone 8. Numbers have been retuned since |

A plan is never evidence that something is implemented, or still is. Check the source.

## Keeping this up to date

| If you changed | Review |
|---|---|
| Added, moved or deleted a significant source file | [CODEBASE_MAP](CODEBASE_MAP.md) |
| Behaviour or ownership within a subsystem | [SYSTEMS](SYSTEMS.md), and the README section for it if there is one |
| A new subsystem | [SYSTEMS](SYSTEMS.md), [ARCHITECTURE](ARCHITECTURE.md), this index |
| Architecture or an invariant | [ARCHITECTURE](ARCHITECTURE.md), [DECISIONS](DECISIONS.md), the matching file in `.claude/rules/` |
| A message, synced field or join option | [API_REFERENCE](API_REFERENCE.md), [DATA_FLOW](DATA_FLOW.md) |
| What any client is allowed to receive | [network security audit](milestone-7-network-security.md) |
| A shared helper or reusable class | [COMPONENTS](COMPONENTS.md) |
| UI token, component or convention | [DESIGN_SYSTEM](DESIGN_SYSTEM.md) |
| An asset, font or licence | [ASSETS](ASSETS.md) |
| Controls or player-facing rules | [README](../README.md) (and the in-game How to Play if it mentions them) |
| Env var, port, URL flag, localStorage key | [CONFIGURATION](CONFIGURATION.md), `.env.example` |
| Scripts, build, deployment | [DEVELOPMENT_WORKFLOW](DEVELOPMENT_WORKFLOW.md) |
| A test suite or how to run one | [TESTING](TESTING.md), [README › Automated](../README.md#automated) |
| A non-obvious failure you diagnosed | [TROUBLESHOOTING](TROUBLESHOOTING.md) |

After editing docs or moving files: `node scripts/check-docs.mjs`.
