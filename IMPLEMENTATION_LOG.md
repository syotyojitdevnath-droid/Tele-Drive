# Implementation Log

Chronological notes: changes, decisions, tests, failures and commits. Newest entries are at the bottom.

## Phase 0 — baseline and planning

- The supplied archive had no `.git` directory. A local repository was created from the supplied tree and committed as `3567a63` on `main` ("Baseline: TeleDrive 0.1.6 as supplied"). No remote was added and no tag was created.
- Branch `feature/teledrive-0.1.7` was created from the baseline. All later work is on this branch.
- Requirements were mapped to individual items in `TASK_CHECKLIST.md`.
- Decision: no push, no tag, no release. The user asked for local work only.
- Not possible: inspecting the latest GitHub release. There is no remote and no GitHub account is linked.

## R1 — lock-screen developer credit (`bcedd9a`)

- Added "Developed by Syotyojit Dev Nath Ovi" to the bottom of `src/components/auth/LockScreen.tsx`, under the "Forgot passcode?" footer, with spacing for the existing layout.
- Test: `src/components/auth/__tests__/LockScreenCredit.test.ts` checks the layout contract in the source. It does not render the screen. A first version matched the wrong line and was corrected.
- Not verified: short and tall screens, safe-area padding, and behaviour after unlocking (device).

## R3 and R4A — video thumbnails and single tap (`9d13272`)

- `src/lib/files/thumbnails.ts`: Telegram thumbnail selection, size caps and cache helpers changed.
- `src/lib/files/videoThumbPolicy.ts` (new): decides which videos receive a grid thumbnail and under which size limits.
- `src/lib/files/tapActions.ts` (new): the click decision for a single tap on a video card. `FileBrowser.tsx` uses it, and the play-icon overlay is drawn on video cards.
- Decision: progressive playback (4B) was not started in this commit. The playback path is unchanged.
- Tests: `tapActions.test.ts`, `videoThumbPolicy.test.ts`, and the existing `thumbnails.test.ts`.

## R5 — Customize (`58d1d51`)

- `src/stores/brandStore.ts`: versioned store with migration, and a reset for each control.
- `src/lib/branding/brandCss.ts`: maps Customize values to CSS variables. Tailwind `blue-*` steps are remapped to the chosen primary colour, so accent classes follow Customize. `bg-primary` is used in only a few files.
- `src/components/settings/CustomizationSection.tsx`: every control writes to the store.
- Also changed: `ImageViewer.tsx`, `UpdatesSection.tsx`, `src/index.css` (small).
- Tests: `src/lib/branding/__tests__/brandCss.test.ts`, `src/stores/__tests__/brandStore.test.ts`.

## R6 — one-way Folder Sync

- `8205e88` core engine: `engine.ts`, `diff.ts` (moves are identical size and mtime), `stability.ts` (5-second window), `queue.ts`, `paths.ts` (rejects `..` and control characters), `localTree.ts` (filesystem paths only), `pairs.ts`, `types.ts`, `store.ts`.
- `ea1c8a8` Cargo.lock: additive synchronisation with `Cargo.toml` (`tauri-plugin-biometric` 2.5.0 and `objc2-local-authentication` 0.3.2 entries). Kept as its own commit.
- `b7d0f76` Telegram adapter and runner: `telegramAdapter.ts` (checkpoint key is `channel|folder|name|size|folder-sync:pair:key:mtime`; previous versions are kept; a job counts as uploaded only after catalog confirmation), `wiring.ts`, `runner.ts`.
- `fd8a21a`: failed-job backoff (1 minute, doubling, capped at 1 hour); strict catalog confirmation; a Remote Sync guard.
- `7b19aa8` replaced the legacy Auto Backup (47 files):
  - removed the legacy scheduler, watcher, controller, runner, schedule and history modules, and their tests;
  - deleted `src-tauri/src/backup_watch.rs` and `backup_cleanup.rs`; removed the five commands `start_backup_scheduler`, `stop_backup_scheduler`, `start_backup_watch`, `stop_backup_watch` and `delete_backed_up_files` from the handler;
  - added `FolderSyncPage`, `FolderSyncPanel`, `AddPairForm`, `PairCard` and `useFolderSyncAutomation`;
  - the `auto-backup` route redirects to `/drive/folder-sync`;
  - kept the legacy modules that Folder Sync and the Backups page still use: `manifest`, `walker`, `sourceFolders`, `visibility`, `catalog`.
- Decision: no Android Kotlin code, no foreground service, no WorkManager and no Storage Access Framework in this round. The Android SDK and Gradle cannot be downloaded in this environment, so native code could not be compiled or tested. R2 is recorded as BLOCKED.
- Decision: Folder Sync keeps its own persisted queue. It reuses the uploader, the catalog commit and the index queue. It does not share the manual upload queue, which is unchanged.
- Decision: Folder Sync uploads carry no encryption key. This matches the baseline: `uploadManager.ts` sets `shouldEncrypt = false`. Left unchanged and listed as an open decision.
- `47607b7`: Zustand `persist` gained a `migrate` function. Zustand discards persisted state when the stored version differs and no migrate function exists, which would have lost saved pairs and queues on the next version bump. `merge` still validates each field. Test: `src/lib/folderSync/__tests__/storeMigration.test.ts`.
- `27b892a`: Folder Sync buttons, the focus ring and the progress bar use Customize-driven blue classes. Status tones keep their semantic colours.
- Integration with the legacy modules: `manifest.ts` gained the `catalogPending` flag (Folder Sync only, cleared after the catalog save). `remoteSync.ts` no longer reads the removed backup progress store. It skips replacing local state while a Folder Sync pass is active (`isFolderSyncPassActive`).

## i18n (`8dd0f57`)

- Added `folderSync.json` and the `nav.folderSync` key to `drive.json` for `de`, `es`, `fr`, `hi`, `id`, `ja`, `pt-BR`, `ru`, `zh-CN` and `zh-TW`.
- Parity check: all 12 locales have the same 62 Folder Sync keys as English.
- Finding: the language picker offers only English and বাংলা (`SUPPORTED_LANGUAGES` in `src/i18n/index.ts`). The extra files are present for the future and change nothing for current users.

## R7 — version, workflows and release readiness (`ef592d3`, `4eb0dee`)

- Version 0.1.7 in 12 declarations: `package.json`; `package-lock.json` (top level and root package); `src-tauri/tauri.conf.json`; `src-tauri/Cargo.toml`; `src-tauri/Cargo.lock` (`teledrive` entry only; the diff is one line); `src/lib/telegram/config.ts` (`APP_VERSION`); `build.gradle.kts` (versionName fallback); `project.yml` (two keys); `Info.plist` (two keys).
- Android fallbacks: baseline versionCode `1` and versionName `1.0`. Now `1007` and `0.1.7`. The Tauri CLI derives the real versionCode from the version when `tauri.properties` is generated (0.1.6 → 1006; 0.1.7 → 1007), so the fallback matches the derived value. `src-tauri/tauri.conf.json` sets no `versionCode`.
- `scripts/version-check.cjs` (new): checks the 12 declarations, the fallback versionCode and, given a tag, that `vX.Y.Z` matches. It prints one line per problem and exits with 1. `src/lib/__tests__/versionConsistency.test.ts` (new) covers it.
- `build-android.yml`: runs the check before the toolchain steps; the warning-only tag step is removed; "Verify the APK before publishing" runs on tags.
- `release.yml`: new required job `verify-version`; the desktop and Android jobs depend on it; the Android job restores the signing key (`ANDROID_DEBUG_KEYSTORE_BASE64`) and fails when no APK is produced.
- Finding: `release.yml` uploads Actions artifacts only. `build-android.yml` is the only workflow that publishes a GitHub Release, with one file (`teledrive.apk`). The updater uses the first `.apk` asset, so one APK per release is required and holds.
- Finding (not changed): on tag pushes `build-android.yml` builds the debug variant, because `BUILD_TYPE` defaults to `debug`. Open decision.
- Finding (not changed): `build.gradle.kts` signs the release build type with the debug signing config. The release APK therefore depends on the same keystore as the debug APK.
- Finding: `DEFAULT_UPDATE_REPO` is `""`. Left empty, as the prompt requires when the owner and repository are not verified.

## Failures found during the work and how they were fixed

- LockScreen contract test matched the wrong layout line: corrected to the justify-center line.
- Stability tracker: first sighting handling corrected.
- `sanitizeTargetFolder("")` now returns `/`.
- Queue persistence shape and FLOOD_WAIT pausing corrected.
- Runner FLOOD_WAIT test expectations corrected to the intended result (`a.jpg` failed, `b.jpg` pending).
- Interrupted-job test: the engine refreshes the absolute path with `setAbsPath`.
- `catalogPending` gap: a crash between upload and catalog save now adopts the existing upload instead of uploading again.
- Enqueue could bypass backoff: `enqueue` is now a no-op for an existing key.
- Duplicate-target store test corrected to `/Other`.
- `SettingsPage.tsx` `SectionType` still listed `backup`, causing a type error: changed to `folderSync`.
- `versionConsistency.test.ts` had an inverted assertion on the fallback message: corrected to assert the message is present.
- `Cargo.lock`: an unexpected change was committed separately as an additive sync.

## Verification on this checkpoint (commit 4eb0dee)

| Command | Result |
| --- | --- |
| `npm ci` | exit 0 |
| `npm test` | 71 files, 485 tests passed |
| `npx tsc --noEmit -p .` | exit 0 |
| `npm run build` | exit 0; Vite chunk-size warning |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 25 passed (library); binary and doc tests 0 |
| `node scripts/version-check.cjs` | consistent in 12 declarations; Android versionCode 1007 |
| `node scripts/version-check.cjs v0.1.7` | exit 0 |
| `node scripts/version-check.cjs v0.1.6` | exit 1 |
| `actionlint` 1.7.12 on both workflows | clean; baseline workflows also clean |
| `git diff --check 3567a63 HEAD` | clean |
| Android build, Gradle, Kotlin compile | NOT RUN (no Android SDK; `dl.google.com` and `services.gradle.org` return HTTP 403) |

## Docs checkpoint

- Added `PROJECT_STATUS.md`, `TASK_CHECKLIST.md`, `AI_HANDOVER.md`, `IMPLEMENTATION_LOG.md`, `CHANGELOG.md` and `BUILD_GUIDE.md`.
- `README.md`: the Auto Backup bullet now describes Folder Sync; the publish steps reference the version check; a Folder Sync section and a key-continuity warning were added.
- `docs/ARCHITECTURE.md`: section 4.6 rewritten for Folder Sync and Remote Sync; the diagram label no longer names the removed `controller.ts`; the command table no longer lists the five removed commands. The Remote Sync constant is named `DEFAULT_POLL_INTERVAL_MS` (line 31); the old text said `POLL_INTERVAL_MS`.

## Open decisions (see the final report)

1. R2 background uploads and Android folder access: implement next, or accept the limitation for 0.1.7.
2. E2EE for uploads: enable it, or keep plaintext for 0.1.7.
3. Tag builds: debug APK (current) or release variant.
4. Confirm that the signing secret matches the key used for installed 0.1.6 APKs.
5. Confirm the removal of the legacy "delete from disk after backup" behaviour.

## Round 2 (2026-12-23): Android background and folder access

- `c4f6a04`: Kotlin service, jobs, notifications, pickers, folder reader and watcher; Rust bridge and picked-file reader.
- Next commit: page side of R2 and R6. See `CHANGELOG.md` for what changes for the user.
- Found and corrected: Folder Sync could not read any real phone folder before, although the documents said so.
- The user ended the round early and asked to skip the remaining tests. R4B was left out on purpose: an untested change there could break the playback that works now.

## Round 3 (2026-12-24): video, thumbnails, Customize, size

- **Streaming.** `media_stream.rs` answers the byte ranges of the player from a part store on disk and tells the page which parts are missing. `src/lib/media/chunkFeeder.ts` decides what to load next, `mediaStream.ts` loads it from Telegram. Disk use per video is limited. A video that fits is kept and becomes a normal cached file.
- **Unanswered requests.** On Android a request that cannot be answered within 8 seconds is dropped, not answered with an error. Chromium repeats a dropped request and ends playback on an error status.
- **WebView range bug.** Android WebView applied `Range` twice to answers of custom protocols. wry 0.57.1, which is locked in both 0.1.6 and 0.1.7, already contains the fix (tauri-apps/wry#1865). Do not lock an older version.
- **Autoplay.** `autoPlay` waits until the browser expects to reach the end without a pause: 24 s at 4 Mbps in the test. The player now starts at `canplay`, which took 3 s.
- **Thumbnails.** Cancelling used to run into the branch that stores "no thumbnail". Requests now have a list of waiting cards per file, and only a real answer is remembered.
- **Customize.** See the comment in `src/lib/runtime/dynamicStyles.ts`. The policy itself was not loosened.
- **Size.** LTO saves only 0.7 MB of 16.6 MB, so the Cargo profile was left alone. R8 stays off, because it cannot be tested without a device. CodeMirror, Highlight.js and heic2any together are about 3 MB before compression and stay.
- **versionCode** stays 1007. Android accepts an update with an equal versionCode; only a lower one is refused.
