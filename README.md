# Orbit Forge

A touch-first rocket builder and spaceflight game. Build a vehicle, fly it, and bring the booster home.

The playable build is a static site. On GitHub Pages it is served at [https://kyleoneill5.github.io/orbit-forge/](https://kyleoneill5.github.io/orbit-forge/).

## Play

```bash
npm install
npm run dev
```

Open the local URL. On a phone, add it to the home screen after the first load. The service worker then keeps it available offline.

Sandbox opens the catalog. Career unlocks parts through missions. Settings includes **Realistic landings**. That switch is off by default, so boosters can hover. Turn it on and the engines refuse to throttle below the real floor, so a landing has to be a timed hoverslam.

A program code in Settings, or the query `?owner=NEILL5`, unlocks the five secret vehicles on that device. Each one still plays its first-open state from the hangar.

## Fleet

Visible names are original.

- **Falcon 9** is a nine-engine reusable booster with grid fins, landing legs, an upper stage, a fairing, and a crew capsule option. It can fly back to a pad or the Of Course I Still Love You barge.
- **Falcon Heavy** is the triple-core version.
- **Super Heavy** and **Starship** are the heavy booster and the steel ship: hot staging, a tower with catch arms, and propellant transfer.

## Scripts

- `npm test` checks the flight model, the fleet masses, and the solar system.
- `npm run build` writes `dist/` for GitHub Pages (`/orbit-forge/`).
- `npm run build:native` writes a relative `dist/` for the iOS bundle.

The App Store steps are in [APP_STORE.md](APP_STORE.md). The privacy page is [public/privacy.html](public/privacy.html).
