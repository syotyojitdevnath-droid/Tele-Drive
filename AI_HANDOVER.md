# AI Handover — TeleDrive 0.1.7

Read this file first, then `PROJECT_STATUS.md`, `TASK_CHECKLIST.md`, `IMPLEMENTATION_LOG.md` and the latest entry in `CHANGELOG.md`. Trust the source code and tests over any document that disagrees with them, and fix the document.

```text
PROJECT: TeleDrive
BASELINE VERSION: 0.1.6 (commit 3567a63 on branch main; supplied archive)
TARGET VERSION: 0.1.7 (Android versionCode 1007)
BRANCH: feature/teledrive-0.1.7 (local only; no git remote; no tags)
LATEST CHECKPOINT COMMIT: run `git log -1`
CURRENT TASK: none. Round 3 (video, thumbnails, Customize, size) is finished in code. See "Round 3 results" in PROJECT_STATUS.md.
CURRENT STATUS:
  R1, R3, R4A, R5, R7 IMPLEMENTED (unit-tested; device not verified)
  R2 IMPLEMENTED, page side without unit tests; device not verified
  R6 IMPLEMENTED including Android folders; newest rules without unit tests; device not verified
  R4B progressive playback IMPLEMENTED 2026-12-24 (tested in Chromium with a simulated Telegram; device not verified)
IMPLEMENTATION DECISIONS:
  - Uploads stay in the WebView. Native code never sees the Telegram session and sends no bytes.
  - A dataSync foreground service keeps the page awake; JobScheduler jobs remind or resume later.
  - Folder Sync reads only folders from Android's folder picker (SAF) on a phone, normal paths on a computer.
  - A changed file stays one entry in the drive. Earlier versions are listed in TeleFile.replacedMessageIds so that the
    recovery scan does not show them as separate files. Sync never deletes them.
  - Manual uploads and Folder Sync share two upload slots (withUploadSlot). Manual uploads go first.
  - Videos stream through the `tdstream` protocol: src-tauri/src/media_stream.rs and src/lib/media/. The page downloads the
    parts, because only the page has the Telegram session. It is used in Chromium WebViews (Android, Windows).
  - CSS that is created at run time goes through src/lib/runtime/dynamicStyles.ts. A plain <style> element works in
    development and is silently blocked in the packaged app.
  - Uploads are not encrypted, as in the baseline. DEFAULT_UPDATE_REPO stays "".
TESTS PASSED / NOT RUN: see "Verification" in PROJECT_STATUS.md
NEXT EXACT ACTION:
  1. Unit tests for the parts listed under "No automated test covers" in PROJECT_STATUS.md, starting with
     durableQueue, uploadManager pause/cancel/slots, transferSession and the Folder Sync adapter.
  2. An APK build, then the device checks of R2 and section 8H.
  3. Read the APK size table that build-android.yml prints and record it in PROJECT_STATUS.md.
DO NOT REPEAT: Phase 0, the version bump, the removal of the old backup, the Kotlin and Rust work in c4f6a04.
OPEN DECISIONS (from the user):
  1. End-to-end encryption for uploads: switch it on, or keep it as it is?
  2. Decided 2026-12-24: tag builds publish the release variant for ARM phones.
  3. Does ANDROID_DEBUG_KEYSTORE_BASE64 hold the key that signed the installed 0.1.6 APK?
  4. Is the removal of the old "delete from phone after backup" option accepted?
SECRETS / ENVIRONMENT NOTES: no secrets in the repository. The sandbox proxy blocks dl.google.com, services.gradle.org,
  repo.maven.apache.org and static.rust-lang.org.
```

## Continue from here

You are continuing TeleDrive 0.1.7. Read `PROJECT_STATUS.md`, `TASK_CHECKLIST.md`, `AI_HANDOVER.md`, `IMPLEMENTATION_LOG.md` and the latest `CHANGELOG.md` entry first. Run `git status` and `git log --oneline -8` on `feature/teledrive-0.1.7`, and compare the checklist with the code. Continue with NEXT EXACT ACTION above. Do not push, tag or release unless the user asks. Do not recreate completed features, and do not ask the user to repeat requirements that are already written in these documents.
