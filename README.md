# TeleDrive (customized)

Personal cloud storage powered by a private Telegram channel. Built with Tauri v2, React 19 and TypeScript.

Customized and maintained by **Syotyojit Dev Nath Ovi**.

## What's different in this version

- **Customize page** (Settings → Customize): text size, primary / background / text colors (light and dark), folder card size and file preview size. Saved on the device; each option has a Reset.
- **Fast image viewer**: a single tap on an image opens it instantly (blurred thumbnail first, full image streams in, neighbours are prefetched). Swipe or use ←/→ to browse, pinch / wheel / double-tap to zoom, swipe down or Esc to close.
- **Single tap on a video** opens it. Video cards in folders show a preview frame taken from the video.
- **Biometric app lock** on Android and iOS (fingerprint / face) in Settings → Security & App Lock.
- **Folder Sync** (Drive navigation or Settings): one-way copy of a phone folder into TeleDrive. It replaces the old Auto Backup. See [Folder Sync](#folder-sync) below.
- **Update notifications**: the app checks your GitHub Releases and shows a pop-up when a newer version exists.
- **Languages**: English and বাংলা.

## Run locally

```bash
npm install
npm run dev          # web preview
npm run tauri dev    # desktop app
```

## Build the Android APK (GitHub Actions)

1. Create a GitHub repository and push this project.
2. **One-time signing key.** Every release must be signed with the same key, or installed copies cannot be updated. Run once on any computer with Java:

   ```bash
   keytool -genkey -v -keystore debug.keystore -storepass android -alias androiddebugkey \
     -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
   base64 -w0 debug.keystore      # macOS: base64 -i debug.keystore
   ```

   Copy the output into a repository secret named `ANDROID_DEBUG_KEYSTORE_BASE64`
   (Settings → Secrets and variables → Actions). Keep `debug.keystore` somewhere safe and outside the repository.
3. Actions → **Build Android APK** → Run workflow (type `debug`). The APK is in the run's Artifacts.

Local build commands, the release steps and the signing warnings are in [BUILD_GUIDE.md](./BUILD_GUIDE.md).

## Publish an update (users get notified)

1. Change the version in every place it is written. The list is in [BUILD_GUIDE.md](./BUILD_GUIDE.md#bumping-the-version). Then run:

   ```bash
   node scripts/version-check.cjs
   ```

2. Commit, then tag and push:

   ```bash
   git tag v0.2.0 && git push origin v0.2.0
   ```

   The workflow refuses to build when the tag and the project version differ. Otherwise it builds the APK and publishes a GitHub Release with `teledrive.apk` attached.
3. In the app, open **Settings → About → Updates** and enter your repository as `owner/repo`
   (or set `DEFAULT_UPDATE_REPO` in `src/lib/update/config.ts` before building so every install already knows it).
   The app checks at launch, when it returns to the foreground, and every few hours while open.

Note: the check runs while the app is running. A phone cannot be notified while the app is fully closed without a push server.

## Folder Sync

Open **Folder Sync** from Drive navigation or Settings, then **Add folder**. Choose a phone folder and a TeleDrive destination.

- New and changed files are copied to the destination, and the folder structure is kept. Deleting a file on the phone does **not** delete it from TeleDrive or Telegram. Removing a pair only stops future syncing.
- **Background.** A running upload continues when you leave TeleDrive or lock the phone. Android also checks your folders about once an hour. Removing TeleDrive from the recent apps list stops it until you open it again. This has not been checked on a phone yet.
- **Permissions.** Choose the folder with Android's folder picker. TeleDrive can read only that folder and never changes it.
- **Encryption.** Folder Sync uploads are not end-to-end encrypted in this version, the same as other uploads.

Details and the full list of limits are in [BUILD_GUIDE.md](./BUILD_GUIDE.md#folder-sync-permissions-and-background-behaviour).

## Adding hard-coded colors or text sizes

Colors and font sizes are CSS-variable based so the Customize page can change them. After adding classes like
`bg-[#abc123]` or `text-[11px]`, run `python3 scripts/apply-brand-vars.py` to convert them.

## Copyright and License

**Copyright © 2026 Syotyojit Dev Nath Ovi.**

Project developer and maintainer: **Syotyojit Dev Nath Ovi**.

This copyright notice applies only to original contributions that Syotyojit Dev Nath Ovi independently authored or otherwise owns, including eligible original modifications. It does not claim ownership of pre-existing material, third-party components, generated or template code, dependencies, or works belonging to other rights holders. Those materials retain their respective copyright notices and applicable licenses.

This repository is distributed under **GPL-3.0-or-later** as stated in [LICENSE](./LICENSE). Any GPL-covered code, including applicable modified or combined portions, remains subject to the GPL and its requirements. This notice does not replace, override, or remove the GPL or any required third-party attribution.

**TeleDrive** is used as the public-facing application name. This notice does not claim exclusive trademark ownership of that name.

See [COPYRIGHT.md](./COPYRIGHT.md) for the project copyright and attribution scope.
