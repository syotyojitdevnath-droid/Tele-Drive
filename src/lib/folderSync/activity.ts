/** What Folder Sync is doing right now, for the parts of the app that must take it into account. */

type Listener = () => void;

let passActive = false;
let sending = false;
const listeners = new Set<Listener>();

function change(update: () => void): void {
  const before = `${passActive}${sending}`;
  update();
  if (before !== `${passActive}${sending}`) for (const listener of [...listeners]) listener();
}

/**
 * Whether a run is writing to the TeleDrive catalog. Remote Sync must not replace the local file list
 * while this is true, the same rule that protects regular uploads. Runs never overlap.
 */
export function isFolderSyncPassActive(): boolean {
  return passActive;
}

export function setFolderSyncPassActive(active: boolean): void {
  change(() => {
    passActive = active;
    if (!active) sending = false;
  });
}

/**
 * Whether the current run has started to upload. It stays true until the run ends, also between two
 * files and while the folder is read again, so that Android keeps the app awake without a gap.
 */
export function isFolderSyncSending(): boolean {
  return sending;
}

export function markFolderSyncSending(): void {
  change(() => {
    sending = passActive;
  });
}

export function onFolderSyncActivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
