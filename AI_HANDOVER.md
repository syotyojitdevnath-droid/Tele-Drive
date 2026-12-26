# AI Handover — TeleDrive

Last reviewed: 26 December 2026.

## Current repository state

- Repository: `syotyojitdevnath-droid/Tele-Drive`.
- Canonical branch: `main`.
- Current application version: **0.1.13**. The version declarations in `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, Rust, Android and iOS configuration are the source of truth.
- The complete 0.1.8 source was imported to `main` in commit `730cc66191f7d183216efb59e31bbb099cf453eb`. Later cleanup commits may be newer than that source-import commit.
- Latest published GitHub Release: **v0.1.13**, with v0.1.12 retained as the previous release. The v0.1.11 and v0.1.10 releases still have older APK assets; removal of those release assets remains pending. Do not delete v0.1.12 or v0.1.13.

## Which documents are current

- `CHANGELOG.md`: version history through 0.1.13.
- `BUILD_GUIDE.md`: build and release procedures. Check the current app version before using any version-specific command.
- `PROJECT_STATUS.md` and `TASK_CHECKLIST.md`: historical v0.1.7 snapshots, not live status reports. Their notes about there being no Git remote or no GitHub Actions run were true at the time they were written and are now obsolete.
- `IMPLEMENTATION_LOG.md`: chronological record of the original v0.1.7 engineering work. Preserve it as history; do not treat its old branch and remote details as current instructions.

Always trust the current source, current workflows and latest GitHub Actions runs over historical notes.

## Important project-specific cautions

1. The generated Android project under `src-tauri/gen/android` contains custom Kotlin services, the native bridge, folder access and transfer code. Do not delete it as generic generated output.
2. Do not run `tauri android init` over an existing project without reviewing the diff. It can overwrite customized Kotlin and manifest files.
3. Keep `src-tauri/gen/apple` and its Xcode project while the iOS build workflow is retained.
4. Keep `public/bootstrap.js`, `public/teledrive.png` and `public/pdfjs/`; they are referenced by the app.
5. Android CI has warned when `ANDROID_DEBUG_KEYSTORE_BASE64` is missing. A build signed with a temporary key cannot update an installed app signed with a different key.
6. Dependabot's AES 0.9.4 update is a separate dependency branch. A change aligning `ctr` to 0.10 was committed there, but it must not be merged until its Rust CI passes.

## Safe working rules

- Make changes on the branch and version the user specifies.
- Do not delete native source, platform assets, lockfiles, tests or build configuration merely because they look generated or old.
- Before removing a file, check imports, workflow references, runtime paths and package scripts.
- Do not merge dependency PRs, create tags or publish releases without explicit authorization.
- After source or workflow changes, inspect the resulting CI run and report actual outcomes. Do not call an unverified build successful.
