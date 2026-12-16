# Orbit Forge and Spaceflight Simulator: an honest comparison

This comparison comes from playing Orbit Forge (desktop keyboard and mouse, plus an emulated iPhone 17 Pro Max touch screen through Playwright) and from Spaceflight Simulator's public wiki and store pages. I did not have a physical iPhone, so the touch results come from emulated touch events (CDP), not real fingers. Each row says Better, Equal or Worse, and the notes say why.

## What we tested, and how

`npm run playtest` flies the game in a real browser on desktop and on mobile touch. It covers:

- every flight control;
- the builder;
- the rocket picker for every preset and secret;
- manual staging, then flying the spent booster home;
- autopilot ascent to orbit;
- Falcon Heavy and Starship missions;
- all five secret vehicles.

It fails on any console error, any hard landing, and any orbit outside Pe > 100 km / Ap < 400 km. `npm test` runs the same physics headless: full missions for Falcon (Of Course I Still Love You landing), Falcon Heavy (two boosters to the zone and one to the deck), and Starship (hot staging and a tower catch).

## Side by side

| Area | Spaceflight Simulator | Orbit Forge | Result |
| --- | --- | --- | --- |
| Flying feel | Simple rotate, throttle and stage. Very forgiving | Throttle, steering with visible engine gimbal, SAS modes, RCS, time warp with physics limits, map, camera zoom and pan, pause. Keys are timed in real time, so a quick tap still counts at low frame rates | Equal. Steering is a little heavier than SFS because the rocket turns on its engines, not on a magic torque |
| Staging | Detach and fire the next stage | The spent stage falls away with its own momentum. The upper engine lights after a short delay. Starship hot-stages with vent flames. Every recoverable booster gets its own flight computer. Switching between craft never cuts a burn: the stage you leave keeps its throttle and heading, and its plume is still lit when you come back | Better |
| Booster recovery | Not a core feature. You fly it yourself if you want | Boost-back, entry burn, landing burn, Of Course I Still Love You drone ship downrange, landing-zone returns for early or side boosters, and Mechazilla catches. You can switch to the booster and take over at any time | Better. This is the strongest reason to play Orbit Forge instead |
| Rocket looks | Flat illustrated parts | Metal tanks with shading and welds, a clamshell ogive fairing, a nine-engine cluster and a large-cluster base with gimballing bells, a Starship-style ship with a nose, flaps, hex heat-shield tiles on the windward side and a hot-stage ring | Better, but still 2D. The tiles read as tiles only when zoomed in. From far away they are a dark half |
| Exhaust | Simple flame sprite | White-yellow core fading to orange; translucent envelopes that widen with altitude and balloon in vacuum; shock diamonds low in the air; merged columns for engine clusters; steam and dust at the pad; a heat-shimmer ripple behind the flame. The flame stops at the deck instead of shining through the ground | Better. The heat shimmer is a simple strip offset, not true refraction |
| Builder | Mature drag, snap, symmetry and blueprints | Drag, snap, rotate, flip, delete, symmetry, undo, auto-staging, saved designs, mass, TWR and delta-v | Equal. SFS's builder is more polished and has community sharing |
| Content and progression | Career with many per-world achievements, large community | 18 chained missions, 8 contracts, 22 bodies and five secret vehicles | Worse on community: there is no blueprint sharing or online community. Equal on single-player content |
| Physics scale | Small planets, quick orbits | Also small: Earth radius 400 km, so orbital speed is about 1.6 to 2 km/s. The HUD marks it as scaled | Equal |
| Performance | Runs well on old phones | Canvas 2D. Smooth on a modern desktop and phone. In headless software rendering it runs at about 10 fps, and the game stays correct there | Probably Worse on very old phones. Not measured on real hardware |
| Sound | Recorded effects and music | Synthesized engine roar, staging, explosion and music | Worse. It is clearly synthesized |
| Mobile UI | Built for phones first | 44 px+ touch targets, safe areas, a throttle slider, hold-to-steer buttons, pinch zoom and pan | Equal in our emulated runs. Not yet tested by hand on a physical iPhone |

## Where Orbit Forge is still weaker

- No community or blueprint sharing.
- Sound is synthesized.
- The tiles, plumes and shimmer are 2D effects. They look good up close and at liftoff. In vacuum the exhaust balloon is convincing, but a far zoom loses detail.
- Touch was tested only with emulated touch, not by hand on an iPhone.
- If you fly a booster yourself and crash it, the "Vehicle lost" card offers "Fly the other craft". It works, but it is one extra tap.

## Bottom line

Orbit Forge beats Spaceflight Simulator on rocket realism: staging, booster recovery, hot staging, tower catches, engine gimbal and exhaust. It is about even on controls, building and content. It is worse on community, sound and proven old-device performance.

Hover landings are on by default. Realistic landings start off. The visible names are original: Falcon 9, Falcon Heavy, Starship, Starship, Of Course I Still Love You and Mechazilla.

## Why orbit speed is about 1.6 km/s

Earth's radius here is 400 km, not 6,371 km, and surface gravity stays 9.81 m/s². At 220 km altitude, r = 620 km, so circular speed is sqrt(mu / r), about 1.59 km/s. Smaller worlds are what let a launch, a recovery, a transfer and a landing all fit in one sitting.
