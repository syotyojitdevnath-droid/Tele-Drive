# Changelog

All notable changes to TeleDrive, newest first. Entries under **Unreleased** are not yet in a tagged release.

## 0.1.8 — 25 December 2026

### Fixed
- **Confirmed uploads stay in the catalog.** The index save no longer waits 1.5s while items are still marked uploading. Each confirmed file is enqueued immediately, the local cache is flushed first, and a shorter snapshot cannot drop message ids that are still in the live store. Remote sync will not replace the folder while a pending index marker exists. Selected, in progress, confirmed and failed counts are shown separately.
- **Image grids load past the first 72.** The file list is the scroller again (`main` no longer steals the scroll). A sentinel loads the next 72 as it nears the viewport, and a Load more button is there if that fails. Already loaded rows stay mounted.
- **Large folders paint a skeleton first.** The catalog is derived on the next frame so opening a big folder does not sit on an empty surface while the list is built. Only the first window of cards is mounted.
- **File totals and image totals mean different sets.** The grid says “All files (shown of total)”. The viewer says “n / total images” and uses the full image sequence in the current sort, not the first page. 727 files with 718 browser images and 9 other files stays 727 and 718.
- **A stuck upload releases its slot.** No byte progress for 5 minutes aborts that worker so later files can start. A queue wake-up that arrives while the processor is busy is run again instead of being dropped. Connecting to Telegram gives up after 30 seconds.

### Changed
- Version 0.1.8 in all 12 version declarations. Android versionCode fallback is 1008.

## 0.1.7 — development history (24 December 2026; no tag or GitHub Release)

### Fixed (24 December 2026)
- **Videos start while they download.** Before, the whole file was downloaded first. The app now fetches only the parts the player needs. Seeking jumps straight to the new position, a reopened video continues from the cache, and a lost connection shows "Waiting for the network…" and then "Try again" at the same position.
- **Videos with long names open.** The cache used the full name, and names above 255 bytes (about 80 Bengali letters) could not be stored.
- **"Open in System Player" works on Android.** It passed a private file path that no other app can read.
- **Expired Telegram links are renewed.** The app looked for the wrong error name.
- **Thumbnails no longer disappear after scrolling.** A card that left the screen while its picture was loading stayed empty until the app was restarted. Large videos without a preview in Telegram now get one made from a few parts of the file. The list view shows pictures too.
- **Customize works in the installed app.** Its styles were blocked by the app's own security policy, so settings were saved but nothing changed. Background and text colours now also cover the main content area, cards and menus, and a light colour no longer changes dark mode. The code editor and messages were affected by the same block.

### Changed (24 December 2026)
- Tag builds and manual builds publish the **release** APK for ARM phones. Before, tags published a debug build with code for four processor types.
- The preview cache on phones is limited to 256 MB (was 1.5 GB), pictures to 48 MB. Copies left behind by "Open in system app" are removed. Settings → Storage shows the cache size and has a "Clear cache" button.

### Added
- The lock screen shows "Developed by Ovi Nath" under the "Forgot passcode?" footer.
- Folder Sync: one-way copy of a phone folder into a TeleDrive folder. Pairs survive restarts. Changed files upload as new versions. Pairs have status, progress, counts, Sync now, pause, retry and remove. On Android you choose the folder with the system folder picker, new files are noticed while TeleDrive runs, and Android checks the folders about once an hour. An option keeps syncing in the background right away.
- Android uploads continue when you leave the app or lock the phone, with a progress notification and a pause button. Unfinished uploads are saved and continue after a restart.
- Pause, resume and cancel for uploads. Closing the transfer panel no longer drops waiting uploads.
- A version and tag check (`scripts/version-check.cjs`) in both release workflows. A release tag that does not match the project version now fails the build instead of warning.
- Folder Sync strings in English and Bengali, plus the same strings in the other ten locale folders (not selectable yet).

### Changed
- A single tap on a video card opens the video preview. Video cards in folders show a preview frame taken from the video.
- Customize controls (text size, folder card size, preview size, light and dark colours) apply to the app and are saved. Each control has a reset. Folder Sync buttons follow the Customize colour.
- Release workflow: the Android job restores the signing key and fails when no APK is produced. The APK is checked before a tag release is published.
- The Android versionCode fallback is 1007 (was 1). The versionName fallback is 0.1.7 (was 1.0).
- Version 0.1.7 in all 12 version declarations.

### Removed
- Legacy Auto Backup: scheduled backups, the folder watcher, and "Delete from disk after backup". The old `auto-backup` address opens Folder Sync. Old backup settings are kept but no longer used.

### Known limitations
- Background uploads and Folder Sync on Android have not been tried on a phone.
- Uploads stop when TeleDrive is removed from the recent apps list. They continue when it is opened again. Android 15 and later limit background transfers to about 6 hours a day.
- Videos start while downloading on Android and Windows. iPhone, Mac and Linux still download the full video first.
- Uploads are not end-to-end encrypted. This is unchanged from 0.1.6.
- Device behaviour has not been verified on a physical Android device.
