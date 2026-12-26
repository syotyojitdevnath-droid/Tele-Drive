# TeleDrive

Personal cloud storage on a private Telegram channel.  
Customized and maintained by **Syotyojit Dev Nath Ovi**.

<p align="center">
  <img src="./docs/teledrive-tee.jpg" alt="Black TeleDrive t-shirt with the T mark" width="720">
</p>

Android, Windows, Linux, and macOS. Built with Tauri v2, React 19, and TypeScript. Files stay in your own Telegram account. There is no TeleDrive server.

## Features

| | |
|---|---|
| Private drive | A private Telegram channel is the storage. The app keeps a local index so browsing and search stay fast. |
| Folder Sync | One-way copy of a phone folder into TeleDrive. New and changed files upload. Deleting a file on the phone does not delete it from Telegram. |
| Image viewer | One tap opens an image. A blurred thumbnail shows first, the full image streams in, and neighbours are prefetched. Swipe, pinch, and double-tap to zoom. |
| Video | One tap opens a video. Folder cards show a preview frame. |
| App lock | Fingerprint or face lock on Android and iOS, in Settings → Security & App Lock. |
| Customize | Text size, light and dark colors, folder card size, and file preview size. Each option has a Reset. Saved on the device. |
| Updates | The app checks GitHub Releases and shows a notice when a newer version exists. |
| Languages | English and বাংলা. |

## Run locally

```bash
npm install
npm run dev          # web preview
npm run tauri dev    # desktop app
```

## Build the Android APK

1. Create a GitHub repository and push this project.
2. **One-time signing key.** Every release must be signed with the same key, or installed copies cannot be updated. Run once on any computer with Java:

   ```bash
   keytool -genkey -v -keystore debug.keystore -storepass android -alias androiddebugkey \
     -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
   base64 -w0 debug.keystore      # macOS: base64 -i debug.keystore
   ```

   Copy the output into a repository secret named `ANDROID_DEBUG_KEYSTORE_BASE64`. Keep `debug.keystore` somewhere safe and outside the repository.
3. Actions → **Build Android APK** → Run workflow (type `debug`). The APK is in the run's Artifacts.

Local build commands and signing notes are in [BUILD_GUIDE.md](./BUILD_GUIDE.md).

## Publish an update

1. Change the version everywhere it is written. The list is in [BUILD_GUIDE.md](./BUILD_GUIDE.md#bumping-the-version). Then run:

   ```bash
   node scripts/version-check.cjs
   ```

2. Commit, tag, and push:

   ```bash
   git tag v0.2.0 && git push origin v0.2.0
   ```

   The workflow refuses to build when the tag and the project version differ. Otherwise it builds the APK and publishes a GitHub Release with `teledrive.apk` attached.
3. The official update repository is `syotyojitdevnath-droid/Tele-Drive`. The app checks at launch, when it returns to the foreground, and every few hours while it is open.

A phone cannot be notified while the app is fully closed without a push server.

## Folder Sync

Open **Folder Sync** from Drive navigation or Settings, then **Add folder**. Choose a phone folder and a TeleDrive destination.

- New and changed files are copied, and the folder structure is kept. Removing a pair only stops future syncing.
- A running upload continues when you leave TeleDrive or lock the phone. Android also checks folders about once an hour. Removing TeleDrive from the recent apps list stops it until you open it again.
- Choose the folder with Android's folder picker. TeleDrive can read only that folder and never changes it.
- Folder Sync uploads are not end-to-end encrypted in this version, the same as other uploads.

Limits are listed in [BUILD_GUIDE.md](./BUILD_GUIDE.md#folder-sync-permissions-and-background-behaviour).

## Colors and text size

Colors and font sizes use CSS variables so the Customize page can change them. After adding classes like `bg-[#abc123]` or `text-[11px]`, run `python3 scripts/apply-brand-vars.py`.

## License

Copyright © 2026 **Syotyojit Dev Nath Ovi** for the customizations and maintenance of this repository.

The program is free software under the **GNU General Public License, version 3 or any later version**. See [LICENSE](./LICENSE). That file is the GPL itself and is not replaced.

This project is based on the open-source TeleDrive application. The upstream work and the combined program stay under GPL-3.0-or-later. Third-party libraries keep their own licenses. This copyright line covers Syotyojit Dev Nath Ovi's own changes. It does not claim ownership of code he did not write.
