/** Lets a notification open the transfer panel, also when the screen that shows it is still loading. */
type Listener = () => void;

const listeners = new Set<Listener>();
let isRequested = false;

export function requestTransferPanel(): void {
  isRequested = true;
  for (const listener of [...listeners]) listener();
}

/** Calls `listener` for every request, including one that nobody has seen yet. */
export function onTransferPanelRequest(listener: Listener): () => void {
  const deliver = () => {
    if (!isRequested) return;
    isRequested = false;
    listener();
  };
  listeners.add(deliver);
  deliver();
  return () => listeners.delete(deliver);
}
