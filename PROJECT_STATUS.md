# TeleDrive — Project Status

Updated: 2026-12-24. Read *Verification* before relying on R2 or on Folder Sync for Android.

> **Historical snapshot:** this document records the 0.1.7 development state on 24 December 2026. It is not the live status of the repository. The current `main` branch contains version 0.1.8. Statements below about no Git remote, no push, or no GitHub Actions run are historical.

**Round 3 (2026-12-24):** video streaming, thumbnails, Customize in the packaged app, and APK size. Results are under *Round 3 results* below. Sections about earlier rounds are unchanged unless they were wrong.

## Baseline and target

| Item | Value |
| --- | --- |
| Supplied baseline | TeleDrive 0.1.6 (zip archive; no `.git`, no remote, no tags) |
| Baseline commit | `3567a63` on branch `main` ("Baseline: TeleDrive 0.1.6 as supplied") |
| Working branch | `feature/teledrive-0.1.7` (local only) |
| Target version | 0.1.7 (next patch after the 0.1.6 archive) |
| Android versionCode | 1007 (major × 1000000 + minor × 1000 + patch) |
| Git remote | none configured; nothing has been pushed |
| Tags | none; no release tag has been created |
| Latest GitHub release | not checked: no remote and no GitHub account linked in this session |

The supplied archive had no `.git` directory. The baseline commit was created from the supplied tree so that every later change can be reviewed against it.

## Architecture summary

- **Frontend:** React 19, TypeScript, Vite, Tailwind, Zustand 5, i18next. The Telegram client (GramJS) runs inside the WebView.
- **Native:** Tauri v2 Rust core in `src-tauri/src/lib.rs`. Android Kotlin code is in `src-tauri/gen/android/`.
- **Storage:** files are Telegram messages in a private channel. The folder tree and catalog are an index saved in that channel. Uploads go through `src/lib/telegram/uploader.ts` and `src/lib/upload/uploadManager.ts`.
- **Folder Sync (new in 0.1.7):** `src/lib/folderSync/`. One-way: a folder on the device → a TeleDrive folder. On Android it reads folders chosen with the system folder picker.
- **Android background (new in 0.1.7):** uploads keep running in the WebView, where the Telegram session lives. A `dataSync` foreground service keeps the page awake while files are sent. Page side: `src/lib/native/`, `src/lib/transfers/`, `src/components/BackgroundServices.tsx`. Native side: the Kotlin files next to `MainActivity.kt`, called through one allow-listed Rust command (`native_bridge.rs`).
- **Customize:** `src/stores/brandStore.ts` → `src/lib/branding/brandCss.ts` → CSS variables. The Tailwind `blue-*` classes follow the chosen primary colour.
- **Languages:** resources for 12 locales are in `src/i18n/locales/`. The language picker offers English and বাংলা only (`SUPPORTED_LANGUAGES` in `src/i18n/index.ts`).

## Build environment

| Item | CI (`.github/workflows`) | This session |
| --- | --- | --- |
| Node.js | 22 | 22.24.0, npm 10.9.9 |
| Rust | stable, with Android targets | rustc and cargo 1.97.0 |
| JDK | 21 (Temurin) | OpenJDK 21.0.13.1 |
| Android SDK | platform 36 | not installed (`ANDROID_HOME` unset) |
| Android NDK | 27.1.12297006 | not installed |
| Gradle | wrapper | not downloaded: `services.gradle.org` and `dl.google.com` return HTTP 403 from the sandbox proxy |
| minSdk / compileSdk / targetSdk | 24 / 36 / 36 | from `src-tauri/gen/android/app/build.gradle.kts` |

A Gradle build and an APK have **not been made** in this environment. The Kotlin and Android Rust code was type-checked without the Android SDK (see *Verification*).

## Requirement status

Verification levels are reported separately: automated tests and static checks, CI runs, and physical device checks.

| Req | Requirement | Status | Automated checks | Physical device |
| --- | --- | --- | --- | --- |
| R1 | Lock-screen credit "Developed by Syotyojit Dev Nath Ovi" | IMPLEMENTED | source-contract test (`LockScreenCredit.test.ts`) | NOT VERIFIED |
| R2 | Reliable Android background uploads | IMPLEMENTED, not tested | Kotlin and Rust type checks only; the new page code has no unit tests | NOT VERIFIED |
| R3 | Video thumbnails in folders | IMPLEMENTED | `thumbnails.test.ts`, `thumbnailCache.test.ts`, `thumbnailRequests.test.ts`, `videoThumbPolicy.test.ts` | NOT VERIFIED |
| R4 | Single-tap video open; faster playback start | IMPLEMENTED | `tapActions.test.ts`, `chunkFeeder.test.ts`, `mediaStream.test.ts`, Rust `media_stream` | NOT VERIFIED |
| R5 | Customize section repair | IMPLEMENTED | `brandCss.test.ts`, `brandStore.test.ts`, `dynamicStyles.test.ts` | NOT VERIFIED |
| R6 | One-way Folder Sync replacing Auto Backup | IMPLEMENTED; Android part not tested on a phone | `src/lib/folderSync/__tests__/` covers the core, not the newest rules | NOT VERIFIED |
| R7 | Version 0.1.7, release workflow, docs | IMPLEMENTED; GitHub Actions NOT RUN | `versionConsistency.test.ts`, `scripts/version-check.cjs`, actionlint | not applicable |

Item-level detail is in `TASK_CHECKLIST.md`. Decisions and history are in `IMPLEMENTATION_LOG.md`.

## Verification

| Check | Result |
| --- | --- |
| `npm run build` (includes `tsc`) | exit 0 on the current code |
| `npm test` | 516 tests: 515 passed. The one failure was an outdated expectation in `engine.test.ts`. It was corrected and the Folder Sync group was run again: 123 passed. The whole suite was not repeated. |
| Commands used by the page are registered in Rust | all found |
| `cargo test --lib` | 33 passed at `c4f6a04`; Rust code unchanged since |
| Rust check for `aarch64-linux-android` | exit 0 at `c4f6a04` (with a placeholder libsodium) |
| Kotlin type check against Android 16 API stubs, JUnit | exit 0, 11 passed at `c4f6a04`; Kotlin code unchanged since |
| Gradle, `tauri android build`, APK | NOT RUN: no Android SDK, network blocked |
| GitHub Actions | NOT RUN: no remote |
| Physical device checks | NOT VERIFIED ON DEVICE |

No automated test covers these new parts: saved upload queue (`durableQueue.ts`), retry rules (`uploadPolicy.ts`), pause, cancel and shared upload slots (`uploadManager.ts`), the Android session (`src/lib/transfers/`), the newest Folder Sync rules (touched files, copies inside Telegram, earlier versions, following renames, reconnecting a folder, interrupting a pass), `triggers.ts`, `pairActions.ts`, and the new screens.

## Round 3 results

No APK was built and nothing was tried on a phone: the build environment cannot reach the Android SDK, Gradle or Maven servers. The page and the Rust streaming code were tested together in Chromium 146, the engine of Android WebView, with a simulated Telegram connection.

| Issue | Cause | Result | Checked how |
| --- | --- | --- | --- |
| Video playback | The complete file was downloaded before playing (R4B was never built) | Fixed in code | 209 MB video at 10 Mbps: 167.7 s before, 1.4 s after. Also lost and frozen connections, expired links, seeking, reopening, 1.2 GB file |
| Thumbnails | Scrolling during loading stored "no thumbnail" until restart | Fixed in code | 36 videos in two folders, fast scrolling: 0 of 18 shown before, 18 of 18 after, each with its own picture |
| Customize | Tauri adds a nonce to `style-src`, so browsers ignore `'unsafe-inline'` and drop the `<style>` element | Fixed | Every option alone, with the policy of the packaged app; also in the packaged Linux app, old and new |
| App size | Debug build for four processor types; 1.5 GB cache limit; copies that were never deleted | Configuration changed; APK size not measured | Linux build of the same code: 328 MB debug, 16.6 MB release |

`scripts/apk-size.cjs` prints the real size of every APK that CI builds, split into its parts.

| Check | Result |
| --- | --- |
| `npm run build` (includes `tsc`) | exit 0 |
| `npm test` | 552 passed |
| `cargo test --lib` | 46 passed |
| Kotlin `openFile` command | type-checked against stubs |
| `actionlint` 1.7.12 on both workflows | clean |
| Gradle, APK, installation, Telegram login, device | NOT RUN |

Device checks that remain: install over the old version, start a large video on mobile data, seek, open a folder with many videos and scroll fast, change every Customize option and restart, open an AVI file in another player, read the app size in Android's settings.

## Checkpoint commits on `feature/teledrive-0.1.7`

| Commit | Change |
| --- | --- |
| `3567a63` (on `main`) | Baseline 0.1.6 |
| `bcedd9a` | R1: lock-screen credit |
| `9d13272` | R3 and R4A: video thumbnails in folders; single-tap video open |
| `58d1d51` | R5: Customize controls persist, migrate and reset |
| `8205e88` | R6: Folder Sync core engine |
| `ea1c8a8` | Cargo.lock synced with Cargo.toml (additive) |
| `b7d0f76` | R6: Telegram adapter, runner, catalog-safe commits |
| `fd8a21a` | R6: failed-job backoff, strict catalog confirmation, Remote Sync guard |
| `7b19aa8` | R6: legacy Auto Backup replaced by the Folder Sync UI |
| `bf07512` | R3: thumbnail cache tests |
| `47607b7` | R6: storage migration keeps saved pairs and queues |
| `27b892a` | R6: Folder Sync primary actions follow the Customize colour |
| `8dd0f57` | i18n: Folder Sync strings and nav label for the remaining locales |
| `ef592d3` | R7: version 0.1.7 in every declaration |
| `4eb0dee` | R7: version and tag gate; APK verification step |
| `c8db046` | docs checkpoint |
| `c4f6a04` | R2, R6: Android service, jobs, pickers and page bridge (Kotlin, Rust) |
| next commits | R2, R6: page side; then these documents |

## Known gaps and risks

1. **Nothing in R2 or R6 has run on a phone.** Try both with a test folder first.
2. **Video streaming (R4B) is not verified on a phone.** If the player cannot reach the stream, the app falls back to the full download by itself.
3. **Correction.** Earlier documents said Folder Sync worked on Android with typed paths such as `/storage/emulated/0/DCIM/Camera`. It did not: the native folder reader refuses those paths on a phone. Folders are now chosen with Android's folder picker.
4. **Closing the app stops uploads.** The Telegram connection ends with the page. After the app is removed from the recent apps list, uploads continue when it is opened again.
5. **Android 15 and later** allow a data transfer service for about 6 hours a day in the background.
6. **Uploads are not end-to-end encrypted** (`shouldEncrypt = false`). This is unchanged from 0.1.6 and applies to manual and Folder Sync uploads.
7. **Move detection** needs an unchanged size and modified time. Otherwise the file is uploaded again.
8. **Permanent deletion** of a synced file in TeleDrive also deletes its earlier versions from Telegram. Sync itself never deletes anything.
9. **Behaviour change.** The old "delete from phone after backup" option is removed.
10. **Tag builds now publish the release APK.** It is signed with the same key as before, so it can replace an installed version.
11. **Signing.** Updates install only if `ANDROID_DEBUG_KEYSTORE_BASE64` holds the key that signed the installed 0.1.6 APK. This was not checked.
12. **Dependencies.** `npm audit` reports 11 findings in existing packages.

## Where to continue

`AI_HANDOVER.md` has the next action and the continuation instruction for the next session. `TASK_CHECKLIST.md` is the item-by-item source of truth.
