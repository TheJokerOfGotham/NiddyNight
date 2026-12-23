# Art direction

The look every model, material and light in NiddyNight is made to. How assets are made is in
[ASSET_PIPELINE.md](ASSET_PIPELINE.md); the interface has its own standard ([DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)).

**In one line:** a hand-made storybook farm at midnight. Chunky, worn, slightly crooked things, cold
moonlight outside, small pools of amber light inside.

## Shape

- Low-poly and deliberate: a clear silhouette first, then two or three details that say what it is
  (a latch, a handle, hoops, a drawer gap). No detail that can't be seen from 3 m.
- Chunky: slightly oversized edges, handles and legs. Nothing thinner than 2 cm.
- Bevelled: every edge a hand could touch has a small bevel (5 to 20 mm) that catches the light. No raw cubes.
- Hand-made: planks differ a little in tone and length; old wooden things lean by a degree or two.
- Round things have 10 to 16 sides and smooth shading; everything else is flat shaded.

## Colour

The palette is `C` in `shared/src/map/furniture.ts`; new tones are mixed from it. Low saturation, dark to mid values.

| Role | Colours |
|---|---|
| Structure | plank browns, weathered siding, stone and concrete greys |
| Farm accents | barn red, tractor red, hay yellow, faded blue drum, bottle green |
| Household | cream enamel, faded plum and brick fabrics, terracotta |
| Light | warm amber `#ffb46a` indoors, cold blue-white moon outdoors |
| Reserved | bright red/green state lamps (gameplay). Never decorate with saturated red or green light |

One accent per object. Pure white and pure black are never used.

## Surface

One shared material: vertex colour × a greyscale detail pattern (planks, metal, fabric…). Shading is
baked into the vertex colours: dark in corners and under things, a little lighter on worn edges.
No gloss, normal maps, transparency or per-object materials.
Living bodies have a material of their own (`flesh.ts`): the same kind of patterns (fur, cloth, leather, hair) laid on without uvs, with
relief from Medium up and a soft shine on High. Skin is plain; it gets its life from the colours of the model.

## Light and air

- The moon casts the shadows; its direction reads on every roof and tree. On High the three nearest lamps
  throw furniture shadows too, but never a character's: a shadow round a corner would exist on High only.
- Each building has a few warm lamps; the light falls off before the corners, so there is somewhere to hide.
- Every graphics setting is equally dark (mean brightness within about 10%), because hiding depends on it.
- Fog closes the distance in the horizon colour. Tree line, silos and roofs read as silhouettes.
- Bloom only on lamps and the moon. The haze round a lamp or window is `LampGlow`, faint and the same on every setting.
- Weather changes the mood, never the light: overcast and rain are as bright as a clear night.
- Mist stays below the knee. Only the map gets wet, never a prop: nothing may tell a copy from an original.

## Characters

- **Survivors are cowboys:** black flat-brimmed hat with a feather, thick moustache, poncho with cream bands, bare
  forearms, leather gloves, brown trousers with turn-ups, boots, no weapon. The player's colour is the poncho and the feather.
- **The hunter** is the dark opposite: long coat with a torn hem and cape, collar up, a wide hat pulled low, a gaunt grey
  face with a scar through one eye, embers behind slitted lids, a rag over the mouth, a spiked club.
- **The dog** is a tricolour beagle, **the cows** black-and-white Holsteins (each with its own patches), **the horses**
  saddled and bridled, each with its own coat.
- **One skin, real proportions:** no joint shows a seam or a ball. Check a silhouette against photographs, not memory.
- **Faces are sculpted, not assembled:** one skin with brow, sockets, nose, cheeks, lips and jaw, coloured from
  corner to corner, and eyeballs behind lids (`blender/scripts/face.py`).
- The pickup is a joke and has to look like one: four odd wheels, loose parts that flap, repairs with whatever was lying about.

## What gameplay needs from the art

- A prop, its copy and a decoy are the same geometry, material and light. Never a tell.
- A model fills the space its collision takes (checked by `npm run test:models`).
- Paths, doors, stations, cages and gates are recognisable at 20 m in the dark.
- Decoration never looks like a prop that could be a player, or like something to interact with.
- Grass, weeds and crops never hide more than they did: corn is the only plant that is cover.

## Avoid

Neon, heavy bloom, gradients for their own sake, random clutter, glossy plastic, realistic
textures next to flat ones, mixed scales, and detail that shimmers at a distance.
