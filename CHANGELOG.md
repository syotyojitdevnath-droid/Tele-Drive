# Changelog

All notable changes to TeleDrive, newest first. Entries under **Unreleased** are not yet in a tagged release.

## Unreleased — target 0.1.7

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
- Playback does not begin before the full video has downloaded. Progressive playback is not implemented.
- Uploads are not end-to-end encrypted. This is unchanged from 0.1.6.
- Device behaviour has not been verified on a physical Android device.
