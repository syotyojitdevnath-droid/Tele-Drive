# TeleDrive — Build and Release Guide

This guide covers local builds, GitHub Actions builds, signing, version bumps, tagging, installing updates, and the limits of Folder Sync. Commands run from the repository root unless stated otherwise. This guide was first written during the 0.1.7 work; the current repository version is 0.1.13. Treat version-specific examples below as examples only and confirm the current version with `package.json` and `node scripts/version-check.cjs` before publishing.

`PROJECT_STATUS.md` and `TASK_CHECKLIST.md` are historical snapshots, not current release verification. Check the latest GitHub Actions run for the exact commit or tag. A published APK is not the same as a successful real-device installation test.

## Prerequisites

| Tool | Version | Used for |
| --- | --- | --- |
| Node.js | 22 | frontend, tests, Tauri CLI |
| npm | 10 (ships with Node 22) | dependencies |
| Rust | stable, with the Android targets `aarch64-linux-android`, `armv7-linux-androideabi`, `i686-linux-android`, `x86_64-linux-android` | Tauri core |
| JDK | 21 on CI. 17 or 21 locally. `scripts/android-wrapper.cjs` sets `JAVA_HOME` when it is missing or points at another Java | Android Gradle build |
| Android SDK | platform 36 | Android build |
| Android NDK | 27.1.12297006 | native libraries |

Install dependencies with `npm ci`, which uses `package-lock.json` exactly.

## Local checks

```bash
npm ci
npm test                                          # unit tests (vitest)
npx tsc --noEmit -p .                             # type check
npm run build                                     # type check and production build
cargo test --manifest-path src-tauri/Cargo.toml   # Rust tests
node scripts/version-check.cjs                    # version declarations
node scripts/version-check.cjs v0.1.13          # check the currently published release tag
```

`version-check.cjs` exits with 1 and prints one line per problem. In GitHub Actions the lines are shown as errors.

## Local Android build

The repository already contains `src-tauri/gen/android`. Run `npm run android:init` only when that folder is missing. It runs `tauri android init`, which can overwrite committed Kotlin and manifest files, so review `git diff` afterwards.

Debug APK:

```bash
npm run android:build -- --apk --ci --debug
```

Release APK:

```bash
npm run android:build -- --apk --ci
```

The `android:build` script passes its arguments to `npx tauri android build` through `scripts/android-wrapper.cjs`. That wrapper sets `JAVA_HOME` to JDK 21 or 17 on Linux and macOS when the variable is missing or points at a different Java.

Phone APK, the same targets as GitHub Actions:

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export NDK_HOME="$ANDROID_HOME/ndk/27.1.12297006"
npm run android:build -- --apk --ci --target aarch64 --target armv7
```

Gradle writes that APK to:

`src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`

A one-architecture build uses a different flavor name, for example `outputs/apk/arm64/release/app-arm64-release.apk`. The names `teledrive.apk` and `teledrive-v<version>-universal-release.apk` are copies made by the GitHub workflow, not by the local command.

A locally built APK is signed with the debug key in `~/.android/debug.keystore` on that machine. It cannot replace an APK signed by CI unless both use the same key. See *Signing key and secrets*.

## GitHub Actions build

| Workflow | Runs on | Output |
| --- | --- | --- |
| `build-android.yml` ("Build Android APK") | tag `v*`, or manual run | artifact `teledrive-android-apk`. On a tag, also a GitHub Release with `teledrive.apk` attached. |
| `release.yml` ("Release Build") | push to configured branches/tags, or manual run | desktop and Android build artifacts. Actions artifacts only; no GitHub Release. |

Both workflows run `node scripts/version-check.cjs` first, and for a tag they check the tag against the project version. A mismatch stops the run before the slow build steps.

Manual Android build:

1. In the repository, open **Actions**, choose **Build Android APK**, then **Run workflow**.
2. Keep `release`. A `debug` build is several times larger and only for development.
3. Download `teledrive-android-apk` from the run's artifacts.

A manual run does not publish a release. Only a tag run of `build-android.yml` publishes a GitHub Release. The separate `build-ios.yml` workflow is manually dispatched.

## Signing key and secrets

| Secret | Required | Purpose |
| --- | --- | --- |
| `ANDROID_DEBUG_KEYSTORE_BASE64` | yes, for updates | base64 of the keystore that signs every CI APK |

Create the keystore once and keep the file outside the repository:

```bash
keytool -genkey -v -keystore debug.keystore -storepass android -alias androiddebugkey \
  -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
base64 -w0 debug.keystore      # macOS: base64 -i debug.keystore
```

Add the output as the repository secret `ANDROID_DEBUG_KEYSTORE_BASE64` (Settings → Secrets and variables → Actions).

**Key continuity warning.** Android installs an update only when it is signed with the same key as the installed app.

- Use the same keystore for every release. Do not generate a new key for CI.
- If the secret is missing, CI signs with a temporary key and logs a warning. That APK cannot update an installed copy.
- If the key changes, installed copies must be uninstalled before the new APK can install. Uninstalling removes the app's local data, including the Telegram login on that phone.
- Before publishing an update, confirm that the secret holds the same signing key used by the TeleDrive APK already installed on the target phones.

Never commit the keystore, its password or any `.env` file.

## Bumping the version

Choose the next version: patch for fixes, minor for features, major for breaking changes. Then change every declaration:

| # | File | What to change |
| --- | --- | --- |
| 1 | `package.json` | `version` |
| 2 | `package-lock.json` | top-level `version` and `packages[""].version` |
| 3 | `src-tauri/tauri.conf.json` | `version` |
| 4 | `src-tauri/Cargo.toml` | `version` in `[package]` |
| 5 | `src-tauri/Cargo.lock` | `version` of the `teledrive` package. `cargo check --manifest-path src-tauri/Cargo.toml` also rewrites it. |
| 6 | `src/lib/telegram/config.ts` | `APP_VERSION` |
| 7 | `src-tauri/gen/android/app/build.gradle.kts` | fallback values for `versionName` and `versionCode` |
| 8 | `src-tauri/gen/apple/project.yml` | `CFBundleShortVersionString` and `CFBundleVersion` |
| 9 | `src-tauri/gen/apple/teledrive_iOS/Info.plist` | `CFBundleShortVersionString` and `CFBundleVersion` |

Then run `node scripts/version-check.cjs`. It must report the same version in all 12 places.

The Android `versionCode` must increase on every release. The rule is `major × 1000000 + minor × 1000 + patch`: 0.1.7 → 1007, 0.1.8 → 1008, 0.2.0 → 2000. The Tauri CLI derives the real code this way when it generates `tauri.properties`. The value in `build.gradle.kts` is only the fallback and must match it.

Move the **Unreleased** entries in [CHANGELOG.md](./CHANGELOG.md) under the new version.

## Publishing a release

Repository setup, once. The URL is yours; this project does not store it:

```bash
git remote add origin https://github.com/<owner>/<repo>.git
git push -u origin <release-branch>
```

Merge the release branch into your default branch, then tag the merged commit:

```bash
git checkout <default-branch> && git pull
VERSION="$(node -p "require('./package.json').version")"
node scripts/version-check.cjs "v${VERSION}"
git tag "v${VERSION}"
git push origin "v${VERSION}"
```

What the tag push does:

- `release.yml` builds desktop and Android packages as Actions artifacts; it does not create a GitHub Release. The iOS package is built by the separate, manually dispatched `build-ios.yml` workflow.
- `build-android.yml` checks the tag, builds the APK, verifies `release-dist/apk/teledrive.apk` and publishes a GitHub Release with that single file attached.

**Note:** since 24 December 2026 a tag builds the **release** APK for ARM phones (`aarch64`, `armv7`). Intel emulators need a build with `--target x86_64`. The step *Report the APK size* shows what the APK consists of, also in the run summary.

Check the release page after the run. It must contain exactly one `.apk`, because the update checker uses the first `.apk` asset it finds.

Point the app at the repository so it can check for updates, either:

- in the app, under **Settings → About → Updates**, enter `owner/repo`; or
- before building, set `DEFAULT_UPDATE_REPO` in `src/lib/update/config.ts` to `owner/repo`. It is empty in this release on purpose; configure it only after confirming the intended repository.

## Installing and updating the APK

First install:

1. Download `teledrive.apk` from the release page on the phone.
2. Open it. If Android asks, allow installs from this source.
3. Open TeleDrive and sign in as usual.

Updates:

- The app checks for a newer release when it starts, when it returns to the foreground, and every few hours while open. The check needs the app to be running.
- Install the new APK over the old one. This works only when both are signed with the same key (see *Signing key and secrets*) and the new versionCode is higher.
- Files are stored on Telegram. An update that keeps the signature keeps the login and local settings.

## Folder Sync: permissions and background behaviour

Folder Sync copies new and changed files from one phone folder into a TeleDrive folder. It is one-way.

What it does:

- Copies new files. Copies a changed file as a new version of the same item. Keeps the folder structure.
- Recognises a renamed or moved file only when its size and modified time are unchanged. It is then recorded at its new path, and nothing is uploaded or deleted.
- Waits until a file's size and modified time have stayed the same for 5 seconds before uploading it.
- Skips system and junk files: `.git`, `node_modules`, `.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini`, `ehthumbs.db`, `.directory`, `*.tmp`, `*.bak` and `*~`.
- Retries a failed upload after 1 minute, then 2, 4 and so on, up to 1 hour. **Retry failed** clears the wait and tries again at once.
- Pauses the whole Folder Sync queue when Telegram asks it to wait (FLOOD_WAIT), and resumes at Telegram's deadline.

What it never does:

- Delete anything on the phone.
- Delete a file, a message or an older version in TeleDrive or Telegram. (If you delete a synced file permanently in TeleDrive yourself, its older versions go with it.)
- Download or overwrite phone files from TeleDrive.
- Remove data when you remove a pair. Removing a pair only stops future syncing.

Android permissions and limits in 0.1.7:

| Topic | Behaviour |
| --- | --- |
| Phone folder | Choose it with Android's folder picker. TeleDrive gets read access to that folder only. Android does not allow the whole storage or the Download folder itself; choose a folder inside them. If access is withdrawn or the folder moves, Folder Sync asks for it again. |
| All files access | Not used and no longer requested. |
| Notifications | TeleDrive asks when the first upload starts and says why. Uploads also work without the permission. Notifications never contain file names. |
| Background | A running upload continues when you leave TeleDrive or lock the phone. It stops when you remove TeleDrive from the recent apps list, and continues when you open it again. Android checks the folders about once an hour and soon after new photos. If TeleDrive is closed then, a notification asks you to open it. |
| Battery | *Upload new files right away in the background* keeps TeleDrive awake with a permanent notification and uses more battery. Android 15 and later allow this for about 6 hours a day. |
| Encryption | Folder Sync uploads are not end-to-end encrypted in this version, the same as other uploads. |
| Interruptions | Uploads resume from their saved checkpoints. In one rare case (a move, then a crash before the catalog is saved), a file can be uploaded once more. |

Historical 0.1.7 note: video playback that starts before the full download was not present in that version. The 0.1.8 changelog records subsequent video-streaming work. End-to-end encryption remains a separate security decision; physical-device behaviour must be verified on the target device.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `version-check` reports "tag ... does not match the project version" | The tag and the version declarations differ | Finish *Bumping the version*, commit, then tag the new commit |
| Warning "Secret ANDROID_DEBUG_KEYSTORE_BASE64 is not set" | Secret missing | Add the secret (see *Signing key and secrets*) |
| The installer reports a conflict with the installed app (signature mismatch) | The APK is signed with a different key | Install an APK signed with the installed key. Otherwise uninstall first, which deletes local app data. |
| No `teledrive.apk` on the release | The build failed before the APK step | Open the run log. The step *Verify the APK before publishing* names the missing file. |
| No update is offered | `DEFAULT_UPDATE_REPO` is empty and the repository is not set in Settings, or the release has no `.apk` | See *Publishing a release* |
| Folder Sync shows "Permission needed" | Android's permission for the folder was withdrawn | Press **Choose the folder again** on the card |
