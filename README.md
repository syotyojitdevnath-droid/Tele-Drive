<p align="center">
  <img src="./docs/logo.png" alt="TeleDrive logo" width="104">
</p>

<h1 align="center">TeleDrive</h1>

<p align="center">
  Your personal cloud drive, powered by your own Telegram account.
</p>

<p align="center">
  <a href="https://mega.nz/folder/Vc9GWRBC#XfG7pE8HXWyVjG1pC6VC5w">
    <img src="https://img.shields.io/badge/Download-TeleDrive-2ea44f?style=for-the-badge&logo=android&logoColor=white" alt="Download TeleDrive">
  </a>
</p>

<p align="center">
  <strong>Android · Windows · Linux · macOS</strong>
</p>

<p align="center">
  Created and maintained by <strong>Syotyojit Dev Nath Ovi</strong>
</p>

---

TeleDrive brings the familiar feel of a cloud drive to the Telegram account you already own. Sign in with Telegram, connect a private channel, and keep your files organised in folders with search, previews, favourites, and sync across your devices.

There is no separate TeleDrive account and no TeleDrive-hosted storage server. Your files are stored in your own private Telegram channel, while a local index helps the app browse and search quickly, even when you are offline.

> **Ready to try TeleDrive?** Use the green **Download TeleDrive** button above to open the download folder.

<p align="center">
  <img src="./docs/logo.png" alt="TeleDrive" width="96">
</p>

TeleDrive is a cross-platform app for Android, Windows, Linux, and macOS. It is built with Tauri v2, React 19, and TypeScript. There is no TeleDrive account and no TeleDrive server. You sign in with your own Telegram account, and the files live in a private channel on that account. A local index on the device keeps browsing and search fast, including when you are offline.

## What you can do

### Your drive, organised

- **My Drive, folders, and uploads.** Create folders, upload files, or upload a whole folder. On the desktop you can also drop files onto the window.
- **Recent, Favorites, Archived, Trash, and Backups.** The sidebar keeps everyday places separate from things you have set aside.
- **Search.** Search from the top bar. `/` or Ctrl/Cmd+F focuses the search field.
- **Several devices.** The index syncs, so a change made on one signed-in device can show up on another.
- **Offline.** A banner tells you when the device is offline. Files you have already opened can still be previewed. Files that were never saved on the device need a connection.

### Manage your files

- Rename, move to Trash, restore, or delete permanently.
- Favorites and archive keep a long drive usable.
- File details show size, type, and location.
- Previous versions are kept where a file was uploaded again, so an older copy can still be opened.
- Downloads can be kept on the device. Storage settings show what this device is holding and let you refresh that view.

### Preview files without leaving the app

A tap or click opens the file in place.

- **Images.** The blurred thumbnail appears first, then the full image. Nearby images are fetched ahead of time. Swipe or use the arrow keys to move between them. Pinch, scroll, or double-tap to zoom. Swipe down or press Esc to close.
- **Video.** A single tap opens a video. Cards in a folder show a frame from the video, so you can tell clips apart before opening them.
- **PDF.** Read a PDF in the app, or hand it to the system viewer.
- **Code and text.** Preview source, turn wrapping on or off, change the font size, copy the text, and edit supported text files.
- **Spreadsheets and data.** CSV can be shown as a table. JSON can be formatted before you read it.
- **Archives.** Open an archive and look through what is inside.

Very large text previews stop after the first part of the file and say so, instead of trying to load everything into the window.

### Keep a device folder in sync

Folder Sync copies a folder from the phone or computer into a TeleDrive folder. It is one way.

- New and changed files are uploaded. The folder structure is kept.
- Deleting a file on the device does not delete it from TeleDrive or from Telegram. TeleDrive does not change the folder on the device.
- On Android you pick the folder with the system picker. TeleDrive can read only that folder. The whole storage root and the Download folder itself cannot be selected. Pick a folder inside them.
- A pair is checked when TeleDrive starts, about every five minutes while it is open, and when you press Sync now.
- An upload that has already started keeps going if you leave the app or lock the phone. Android also looks at the folders about once an hour. Swiping TeleDrive away in the recent-apps list stops that until you open the app again.
- You can pause, retry, or remove a pair. Removing a pair stops future copying. It does not delete what was already uploaded.
- The same file is not uploaded twice from overlapping folders. Two pairs cannot share the same destination.
- These uploads are not end-to-end encrypted in this version. That matches other ordinary uploads.

On a desktop computer, General settings can start TeleDrive when you sign in, or start it hidden in the system tray, so a sync can keep running without opening the window first.

## Privacy and security

- **Sign-in.** Phone number and code, or a QR code. Email confirmation and Telegram two-step verification are handled when Telegram asks for them.
- **App lock.** Optional. Unlock with fingerprint, face, Touch ID, Windows Hello, or the device password. Or use a TeleDrive PIN of 4 to 6 digits, or a passphrase.
- **Auto-lock.** Immediately when the window is minimized, or after 1 minute, 5 minutes, 15 minutes, or 1 hour. It can also be set to never, so only a manual lock applies.
- **Manual lock.** Cmd+L on macOS, Ctrl+L on Windows and Linux.
- **Privacy shield.** Hides the window contents in Mission Control, Alt-Tab, and the mobile recent-apps list.
- **Forgotten passcode.** TeleDrive cannot recover it. Resetting the lock signs this device out. Files already stored in Telegram stay where they are.
- **Encryption.** Optional zero-knowledge encryption encrypts files on the device with AES-256-GCM before they are uploaded. The passphrase is not sent to a TeleDrive server. If you lose it, those encrypted files cannot be unlocked. Folder Sync does not use this encryption.

## Make TeleDrive feel like yours

- **Appearance.** Light, dark, or follow the system.
- **Customize.** Text size from small to extra large. Folder cards and file thumbnails can be small, medium, or large. Primary color, both backgrounds, and both text colors can be changed. Every control has its own Reset, and the page can reset everything.
- These choices are saved on the device. They apply immediately.
- **Language.** English and বাংলা. The choice is remembered. The page language follows it.

## Updates

The app checks GitHub Releases for `syotyojitdevnath-droid/Tele-Drive` when it opens, when it comes back to the foreground, and every few hours while it is open. A dialog names the new version. The check does not run while the app is fully closed, because there is no push server.

## Build and run from source

```bash
npm install
npm run dev          # browser preview
npm run tauri dev    # desktop window
```

## Build for Android

Releases have to be signed with the same key, or an installed copy cannot be updated. Create that key once, on any computer with Java:

```bash
keytool -genkey -v -keystore debug.keystore -storepass android -alias androiddebugkey \
  -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
base64 -w0 debug.keystore      # macOS: base64 -i debug.keystore
```

Put the output in a repository secret named `ANDROID_DEBUG_KEYSTORE_BASE64`. Keep the keystore outside the repository. Then run **Build Android APK** from Actions and type `debug`. The APK is attached to that run.

The version has to match in every place it is written. The list is in [BUILD_GUIDE.md](./BUILD_GUIDE.md#bumping-the-version). Check it with:

```bash
node scripts/version-check.cjs
```

Tag the same version and push the tag when you want a published build. If the tag and the project version differ, the workflow stops.

More on signing, desktop bundles, and Folder Sync limits is in [BUILD_GUIDE.md](./BUILD_GUIDE.md).

## Development notes

Colors and type sizes come from CSS variables, so Customize can change them. If you add a hard-coded color or size such as `bg-[#abc123]` or `text-[11px]`, run `python3 scripts/apply-brand-vars.py` before you commit.

## License

TeleDrive is free and open-source software licensed under the GNU General Public License v3.0 or later (GPL-3.0-or-later).

Copyright © 2026 Syotyojit Dev Nath Ovi. All Rights Reserved.

You are free to use, study, modify, and redistribute TeleDrive under the terms and conditions of the GNU GPL.

### Copyright and Attribution

- The original TeleDrive project was created and is maintained by Syotyojit Dev Nath Ovi.
- Redistributions and modified versions must preserve applicable copyright notices, license notices, and required attribution.
- You must not falsely claim to be the original creator or misrepresent the authorship of the original TeleDrive project.
- Modified versions must comply with the applicable GPL licensing requirements.
- The TeleDrive name, logo, and branding are not automatically granted for unrestricted use by this software license.

For the complete license terms, see the "LICENSE" (./LICENSE) file.

Third-party components included in TeleDrive remain subject to their respective licenses. See "THIRD_PARTY_NOTICES.md" (./THIRD_PARTY_NOTICES.md).

Official repository: https://github.com/syotyojitdevnath-droid/Tele-Drive
