import { sanitizeTargetFolder } from "@/lib/folderSync/paths";
import type { FolderPair } from "@/lib/folderSync/types";

export interface NewPairInput {
  sourceLabel: string;
  sourceUri: string;
  targetChannelId: string;
  targetFolderPath: string;
}

export type AddPairResult =
  | { ok: true; pairs: FolderPair[]; pair: FolderPair }
  | {
      ok: false;
      reason: "invalid-source" | "invalid-target" | "duplicate-source" | "overlapping-source" | "duplicate-target";
    };

/**
 * The path of a source, comparable with other sources. An Android folder address ends with the
 * encoded id of the folder, for example "primary%3ADCIM%2FCamera".
 */
function comparablePath(sourceUri: string): string {
  const tree = /^(content:\/\/[^/]+)\/tree\/([^/]+)/.exec(sourceUri);
  if (!tree) return sourceUri.replace(/\\/g, "/").replace(/\/+$/, "");
  try {
    return `${tree[1]}/${decodeURIComponent(tree[2])}`;
  } catch {
    return sourceUri;
  }
}

/** True when one folder lies inside the other. Its files would then be uploaded twice. */
export function sourcesOverlap(a: string, b: string): boolean {
  const [x, y] = [comparablePath(a), comparablePath(b)];
  const contains = (parent: string, child: string) => child.startsWith(/[/:]$/.test(parent) ? parent : `${parent}/`);
  return contains(x, y) || contains(y, x);
}

/**
 * Adds a one-way pair. Refuses an empty source, an unsafe destination, a phone folder that is already
 * covered by another pair, and a second pair with the same destination (their files would collide).
 */
export function addPair(pairs: FolderPair[], input: NewPairInput, id: string, now: number): AddPairResult {
  const sourceUri = input.sourceUri.trim();
  if (!sourceUri) return { ok: false, reason: "invalid-source" };
  const target = sanitizeTargetFolder(input.targetFolderPath);
  if (target === null || !input.targetChannelId) return { ok: false, reason: "invalid-target" };
  if (pairs.some((p) => p.sourceUri === sourceUri)) return { ok: false, reason: "duplicate-source" };
  if (pairs.some((p) => sourcesOverlap(p.sourceUri, sourceUri))) return { ok: false, reason: "overlapping-source" };
  if (pairs.some((p) => p.targetChannelId === input.targetChannelId && p.targetFolderPath === target)) {
    return { ok: false, reason: "duplicate-target" };
  }
  const pair: FolderPair = {
    id,
    sourceLabel: input.sourceLabel.trim() || sourceUri,
    sourceUri,
    targetChannelId: input.targetChannelId,
    targetFolderPath: target,
    enabled: true,
    createdAt: now,
  };
  return { ok: true, pairs: [...pairs, pair], pair };
}

export type PairChange = Partial<Pick<FolderPair, "sourceUri" | "sourceLabel" | "targetFolderPath">>;

/** Changes one side of a pair under the same rules as a new pair. */
export function updatePair(pairs: FolderPair[], id: string, change: PairChange): AddPairResult {
  const pair = pairs.find((p) => p.id === id);
  if (!pair) return { ok: false, reason: "invalid-source" };
  const next = { ...pair, ...change };
  const others = pairs.filter((p) => p.id !== id);
  const checked = addPair(
    others,
    {
      sourceLabel: next.sourceLabel,
      sourceUri: next.sourceUri,
      targetChannelId: next.targetChannelId,
      targetFolderPath: next.targetFolderPath,
    },
    id,
    pair.createdAt,
  );
  if (!checked.ok) return checked;
  const updated: FolderPair = { ...checked.pair, enabled: pair.enabled };
  return { ok: true, pair: updated, pairs: pairs.map((p) => (p.id === id ? updated : p)) };
}

/**
 * Removes the pair definition only. Local files and Telegram copies are untouched by design; the
 * caller must not delete any data as part of this operation.
 */
export function removePairDefinition(pairs: FolderPair[], id: string): FolderPair[] {
  return pairs.filter((p) => p.id !== id);
}

export function setPairEnabled(pairs: FolderPair[], id: string, enabled: boolean): FolderPair[] {
  return pairs.map((p) => (p.id === id ? { ...p, enabled } : p));
}
