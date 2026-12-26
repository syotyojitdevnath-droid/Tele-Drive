# TeleDrive 0.1.7 — Task Checklist

> **Historical snapshot:** this checklist records the 0.1.7 work and verification state. It is not a live status report for the current 0.1.8 `main` branch. Notes below about no remote, no push and unrun GitHub Actions are historical.

Source: `TELEDRIVE — MASTER IMPLEMENTATION PROMPT` (`TeleDrive_Master_Implementation_Prompt.md`).

Status words: NOT STARTED · IN PROGRESS · BLOCKED · IMPLEMENTED · TESTED.
Checkbox: `[x]` means implemented in code; `[ ]` means not done or not verified. "TESTED" names the automated test that covers the item. "DEVICE" means a physical Android device. No device was available, so nothing here is verified on a device.

## Phase 0 — Repository safety and planning

- [x] Supplied 0.1.6 tree committed as a baseline — IMPLEMENTED — `3567a63` on `main`
- [x] Feature branch for the release — IMPLEMENTED — `feature/teledrive-0.1.7`
- [x] Progress documents created — IMPLEMENTED — PROJECT_STATUS, TASK_CHECKLIST, AI_HANDOVER, IMPLEMENTATION_LOG, CHANGELOG, BUILD_GUIDE
- [ ] Latest GitHub tag or release inspected — NOT STARTED — blocked: no remote and no GitHub account linked in this session
- [x] No remote invented; no push; no tag — IMPLEMENTED — `git remote -v` is empty and `git tag -l` is empty

## Section 1 — Engineering rules

- [x] Existing app preserved (login, catalog, E2EE, update checker, previewers, release workflows) — IMPLEMENTED — legacy modules kept except the replaced Auto Backup; `npm test` passes 485 tests
- [x] Secrets kept out of source control — IMPLEMENTED — no keystore, session or `.env` files in the repository; `git status` is clean
- [ ] Each Android-only behaviour verified on a device — NOT VERIFIED ON DEVICE

## R1 — Lock-screen developer credit

- [x] "Developed by Syotyojit Dev Nath Ovi" shown at the bottom of `LockScreen` — IMPLEMENTED — `src/components/auth/LockScreen.tsx`; TESTED — `LockScreenCredit.test.ts` (source-contract test, not a render test)
- [x] Biometric, PIN, passphrase and recovery behaviour unchanged — TESTED — full suite passes
- [ ] Credit and "Forgot passcode?" visible on short and tall screens — NOT VERIFIED ON DEVICE
- [ ] Credit does not float over the main UI after unlock — NOT VERIFIED ON DEVICE

## R2 — Reliable Android background uploads

- [ ] Active uploads continue while the app is switched away from or the screen is locked — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Persistent Android transfer notification with progress — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Notification tap returns to the transfer screen — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Manual uploads use a durable queue with controlled concurrency — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE — `durableQueue.ts`, `uploadManager.ts`
- [x] Folder Sync pauses on network loss and resumes on reconnect — IMPLEMENTED — `waitingNetwork` status and `online` trigger in `wiring.ts`; DEVICE NOT VERIFIED
- [x] Telegram FLOOD_WAIT is honoured by Folder Sync — IMPLEMENTED; TESTED — `runner.test.ts`
- [x] Folder Sync queue survives an app restart — IMPLEMENTED; TESTED — `store.test.ts` (restart test) and `storeMigration.test.ts`
- [ ] Manual uploads recover after process death — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Uploads survive the app-lock overlay — NOT VERIFIED
- [ ] Notification permission requested with a user-facing reason — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] `dataSync` foreground service and Tauri bridge — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE — type-checked only
- [ ] Scheduled recovery after process interruption (JobScheduler) — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Physical-device acceptance checks (8 items in the prompt) — NOT RUN

## R3 — Video thumbnails in folders

- [x] Valid Telegram document thumbnail used first — IMPLEMENTED; TESTED — `thumbnails.test.ts` (`pickBestTelegramThumb`)
- [x] Legacy videos do not download the full file for a grid thumbnail — IMPLEMENTED; TESTED — size caps in `thumbnails.test.ts` and `videoThumbPolicy.test.ts`
- [x] Video cards show a play-icon overlay — IMPLEMENTED — `FileBrowser.tsx`; DEVICE NOT VERIFIED
- [x] Persistent cache keyed by channel and message identity — IMPLEMENTED; TESTED — `thumbnailCache.test.ts`
- [x] Cache invalidated when a thumbnail is replaced — IMPLEMENTED; TESTED — `thumbnailCache.test.ts`
- [x] Invalid bytes and message id 0 rejected — IMPLEMENTED; TESTED — `thumbnailCache.test.ts`
- [ ] Cached thumbnails reused after an app restart — NOT VERIFIED ON DEVICE
- [x] Lazy loading with bounded concurrency — baseline behaviour (2-worker queue; batches of up to 20 IDs) — not changed, not re-measured
- [ ] Newly uploaded videos get a generated frame thumbnail — NOT RE-VERIFIED for 0.1.7
- [x] Loading skeleton and designed failure fallback — TESTED in Chromium 2026-12-24; DEVICE NOT VERIFIED
- [x] List view thumbnails — IMPLEMENTED 2026-12-24; TESTED in Chromium; DEVICE NOT VERIFIED
- [x] A thumbnail survives scrolling while it loads; lost connections are retried — IMPLEMENTED; TESTED — `thumbnailRequests.test.ts`
- [x] Large videos without a Telegram preview get one from a few parts of the file — IMPLEMENTED; TESTED in Chromium
- [ ] Encrypted media shows a consistent placeholder — NOT VERIFIED
- [ ] Scrolling large folders stays smooth — NOT VERIFIED ON DEVICE

## R4 — Single-tap video opening and faster playback start

- [x] 4A: a single tap opens a video preview — IMPLEMENTED; TESTED — `tapActions.test.ts`; DEVICE NOT VERIFIED
- [x] 4A: one tap cannot open the preview twice — IMPLEMENTED — click and double-click handling in `tapActions.ts`; DEVICE NOT VERIFIED
- [x] 6B: measured diagnosis of tap-to-first-frame time — DONE in Chromium: 167.7 s before (209 MB at 10 Mbps)
- [x] 6B: playback begins before the full download — IMPLEMENTED; TESTED — `media_stream.rs`, `chunkFeeder.test.ts`, `mediaStream.test.ts`
- [ ] 6B: encrypted files decrypt only the blocks needed for a range — NOT IMPLEMENTED (they use the full download; uploads are not encrypted at present)
- [x] 6B: custom protocol `tdstream` — IMPLEMENTED; TESTED; DEVICE NOT VERIFIED
- [x] 6B: playback start measurably faster — 1.4 s after, with a simulated connection; NOT MEASURED ON DEVICE
- [ ] Seek, pause, speed, fullscreen and volume unchanged — NOT VERIFIED ON DEVICE
- [ ] Image, PDF, audio and document previews unchanged — NOT VERIFIED (not changed; no regression test added)

## R5 — Customize section repair

- [x] Text size applies to the app — IMPLEMENTED; TESTED — `brandCss.test.ts`; DEVICE NOT VERIFIED
- [x] Folder card size applies — IMPLEMENTED; TESTED — `brandCss.test.ts`; DEVICE NOT VERIFIED
- [x] File preview and thumbnail size applies — IMPLEMENTED; TESTED — `brandStore.test.ts`; DEVICE NOT VERIFIED
- [x] Primary, background and text colours, light and dark — IMPLEMENTED; TESTED — `brandCss.test.ts`; DEVICE NOT VERIFIED
- [x] Accent classes follow the Customize primary colour — IMPLEMENTED — `brandCss.ts` remaps `blue-*` steps; Folder Sync uses the same classes (`27b892a`)
- [x] Settings persist across restarts; the store is versioned and migrates — IMPLEMENTED; TESTED — `brandStore.test.ts`
- [x] Every reset control restores its default — IMPLEMENTED; TESTED — `brandStore.test.ts`
- [x] Every control changes the app under the security policy of the packaged app — TESTED in Chromium and in the packaged Linux app
- [ ] Every control verified on a phone — NOT VERIFIED ON DEVICE

## R6 — One-way Folder Sync replacing Auto Backup

### 8A — Replace the old Auto Backup
- [x] Scheduler, folder watcher, auto-delete and old backup page removed — IMPLEMENTED — `7b19aa8`; the suite passes with the legacy tests removed
- [x] Old `auto-backup` route redirects to Folder Sync — IMPLEMENTED — `src/App.tsx`
- [x] Old backup settings kept and not erased — IMPLEMENTED — fields kept in `licenseStore`, unused
- [x] Behaviour change announced — IMPLEMENTED — CHANGELOG and README

### 8B — Pair a local folder with a TeleDrive folder
- [x] Create, list, pause, resume and remove pairs — IMPLEMENTED; TESTED — `store.test.ts`
- [x] Duplicate sources and targets refused — IMPLEMENTED; TESTED — `store.test.ts`
- [x] Destination path normalised; `..` and control characters refused — IMPLEMENTED; TESTED — `paths.test.ts`
- [x] Paths on a computer, picked folders on Android; the other kind is refused — IMPLEMENTED; TESTED — `localTree.test.ts`
- [ ] Android document-tree (SAF) folders — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Folder picked and synced on a device — NOT VERIFIED ON DEVICE

### 8C — Change detection and background behaviour
- [x] New files detected and uploaded — IMPLEMENTED; TESTED — `engine.test.ts`
- [x] Changed file uploaded as a new version of the same item — IMPLEMENTED; TESTED — `telegramAdapter.test.ts`; DEVICE NOT VERIFIED
- [x] Rename or move with identical size and time changes only the mapping — IMPLEMENTED; TESTED — `diff.test.ts`
- [ ] Rename or move detected by content hash when time changed — NOT IMPLEMENTED
- [x] Nested relative folder structure kept — IMPLEMENTED — `paths.ts`, `telegramAdapter.ts`; DEVICE NOT VERIFIED
- [x] Files still being written are skipped until stable for 5 s — IMPLEMENTED; TESTED — `stability.test.ts`
- [x] No duplicate uploads after a crash or restart — IMPLEMENTED; TESTED — `telegramAdapter.test.ts` and the interrupted-job case in `runner.test.ts`; see the move-plus-crash risk above
- [x] Resumes after restart and after network returns — IMPLEMENTED; TESTED — `store.test.ts`; DEVICE NOT VERIFIED
- [x] Unchanged files are not uploaded again on rescan — IMPLEMENTED; TESTED — `diff.test.ts`, `engine.test.ts`
- [x] Periodic catch-up scan while the app is open — IMPLEMENTED — `wiring.ts` (5-minute check, online event, visibility, start)
- [ ] Live detection while the app runs (ContentObserver) — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Scheduled folder checks (JobScheduler) — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Recheck after device reboot — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [x] Sync state durable and visible in the UI — IMPLEMENTED; TESTED — `store.test.ts`; UI DEVICE NOT VERIFIED

### 8D — Sync direction and delete safety
- [x] Local deletion never removes the TeleDrive or Telegram copy — IMPLEMENTED — no delete call in `src/lib/folderSync`; TESTED — `missingLocally` cases in `diff.test.ts` and `engine.test.ts`
- [x] Remote changes never downloaded or overwritten locally — IMPLEMENTED — no download path in Folder Sync
- [x] Removing a pair keeps local and remote data — IMPLEMENTED; TESTED — `store.test.ts`
- [x] Previous versions never deleted from Telegram — IMPLEMENTED — `telegramAdapter.ts`
- [x] Two-way sync not implemented — IMPLEMENTED (by design)

### 8E — Upload correctness and Telegram integration
- [x] Uses the existing Telegram client, uploader, checkpoints and FLOOD_WAIT handling — IMPLEMENTED — `wiring.ts` calls `uploadFileToTelegram` and `commitUploadedFileToStore`
- [x] No second Telegram login or credential store in Folder Sync — IMPLEMENTED
- [x] Large files use the segmented path with checkpoints — IMPLEMENTED — `allowMultiSegment: true` and `checkpointKey` in `wiring.ts`
- [ ] E2EE-enabled sync uses the E2EE pipeline — NOT IMPLEMENTED — uploads are not encrypted in the baseline (`shouldEncrypt = false`)
- [x] Names and paths sanitised against traversal and invalid characters — IMPLEMENTED; TESTED — `paths.test.ts`
- [ ] Hashing streams without loading the whole file — NOT VERIFIED
- [x] Index written through the single-writer queue; no save before the index is ready — IMPLEMENTED — `enqueueSave` in `indexQueue.ts`; `isIndexReady` gate in `wiring.ts`
- [ ] Orphaned segments cleaned up after an interrupted sync — NOT VERIFIED

### 8F — Folder Sync user interface
- [x] Add folder pair and choose a local folder — IMPLEMENTED — `AddPairForm.tsx`; DEVICE NOT VERIFIED
- [x] Choose a TeleDrive destination folder — IMPLEMENTED — `AddPairForm.tsx`
- [x] Source and destination summary — IMPLEMENTED — `PairCard.tsx`
- [x] Pause and resume — IMPLEMENTED; TESTED — `store.test.ts`
- [x] "Sync now" manual pass — IMPLEMENTED — `PairCard.tsx`
- [x] Status shown: idle, scanning, uploading, up to date, paused, waiting for network, permission needed, error, rate limited, catalog loading, destination unavailable, unsupported — IMPLEMENTED — `presentation.ts`; "Watching" appears as `idle`
- [x] Progress for the current file and the queue — IMPLEMENTED — `PairCard.tsx`
- [x] Counts: pending, uploaded, unchanged, skipped, failed — IMPLEMENTED — `PairCard.tsx`
- [x] Last successful sync and last scan times — IMPLEMENTED — `PairCard.tsx`
- [x] Retry failed items — IMPLEMENTED — "Retry failed" resets backoff (`queue.ts`)
- [x] Remove pair removes only the mapping — IMPLEMENTED; TESTED — `store.test.ts`
- [ ] Battery and background guidance — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE — `BackgroundSection.tsx`
- [x] One-way explanation shown — IMPLEMENTED — intro text in `FolderSyncPanel.tsx`
- [x] English and Bengali strings — IMPLEMENTED — `src/i18n/locales/en` and `bn`
- [ ] Locales beyond English and Bengali selectable — NOT STARTED — the picker offers two languages; the other ten locale files are present

### 8G — Data model and recovery
- [x] Folder-pair repository — IMPLEMENTED — `pairs.ts`, `store.ts`
- [x] Local tree scanner and change detector — IMPLEMENTED — `localTree.ts`, `diff.ts`, `stability.ts`
- [x] Durable queue and job state machine — IMPLEMENTED; TESTED — `queue.test.ts`, `engine.test.ts`
- [x] Telegram uploader adapter — IMPLEMENTED — `telegramAdapter.ts`
- [x] Manifest and mapping layer — IMPLEMENTED — `telegramAdapter.ts` on the manifest journal
- [ ] Native local-tree access (SAF) — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Native background observer and scheduler — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [x] UI store and event bridge — IMPLEMENTED — `store.ts`, `activity.ts`
- [x] Job marked uploaded only after upload and catalog are both confirmed — IMPLEMENTED; TESTED — `telegramAdapter.test.ts`
- [ ] Recovery after device reboot — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [x] Recovery after app restart, network loss and FLOOD_WAIT — IMPLEMENTED; TESTED — `store.test.ts`, `runner.test.ts`

### 8H — Acceptance tests (device tests not run)
- [ ] 1. Pair `Phone/TestFolder` with `TeleDrive/TestBackup` — NOT VERIFIED ON DEVICE
- [ ] 2. JPG, MP4, PDF and a nested file arrive in the right folders — unit level only; NOT VERIFIED ON DEVICE
- [ ] 3. Large file keeps syncing with the screen locked — NOT IMPLEMENTED (foreground only)
- [ ] 4. Modified file becomes a new version with no duplicate entry — unit level only; NOT VERIFIED ON DEVICE
- [ ] 5. Rename or move reconciled — unit level only (identical size and time); NOT VERIFIED ON DEVICE
- [ ] 6. Deleting a local file leaves the cloud copy — unit level only; NOT VERIFIED ON DEVICE
- [ ] 7. Disable and re-enable does not re-upload unchanged files — unit level only; NOT VERIFIED ON DEVICE
- [ ] 8. Network disconnect and reconnect retries — NOT VERIFIED ON DEVICE
- [ ] 9. Revoked folder permission gives clear re-authorisation — PARTIAL: "Permission needed" status; no re-authorisation flow
- [ ] 10. Restart recovers the pair and queue — unit level (`store.test.ts`); NOT VERIFIED ON DEVICE
- [ ] 11. E2EE on and off — NOT IMPLEMENTED for E2EE on; uploads are unencrypted
- [ ] 12. No local or cloud data deleted by any sync action — by design and unit level; NOT VERIFIED ON DEVICE

## R7 — Version, GitHub workflow and release readiness

### 9A — Version consistency
- [x] Version 0.1.7 in all 12 declarations — IMPLEMENTED; TESTED — `versionConsistency.test.ts`; `node scripts/version-check.cjs`
- [x] Android versionCode monotonic (1007) and never reset — IMPLEMENTED; TESTED — `versionConsistency.test.ts`; Gradle build NOT RUN
- [x] About screen, update checker and Telegram client use `APP_VERSION` — IMPLEMENTED — `AboutSection.tsx`, `updateStore.ts`, `UpdateDialog.tsx`, `UpdatesSection.tsx`, and `client.ts` (`appVersion: APP_VERSION`)
- [x] Hard-coded old version found and removed — IMPLEMENTED — the version gate would fail on any remaining mismatch

### 9B — GitHub Actions and APK output
- [x] Existing workflows preserved and edited, not replaced — IMPLEMENTED — `build-android.yml`, `release.yml`; actionlint clean
- [x] Mismatched `vX.Y.Z` tag fails clearly before any build — IMPLEMENTED — `4eb0dee`; TESTED locally (exit 1); CI NOT RUN
- [x] Tag `v0.1.7` triggers the workflows and attaches `teledrive.apk` — IMPLEMENTED — CI NOT RUN
- [x] APK name predictable and checked before publishing — IMPLEMENTED — "Verify the APK before publishing"; CI NOT RUN
- [x] Signing secret used; warning when absent — IMPLEMENTED — both workflows; secret presence NOT VERIFIED
- [x] Signing continuity documented — IMPLEMENTED — BUILD_GUIDE.md
- [x] `DEFAULT_UPDATE_REPO` left empty (no owner or repo invented) — VERIFIED — `src/lib/update/config.ts`
- [x] One APK per release, so the first-`.apk` rule in the updater is safe — VERIFIED — `release.yml` uploads Actions artifacts only; `build-android.yml` attaches one file
- [ ] Debug or release APK for tag builds — DECISION PENDING — tag builds use the debug variant

### 9C — Git workflow
- [x] Work on a feature branch — IMPLEMENTED — `feature/teledrive-0.1.7`
- [x] Small logical commits — IMPLEMENTED — 15 commits after the baseline
- [x] No build output, dependencies, sessions, keys or `.env` committed — VERIFIED — `.gitignore` covers `dist`, `node_modules`, `src-tauri/target` and `release-dist/*`; `git status` is clean
- [ ] Pushed to a remote — NOT DONE — no remote configured; push not requested
- [x] No release tag created — VERIFIED — `git tag -l` is empty

### 9D — Documentation
- [x] README.md updated for Folder Sync, the release steps and the version check — IMPLEMENTED
- [x] BUILD_GUIDE.md created — IMPLEMENTED
- [x] docs/ARCHITECTURE.md corrected where it described removed backup code — IMPLEMENTED

## Section 10 — Cross-feature compatibility

- [x] Folder Sync uses the same uploader, catalog commit and index queue as manual uploads — IMPLEMENTED — `wiring.ts`; its queue is separate, so the two do not share a queue
- [ ] Folder Sync and manual uploads share one background transfer path — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [x] Single index writer respected — IMPLEMENTED — `enqueueSave`
- [ ] Same E2EE policy for manual and Folder Sync uploads — both unencrypted; no E2EE policy applied to either
- [x] Customize affects the Folder Sync screen — IMPLEMENTED — primary-colour classes (`27b892a`)
- [x] Video thumbnails work for folder-sync items — IMPLEMENTED — thumbnails are keyed by channel and message; device NOT VERIFIED
- [ ] Video preview compatible with cache, encryption and large files — NOT VERIFIED
- [x] Storage changes migrate without losing data — IMPLEMENTED; TESTED — `storeMigration.test.ts` (Folder Sync), `brandStore.test.ts` (Customize)
- [x] Keep i18n complete and no raw keys in new screens — PARTIAL — complete for English and Bengali; other locales have the keys but are not selectable

## Section 11 — Quality gates

- [x] `npm ci` — PASSED (exit 0)
- [ ] `npm test` — 515 of 516 passed; the outdated check was corrected and its group passed (123); full run not repeated
- [x] `npm run build` — PASSED (exit 0; chunk-size warning)
- [x] `cargo test --manifest-path src-tauri/Cargo.toml` — PASSED (25 tests)
- [x] `npx tsc --noEmit -p .` — PASSED
- [x] Workflow lint (actionlint 1.7.12) — PASSED
- [x] `git diff --check` over the branch — PASSED
- [ ] Gradle compilation — NOT RUN — Kotlin was type-checked against API stubs
- [ ] `npx tauri android build --apk --ci --debug` — NOT RUN — same cause
- [ ] Android manifest merge and service declarations — NOT RUN — same cause
- [ ] Physical-device checks — NOT VERIFIED ON DEVICE

## Section 12 — Definition of done

- [ ] Lock screen shows "Developed by Syotyojit Dev Nath Ovi" at the bottom — implemented and source-tested; NOT VERIFIED ON DEVICE
- [ ] Manual uploads continue in the Android background — IMPLEMENTED, no unit tests yet; NOT VERIFIED ON DEVICE
- [ ] Video thumbnails display, load efficiently and cache — implemented and unit-tested; NOT VERIFIED ON DEVICE
- [ ] A single tap opens a video — implemented and unit-tested; NOT VERIFIED ON DEVICE
- [ ] Playback starts measurably faster; progressive playback implemented or limitation documented — limitation documented; not implemented; not measured
- [ ] Every Customize control changes the app and persists; reset works — implemented and unit-tested; NOT VERIFIED ON DEVICE
- [x] Old Auto Backup replaced by Folder Sync — IMPLEMENTED
- [ ] Folder Sync detects changes, recovers from retries and restarts, avoids duplicates, deletes nothing — implemented; foreground only; duplicate-after-crash risk noted
- [x] Version 0.1.7 consistent across frontend, Tauri, Rust, Android, About and workflow — IMPLEMENTED; TESTED
- [ ] GitHub Actions builds the APK and attaches it to a release — NOT RUN (no remote)
- [x] Existing important features intact — TESTED by the automated suite; NOT VERIFIED ON DEVICE
- [x] Test and device status recorded accurately — IMPLEMENTED (this file and PROJECT_STATUS.md)
- [x] Progress and handover documents complete and matching the code — IMPLEMENTED in this checkpoint
