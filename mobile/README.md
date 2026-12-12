# FRAGLINE — mobile shells (Android + iOS)

Both shells are [Capacitor](https://capacitorjs.com) projects that wrap **the same
web client** the desktop and browser builds use. There is no second game: the
shell supplies a native window, lifecycle hooks and packaging, and
`client/` remains the single implementation of the game.

```
mobile/
  capacitor.config.json     shared shell config (app id, colours, schemes)
  android/                  generated Android Studio project (Gradle)
  ios/                      generated Xcode project (Swift)
  www/                      build output — generated, not committed
```

## Status — verified vs. not verified

| Item | State | Evidence |
| --- | --- | --- |
| Capacitor project generation | **verified** | `npx cap add android`, `npx cap add ios` both succeeded |
| Web bundle assembled (`mobile/www`) | **verified** | `scripts/build-mobile.mjs` asserts 12 required files |
| Assets synced into the native projects | **verified** | `npx cap sync android` copies into `app/src/main/assets/public` |
| Android icons, splash, themes, manifest, network policy | **written, not compiled** | no JDK/Android SDK in this environment |
| Android APK / AAB | **not built** | `java`, `gradle`, `ANDROID_HOME` all absent |
| iOS project, Info.plist, audio-session + lifecycle Swift | **written, not compiled** | requires macOS + Xcode |
| iOS IPA / TestFlight | **not built** | Apple signing is impossible on Linux |

Nothing here is claimed to run on a device until someone builds it on the
toolchain described below.

## Build the Android package

Prerequisites: JDK 17+, Android SDK (platform 35 + build tools), Gradle comes
from the wrapper.

```bash
node scripts/build-mobile.mjs --platform android   # assemble mobile/www
cd mobile
npm install
npx cap sync android

# debug APK
cd android && ./gradlew assembleDebug
#   -> app/build/outputs/apk/debug/app-debug.apk

# release App Bundle for Play
./gradlew bundleRelease
#   -> app/build/outputs/bundle/release/app-release.aab
```

Release signing (never commit a keystore):

```bash
keytool -genkeypair -v -keystore fragline-release.jks -alias fragline \
        -keyalg RSA -keysize 4096 -validity 10000
```

then either add a `signingConfigs` block in `android/app/build.gradle` reading
`FRAGLINE_KEYSTORE`, `FRAGLINE_KEY_ALIAS`, `FRAGLINE_KEYSTORE_PASSWORD` from the
environment, or pass them to `bundletool`. The project contains **no keystore
and no credentials**; the repository has never held any.

## Build the iOS package

Prerequisites: macOS with Xcode 15+, CocoaPods (`brew install cocoapods`), and
an Apple Developer team.

```bash
node scripts/build-mobile.mjs --platform ios
cd mobile
npx cap sync ios
npx cap open ios     # opens App.xcworkspace in Xcode
```

In Xcode: select the `App` target → *Signing & Capabilities* → choose your
team and a unique bundle identifier (default `dev.fragline.app`). Archive →
Distribute App → App Store Connect (TestFlight) or Ad Hoc.

What Apple requires that this repository cannot provide:

* **A paid Apple Developer Program membership** (99 USD/year) — free accounts
  cannot use TestFlight or the App Store.
* **A Distribution certificate + provisioning profile** tied to the bundle id.
* **App Store review** — games need an age rating, a privacy manifest
  (`PrivacyInfo.xcprivacy`) declaring data collection, and a support URL.
* **Encryption declaration** — already answered in `Info.plist`
  (`ITSAppUsesNonExemptEncryption = false`; the game uses only standard TLS).

Signing is performed by Xcode with the team's certificate. There is no way to
sign, notarise or sideload an iOS build from Linux, and this project does not
pretend otherwise.

## First launch on a phone

The app ships without a server address because there is no default host. On
first run the boot screen reports that it cannot connect and shows a
**server address** field. Enter the host of a running FRAGLINE server, for
example:

```
192.168.1.20:3000
```

The address is remembered (`localStorage`), so it is asked for once. Internet
play should point at a `wss://` endpoint behind TLS.

## Behaviour that is wired deliberately

* **Orientation** — `android:screenOrientation="fullSensor"`, all four
  orientations on iPad. The layout reflows through `client/src/lifecycle.js`
  and the `html[data-orientation]` CSS hooks; the activity is never recreated
  mid-match because every relevant `configChanges` flag is declared.
* **Suspend/resume** — `AppDelegate.swift` forwards native suspend/resume and
  audio interruptions to the web client as DOM events
  (`fragline-native-suspend`, `fragline-audio-interrupt`, …), which
  `client/src/lifecycle.js` already handles.
* **Audio session** — `AVAudioSession` is set to `.playback` so the ring/silent
  switch does not mute the game, and the session is reactivated after an
  interruption.
* **Controls** — touch controls are on by default on touch devices, with a
  drag-to-move / resize layout editor (pause menu → *Edit touch layout*).
  Gamepads and Bluetooth keyboards are detected automatically.
* **Battery** — `settings.battery` caps the frame rate, lowers the resolution
  scale and disables dynamic resolution; graphics presets `verylow`→`ultra`
  are chosen from a hardware probe on first run.
* **Networking** — the Android network security config permits cleartext so a
  LAN host reachable over `ws://` works; iOS uses `NSAllowsLocalNetworking`
  plus `NSLocalNetworkUsageDescription` for the iOS 14+ local-network prompt.
* **No service worker inside the app** — `main.js` skips registration when
  `window.fraglineConfig.native` is set, so an app update can never be pinned
  to stale cached assets.
