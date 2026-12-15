# Orbit Forge on the App Store

Orbit Forge is a self-contained game. The iOS build packages the same files as the website. It does not load a remote page, and it does not collect data.

## Listing

- **Name:** Orbit Forge
- **Subtitle:** Build rockets. Fly them home.
- **Category:** Games → Simulation
- **Age:** 9+
- **Price:** free, no in-app purchases

### Description

Build a rocket from tanks, engines, fins, and landing gear, then fly it. Orbit Forge is a touch-first spaceflight game: stage a multi-stage vehicle, steer through the atmosphere, and coast onto an orbit you can see on the map.

The fleet includes a nine-engine reusable booster with grid fins and landing legs, a triple-core heavy lifter, and a steel ship that stages hot and comes back to a tower. Land on a pad, a barge, or the tower arms. Then leave Earth for the Moon, Mars, and the worlds beyond.

A campaign unlocks parts. A sandbox opens the whole catalog. Five secret vehicles stay locked until you earn them.

Nothing leaves the device. Progress is saved locally.

### Keywords

rocket, space, orbit, builder, simulator, planets, moon, mars

### Privacy nutrition label

Data Not Collected.

Privacy policy URL: the in-app page `privacy.html`, also published with the web build.

### Review notes

This is a complete offline game rendered on the device with WebGL. It is not a wrapped website. All scripts, shaders, and icons are in the app bundle. There is no account, no analytics, and no external content required to play. Touch controls cover building and flight. Haptics use the system vibration API when the device allows it. The status bar is hidden during play.

## What you need

1. An Apple Developer Program membership.
2. A Mac with a current Xcode.
3. This repository, with Node.js 22.

## Build the web bundle

From the repository root:

```bash
npm ci
npm run build:native
```

`build:native` writes a relative-path `dist/` so the files load from the app bundle rather than from GitHub Pages.

## iOS project

The `ios/` directory is a Capacitor project. Config is `capacitor.config.json`. The app id is `com.kyleoneill.orbitforge`.

On a Mac:

```bash
npm ci
npm run build:native
npx cap sync ios
open ios/App/App.xcworkspace
```

If `ios/` is missing:

```bash
npx cap add ios
npx cap sync ios
```

## Signing

1. In Xcode, select the App target.
2. Signing & Capabilities → Team: your Apple Developer team.
3. Bundle identifier: `com.kyleoneill.orbitforge` (or one you own).
4. Set a version and a build number.

## Icons and launch screen

Icon masters are in `public/icons/` and `resources/icon.png`. The launch screen is the Capacitor splash on `#050608`. To regenerate the Xcode asset catalog from the 1024 master on a Mac:

```bash
npx @capacitor/assets generate --ios
```

## App Store Connect

1. Create an app with the same bundle id.
2. Upload a build from Xcode (Product → Archive → Distribute).
3. Paste the description above.
4. Add iPhone screenshots from a device or simulator. The 6.9-inch and 6.5-inch sets are required for a current iPhone.
5. Privacy: Data Not Collected. Point the privacy URL at the hosted `privacy.html`.
6. Age rating: no unrestricted web access, no gambling, infrequent cartoon or fantasy violence (vehicle explosions).
7. Submit for review.

Encryption: the app only uses HTTPS that the system provides. In Info.plist, `ITSAppUsesNonExemptEncryption` can be NO.

Do not submit from this environment. A Mac, a signing certificate, and App Store Connect are required.
