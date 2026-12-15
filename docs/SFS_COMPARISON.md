# Orbit Forge and Spaceflight Simulator

Checked against the public Spaceflight Simulator wiki (parts category lists 81 items; engines page lists seven liquid engines plus RCS; career achievements are per-body copies of altitude, space, orbit, landing, docking, and return). Counts below are from this repository.

| Area | Spaceflight Simulator | Orbit Forge | Result |
| --- | --- | --- | --- |
| Building | Drag parts, symmetry, rotate, stage, blueprints | Snap within 22 m, symmetry, rotate, flip, undo, auto-stage, designs saved on the device, live mass, thrust-to-weight, and vacuum delta-v | Equal |
| Parts | 81 catalog items. Seven liquid engines plus RCS and solids | 103 parts in 8 categories: 15 command, 23 tanks, 18 engines, 15 structure, 18 aero, 4 ground, 6 power, 4 control. Engines cover kerolox, methalox, hypergol, solid, ion, aerospike, nuclear, and fusion. Grid fins, a hot-stage ring, and five secret vehicles are included | Better |
| Physics and orbits | 2D gravity, drag, heat, patched conics, spheres of influence, time warp | The same model, plus a throttle floor that is off unless Settings → Realistic landings is on. Tests cover a stable orbit, a barge landing, a tower catch, and a Moon landing | Better |
| Solar system | Inner planets and their moons are the core set | 22 bodies: Sun, Mercury, Venus, Earth, Moon, Mars, Phobos, Deimos, Jupiter, Io, Europa, Ganymede, Callisto, Saturn, Titan, Enceladus, Rhea, Uranus, Titania, Oberon, Neptune, Triton. Each has gravity. Atmospheres are set where the world has one | Better |
| Controls | Throttle, rotation, stage, warp, map | Stick, throttle, stage, SAS, landing gear, warp, map, and a flight Save / Load | Equal |
| Graphics | Flat illustrated parts and planets | Lit metal cylinders with a specular streak, dark joints, and flared engine bells. Aether 9's exhaust is an orange column as wide as the engine, with a white-hot core, shock-diamond bands, and bloom on the vehicle and the pad. Methalox plumes are blue-violet. Liftoff steam is a field of noise-textured puffs lit by the flame. The pad is concrete with a lattice tower. From orbit: a starfield, a blue scattering limb, and an Earth atlas with clouds. See `preview/` | Better |
| Sound | Engine, staging, explosion, music | The engine is a roar: lowpassed rumble, a band-passed body, highpassed crackle, and a sub oscillator, all following the throttle. Methalox sits higher than kerolox. Staging, explosion, success, and a music bed are separate. Synthesized in `src/audio.js` so the game stays offline | Better than a single tone. Still synthesized, built as a rumble |
| Missions and progression | Career achievements repeat altitude, orbit, landing, and docking per world. The free list is 22 templates | 18 chained missions and 8 contracts (26 goals), plus five secret unlocks. The chain adds a pad return, a barge landing, a tower catch, hot-stage recovery, propellant transfer, and an outer-planet tour | Better |
| Fun | Sandbox building and crashes | Sandbox plus hover landings (default), a realistic-landing switch, barge and tower recoveries, camera shake, quicksave, and the secret hangar | Better |

Hover is the default. Realistic landings starts off. Visible names stay original: Aether 9, Aether Heavy, Colossus, Vanguard, Iron Deck, Talon Tower. The owner code `NEILL5` (Settings, or `?owner=NEILL5`) unlocks the five secret vehicles on that device.

## Why orbit speed is about 1.6 km/s

Earth's radius here is 400 km, not 6,371 km, and surface gravity stays 9.81 m/s². Circular speed is sqrt(gR) ≈ 2.0 km/s. At 220 km altitude, r = 620 km, so circular speed is sqrt(μ/r) ≈ 1.59 km/s. A real Earth orbit at that height is about 7.8 km/s because the real planet is much larger. The HUD labels the figure "Speed · scaled" above 80 km. It is the speed inside this scale. The smaller worlds are what let a launch, a transfer, and a landing fit one sitting. Builder delta-v uses the same scale.
