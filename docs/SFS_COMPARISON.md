# Orbit Forge and Spaceflight Simulator

Checked against the public Spaceflight Simulator wiki (parts category lists 81 items; engines page lists seven liquid engines plus RCS; career achievements are per-body copies of altitude, space, orbit, landing, docking, and return). Counts below are from this repository.

| Area | Spaceflight Simulator | Orbit Forge | Result |
| --- | --- | --- | --- |
| Building | Drag parts, symmetry, rotate, stage, blueprints | Snap within 22 m, symmetry, rotate, flip, undo, auto-stage, designs saved on the device, live mass, thrust-to-weight, and vacuum delta-v | Equal |
| Parts | 81 catalog items. Seven liquid engines plus RCS and solids | 103 parts in 8 categories: 15 command, 23 tanks, 18 engines, 15 structure, 18 aero, 4 ground, 6 power, 4 control. Engines cover kerolox, methalox, hypergol, solid, ion, aerospike, nuclear, and fusion. Grid fins, a hot-stage ring, and five secret vehicles are included | Better |
| Physics and orbits | 2D gravity, drag, heat, patched conics, spheres of influence, time warp | The same model, plus a throttle floor that is off unless Settings → Realistic landings is on. Tests cover a stable orbit, a barge landing, a tower catch, and a Moon landing | Better |
| Solar system | Inner planets and their moons are the core set | 22 bodies: Sun, Mercury, Venus, Earth, Moon, Mars, Phobos, Deimos, Jupiter, Io, Europa, Ganymede, Callisto, Saturn, Titan, Enceladus, Rhea, Uranus, Titania, Oberon, Neptune, Triton. Each has gravity. Atmospheres are set where the world has one | Better |
| Controls | Throttle, rotation, stage, warp, map | Stick, throttle, stage, SAS, landing gear, warp, map, and a flight Save / Load | Equal |
| Graphics | Flat illustrated parts and planets | WebGL2 lit metal, an equirectangular planet atlas (ocean, land, ice, clouds, sun glint, city lights), kerolox-orange and methalox-blue plumes, shock-diamond bars in thick air, a plume that widens as the air thins, liftoff steam, landing dust, and explosion particles. See `preview/` | Better than the flat look. Not a photograph |
| Sound | Engine, staging, explosion, music | Throttle-driven engine noise that follows the plume, a staging hit, an explosion, a success chime, and a music bed. All synthesized in `src/audio.js`, so the game stays offline | Equal on the events. The tones are synthesized |
| Missions and progression | Career achievements repeat altitude, orbit, landing, and docking per world. The free list is 22 templates | 18 chained missions and 8 contracts (26 goals), plus five secret unlocks. The chain adds a pad return, a barge landing, a tower catch, hot-stage recovery, propellant transfer, and an outer-planet tour | Better |
| Fun | Sandbox building and crashes | Sandbox plus hover landings (default), a realistic-landing switch, barge and tower recoveries, camera shake, quicksave, and the secret hangar | Better |

Hover is the default. Realistic landings starts off. Visible names stay original: Aether 9, Aether Heavy, Colossus, Vanguard, Iron Deck, Talon Tower. The owner code `NEILL5` (Settings, or `?owner=NEILL5`) unlocks the five secret vehicles on that device.
