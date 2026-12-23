# Reusable code

Check here before writing a helper, a UI component or a piece of geometry code. UI classes, CSS
classes and tokens are specified in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) and are only named here.

## Shared (client + server)

| Need | Use | In |
|---|---|---|
| May this player press this now? | `allowedButtons(role, status, phase)` | `shared/src/rules.ts` |
| Find a spot where a body fits | `findFreeSpot`, `formFitsAt`, `findCopySpot` | `shared/src/props/physics.ts` |
| Collider, size and tuning for a form | `formFor`, `formSpec`, `HUMAN_FORM`, `HUNTER_FORM`, `TRACTOR_FORM`, `TRUCK_FORM` | `shared/src/props/physics.ts` |
| What is under the crosshair | `crosshairHit`, `findTransformTarget`, `viewRayHit` | `shared/src/props/physics.ts` |
| Look up a prop type | `propType`, `PROP_TYPES` | `shared/src/props/catalog.ts` |
| Reproducible randomness | `seededRandom` | `shared/src/props/placement.ts` |
| A collision value from trig | `quantize` | `shared/src/map/geometry.ts` |
| Build map geometry | `wall`, `stairs`, `slab`, `gableRoof`, `box`, `cylinder`, `place` | `shared/src/map/builders.ts` |
| Furniture and prop shapes | the kit functions | `shared/src/map/furniture.ts` |
| Copy or create movement state | `createMoveState`, `copyMoveState` | `shared/src/types/player.ts` |
| Clamp, wrap an angle, clean a name or code | `clamp`, `normalizeAngle`, `sanitizePlayerName`, `normalizeRoomCode` | `shared/src/protocols/messages.ts` |

## Server

| Need | Use | In |
|---|---|---|
| A body in the physics world (player or uncontrolled prop) | `PlayerBodies` (`spawn`, `spawnForm`, `placeAt`, `step`) | `server/src/physics/PlayerBodies.ts` |
| An animal that finds its way over the ground | extend `GroundAnimal` | `server/src/systems/GroundAnimal.ts` |
| Push a body away from a point | `applyKnockback` | `server/src/systems/CombatSystem.ts` |
| Damage / disguise health changes | `HealthRules` | `server/src/systems/HealthSystem.ts` |
| Take health off someone (the disguise if they wear one, else milk, then health) | `takeDamage` | `server/src/systems/HealthSystem.ts` |
| Write a schema field only when changed | the local `set` helper | `server/src/rooms/NiddyRoom.ts` |
| Send a round event to everyone / to some | `NiddyRoom.sendEvent`, `NiddyRoom.sendTo` | `server/src/rooms/NiddyRoom.ts` |
| Send an event located at a prop that may be a copy or decoy | `NiddyRoom.sendPropEvent` | `server/src/rooms/NiddyRoom.ts` |

## Client

| Need | Use | In |
|---|---|---|
| Show a message, feed line or prompt | `Hud.flashNotice`, `Hud.feed`, `Hud.setPrompt` | `client/src/ui/Hud.ts` |
| Ask yes / no | `Confirm.ask` | `client/src/ui/Dialogs.ts` |
| Menu sounds and controller taps | nothing to do: `MenuNav` reports them; `nav.tell(kind)` for keys a layer handles itself | `client/src/fx/MenuAudio.ts` |
| A new overlay with controls | register a `NavLayer` with `MenuNav` | `client/src/ui/MenuNav.ts` |
| Key or button hint text | `actionTok`, `renderRich` with `bindings` | `client/src/ui/glyphs.ts`, `client/src/input/bindings.ts` |
| Keyboard vs controller right now | `inputDevice` | `client/src/input/device.ts` |
| Get a DOM element by id | `el` | `client/src/ui/dom.ts` |
| Play a sound or particle burst | `Effects` | `client/src/fx/Effects.ts` |
| Animate a character | `CharacterRig` | `client/src/player/CharacterRig.ts` |
| Draw a person or an animal | `skinnedModel`, `fleshMaterial` | `client/src/render/flesh.ts` |
| Show our own hands, cut from that body | `bodyPiece` | `client/src/render/flesh.ts` |
| Put a rider in the saddle, boots in the stirrups, hand on the reins | `seatRider`, `holdOn` | `client/src/player/riding.ts` |
| Turn a hierarchy of plain shapes into one skinned mesh (fallback) | `bakeSkinned` | `client/src/player/bakeSkinned.ts` |
| Draw an animal between server snapshots | `AnimalTrack` | `client/src/world/AnimalTrack.ts` |
| See our own whole body in first person | `RiderView` | `client/src/player/riding.ts` |
| See our own arms, seated at a cow | `MilkerView` | `client/src/player/milking.ts` |
| First-person hands (downed, crawling) | `CrawlHands` | `client/src/player/CrawlHands.ts` |
| The hunter's own view of a stun (view, club, hand, stars) | `DazedView` | `client/src/player/dazed.ts` |
| Convert filtered state to client shapes | `seenPlayer`, `makeMe`, `entityAsPlayer` | `client/src/networking/views.ts` |
| Current server tick | `ServerClock` | `client/src/networking/ServerClock.ts` |
| Get a modelled geometry (null: draw the code-built shapes) | `modelGeometry` | `client/src/assets/modelLibrary.ts` |
| Make something cast or stay out of shadows | `ShadowRig.addFarm`, `addSolid` | `client/src/world/ShadowRig.ts` |
| Keep an animal's feet on the ground | `Legs` | `client/src/world/gait.ts` |
| Make a plant sway | `WIND_GLSL` | `client/src/render/wind.ts` |
| Follow the weather | `weather` uniforms, `rainIntensity(tick)`, `wetness(tick)` | `client/src/render/weather.ts` |
| Know whether a spot is under a roof, in a shader | `airGlsl()` | `client/src/world/Mist.ts` |
| Quality-dependent rendering | `QUALITY_PRESETS` | `client/src/core/quality.ts` |
| Load an optional model with a fallback | `AssetLoader` | `client/src/assets/AssetLoader.ts` |

## Tests

| Need | Use | In |
|---|---|---|
| A headless player that predicts and reconciles like the browser | the bot in `netBot.ts` | `tests/support/netBot.ts` |
| Walking routes over the farm | the route data | `tests/routes.ts` |
| A small level for physics tests | the fixture level | `tests/fixtures/testLevel.ts` |
| Chromium launch flags (GPU / SwiftShader) | the shared args | `tests/browserArgs.ts` |
