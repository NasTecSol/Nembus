# Nembus Mobile POS (`apps/pos-mobile`)

Dedicated Capacitor 6 native wrapper for Nembus Mobile POS on **iOS** and **Android**. It packages the Angular `mobile-production` bundle (`apps/frontend/dist/mobile`) together with the embedded Go SQLite/gRPC mobile engine (`apps/mobile-engine`) compiled via `gomobile bind`.

---

## 1. Prerequisites

| Tool | Minimum Version | Notes |
| --- | --- | --- |
| **Node.js & npm** | Node 22+ | Used for Angular (`apps/frontend`) and Capacitor CLI (`apps/pos-mobile`) |
| **Go** | Go 1.25+ | Matches `apps/mobile-engine/go.mod` |
| **gomobile & gobind** | Latest | `go install golang.org/x/mobile/cmd/gomobile@latest && go install golang.org/x/mobile/cmd/gobind@latest && gomobile init` |
| **macOS + Xcode + CocoaPods** | Xcode 15+, iOS 14.0+ | Required for building `NembusMobileEngine.xcframework` and running iOS builds |
| **Android Studio + SDK + NDK** | API 24+ (minSdk 24) | Set `ANDROID_HOME` (or `ANDROID_SDK_ROOT`) and install NDK for `gomobile bind -target=android` |

---

## 2. Reproducible Go Mobile Engine Build

The embedded Go engine is compiled into platform-native libraries using `apps/mobile-engine/scripts/build-mobile-engine.sh`:

```bash
# Build both iOS XCFramework and Android AAR (requires macOS + Xcode + Android SDK/NDK)
./apps/mobile-engine/scripts/build-mobile-engine.sh all

# Build only iOS XCFramework (macOS only)
./apps/mobile-engine/scripts/build-mobile-engine.sh ios

# Build only Android AAR (macOS or Linux with ANDROID_HOME/NDK)
./apps/mobile-engine/scripts/build-mobile-engine.sh android
```

Generated native artifacts (excluded from Git):
- **iOS:** `apps/pos-mobile/ios/App/Frameworks/NembusMobileEngine.xcframework`
- **Android:** `apps/pos-mobile/android/app/libs/nembus-mobile-engine.aar`

To verify the pure-Go engine tests locally without native toolchains:

```bash
cd apps/mobile-engine
go vet ./...
CGO_ENABLED=0 go test -count=1 ./...
```

---

## 3. Angular Mobile Build & Capacitor Sync

### Step 1: Build the Angular mobile production bundle

From `apps/frontend`:

```bash
cd apps/frontend
npm ci --legacy-peer-deps
npm run build:mobile
```

Or from `apps/pos-mobile`:

```bash
cd apps/pos-mobile
npm install
npm run build:web
```

This outputs the optimized bundle to `apps/frontend/dist/mobile`, which matches `webDir` in `apps/pos-mobile/capacitor.config.ts`.

### Step 2: Sync web assets and native plugins into iOS & Android

```bash
cd apps/pos-mobile
npx cap sync
```

To open the native IDE directly after syncing:

```bash
# Sync and open Xcode
npm run cap:ios

# Sync and open Android Studio
npm run cap:android
```

---

## 4. `.gitignore` Binary Policy

Compiled native binaries, CocoaPods, Gradle caches, and local SQLite files are **intentionally excluded from Git** in the repository root `.gitignore`:

- `*.xcframework`, `*.framework`, `*.dSYM`
- `*.aar`
- `*.db`, `*.db-shm`, `*.db-wal`
- `apps/pos-mobile/ios/App/Pods/`
- `apps/pos-mobile/ios/App/build/`
- `apps/pos-mobile/android/app/src/main/jniLibs/`
- `apps/pos-mobile/android/.gradle/`
- `apps/pos-mobile/android/build/`
- `apps/pos-mobile/android/app/build/`

Do **not** force-add (`git add -f`) `.xcframework`, `.aar`, or `.db` artifacts. Always reproduce them via `./apps/mobile-engine/scripts/build-mobile-engine.sh` locally or via the `native-mobile-sync` job in `.github/workflows/mobile-build.yml` (triggered on `workflow_dispatch` or `v*` release tags).

---

## 5. Native Device Handoff Checklist

Before cutting a release or handing off to QA/field engineers, verify every item below on target hardware:

- [ ] **iOS Simulator**: Launch via `npm run cap:ios`, verify Go mobile engine binds on `127.0.0.1` loopback, UI renders cleanly in both English (`dir="ltr"`) and Arabic (`dir="rtl"`) with safe-area insets.
- [ ] **Android Emulator**: Launch via `npm run cap:android`, verify loopback HTTP communication (`androidScheme: 'http'`, `allowNavigation: ['127.0.0.1']`), bottom navigation bar, cart drawer bottom sheet, and sync drawer counters.
- [ ] **Physical Bluetooth / LAN ESC/POS Thermal Printer**: Pair a 58mm/80mm thermal printer (Bluetooth SPP/BLE or LAN port `9100`), complete a checkout, and confirm ESC/POS receipt + ZATCA Phase 2 TLV QR prints cleanly with Arabic/English text.
- [ ] **ML Kit Barcode Scanner**: Grant camera permission on a physical device, scan EAN-13 / Code 128 product barcodes via `@capacitor-mlkit/barcode-scanning`, and verify instant cart addition.
- [ ] **Cold-Start Offline Login & Sync Recovery**:
  1. Complete initial online branch clone and sign in.
  2. Force-quit the app and enable Airplane Mode.
  3. Cold-start the app offline, log in with cached credentials, complete a retail/restaurant order, and verify it queues in the Sync Drawer (`Pending` count increments).
  4. Disable Airplane Mode, verify automatic or manual `Sync Now` drains the outbox to `Synced` with zero duplicate orders.
  5. Test expired JWT handling: confirm `MobileReauthModalComponent` prompts for online re-authentication without losing queued offline orders.
- [ ] **TestFlight / Google Play Internal Testing**:
  1. Trigger `.github/workflows/mobile-build.yml` via `workflow_dispatch` or a `v*` tag to verify `mobile-engine-test`, `frontend-mobile-verify`, and `native-mobile-sync`.
  2. Archive signed `.ipa` in Xcode and upload to **App Store Connect -> TestFlight**.
  3. Build signed `.aab` in Android Studio (`./gradlew bundleRelease`) and upload to **Google Play Console -> Internal Testing**.
