# Decisions

Significant technical choices whose reasoning is recorded in the repository (code comments,
README or milestone documents). Add an entry when you make a choice the next person might
otherwise undo. Don't add reasons nobody wrote down.

| Decision | Recorded reason | Consequence | Source |
|---|---|---|---|
| Server-authoritative simulation with client prediction and shared movement code | Responsive input without trusting clients | All movement logic lives in `shared/` and must be deterministic | [README › Architecture](../README.md#architecture) |
| Per-client `StateView` filtering | Hiding information in the UI doesn't stop a modified client | Every new synced field needs a "who may know this" decision | [security audit](milestone-7-network-security.md) |
| Copies and decoys share one anonymous entity type with random keys | The data must not say which is a player or whose it is | No owner field, no stable id; a copy is re-keyed on each transform | `server/src/schemas/RoomState.ts` |
| Disguises are copies; originals never move | The original stays as a solid decoy | One copier per original; `PropSystem` owns the invariant | `server/src/systems/PropSystem.ts` |
| Player colliders are sensors, kept apart by a soft push | Solid colliders would make prediction depend on other players' past positions, and every ray and swing would hit players | Bodies are pushed apart after movement (server: every pair; client: its own share, replayed); a pinned body gives way, so nobody can wall off a door; the dog and the horses take the whole overlap instead, so they are solid; head-jump is still a crossing test | [README › Known limitations](../README.md#known-limitations) |
| Transforms are server-confirmed, not predicted | Ownership can be contested | A transform takes about a round trip | `client/src/player/LocalPlayer.ts` |
| Trig-derived collision inputs are quantised | `Math.sin`/`Math.cos` differ between Node and Chromium | New collision geometry from trig uses `quantize()` | [README › Multiplayer synchronisation](../README.md#multiplayer-synchronisation) |
| Map, props and textures are code; audio is openly licensed recordings | Art: no licensing questions, no asset downloads. Audio: real recordings were wanted over synthesis | New art is procedural unless it meets the rules in ASSETS; new sounds need a CC0 / CC BY credit | [ASSETS](ASSETS.md) |
| Anti-camping removed in Milestone 8 | Four prisons, two gates and the head-jump replace it | Don't rebuild it from the Milestone 6 plan | [README › No anti-camping](../README.md#no-anti-camping-removed-in-milestone-8) |
| Skill checks judged by input sequence number | Frame-exact, and nothing the client reports is trusted | Needle position is defined per input frame | `server/src/systems/RoundSystem.ts` |
| Voice is a peer-to-peer mesh; the server only relays signalling | Audio never needs to pass through the game server | Permission is enforced on signalling; TURN is needed on strict networks | `server/src/systems/VoiceSystem.ts` |
| No edge antialiasing on Medium/High | 4× MSAA cost 13–25 ms per frame on the reference integrated GPU | Re-measure before turning it on | [README › Known limitations](../README.md#known-limitations) |
| The tractor driver's body becomes the tractor | So the shared movement drives it and the driver's prediction matches | Tractor is a form (`TRACTOR_FORM`), parked it is a collider | `server/src/systems/TractorSystem.ts` |
| The hunter sees the health of whoever they hit, disguised or not | Asked for: the hunter had no idea how a survivor was doing. A real hit already knocks a copy back, so the bar adds no new tell | Replaces "the hunter's HUD never changes on a hit". Decoys must send the same message | `NiddyRoom.reportHits`, `client/src/ui/HitHealth.ts` |
| A disguise takes all damage, and its break costs a fixed 20 health | Asked for: small props are hard to hit and large ones easy, and a break left too little human health | Human and disguise health never mix. A decoy needs the same pool, as worn as its owner's, or the hunter's bar would tell them apart | `server/src/systems/HealthSystem.ts`, `BALANCE.propHealth` |
| The minimal UI is the permanent UI standard | Replaced "Moonlit lantern", which was cluttered and explained too much | UI work follows the design system | [DESIGN_SYSTEM](DESIGN_SYSTEM.md) |
| Light shafts, halos and mist are drawn without a volumetric pass, alike on every setting that has them | Ray-marched volumes don't fit an integrated GPU, and light that veils a player on one setting must do so on all | Lamp light is one additive draw call (`LampGlow.ts`); mist is a term of the fog | [GRAPHICS_OVERHAUL_REPORT](GRAPHICS_OVERHAUL_REPORT.md) |
| People and animals are single skins on code-driven bones, without animation clips | Joints made of parts showed seams; clips would slide against the predicted movement and cost downloads | Poses are functions of the replicated state, so no bone data is sent | [CHARACTER_ANIMATION_OVERHAUL_REPORT](CHARACTER_ANIMATION_OVERHAUL_REPORT.md) |
| Wet ground, turf and the dense ground mesh are High only | Measured: on the integrated GPU the wet-ground code alone took 3% of a frame, even when dry | Re-measure before giving them to Medium | [GRAPHICS_OVERHAUL_REPORT](GRAPHICS_OVERHAUL_REPORT.md) |
| Low has its own fitted colour grade | Low grades every pixel it draws, hidden ones too; the full grade took about 15% of its frame | Change one grade and the other must be fitted again | `client/src/render/grade.ts` |
