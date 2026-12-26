/**
 * Folder-to-folder download destinations.
 *
 * Each mapping sends files from one TeleDrive folder into one Android folder
 * the user picked with the system picker. The tree URI is persisted by Android,
 * so it survives a restart. A file that is not mapped uses the optional default
 * folder, or the normal save dialog when there is no default.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { androidBridge, hasAndroidBridge } from "../native/androidBridge";
import { normalizeFolderPath } from "../utils";

export interface DownloadMapping {
  id: string;
  /** TeleDrive folder, for example "/Picture". */
  sourcePath: string;
  /** Android tree URI from ACTION_OPEN_DOCUMENT_TREE. */
  destUri: string;
  destLabel: string;
}

interface DownloadMappingState {
  mappings: DownloadMapping[];
  defaultDestUri: string | null;
  defaultDestLabel: string | null;
  addMapping: (mapping: Omit<DownloadMapping, "id">) => void;
  updateMapping: (id: string, patch: Partial<Omit<DownloadMapping, "id">>) => void;
  removeMapping: (id: string) => void;
  setDefaultDest: (dest: { uri: string; label: string } | null) => void;
}

function cleanPath(path: string): string {
  const normalized = normalizeFolderPath(path || "/");
  return normalized === "" ? "/" : normalized;
}

export const useDownloadMappings = create<DownloadMappingState>()(
  persist(
    (set) => ({
      mappings: [],
      defaultDestUri: null,
      defaultDestLabel: null,
      addMapping: (mapping) =>
        set((state) => ({
          mappings: [
            ...state.mappings.filter((item) => item.sourcePath !== cleanPath(mapping.sourcePath)),
            {
              id: `dl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
              sourcePath: cleanPath(mapping.sourcePath),
              destUri: mapping.destUri,
              destLabel: mapping.destLabel,
            },
          ],
        })),
      updateMapping: (id, patch) =>
        set((state) => ({
          mappings: state.mappings.map((item) =>
            item.id === id
              ? {
                  ...item,
                  ...patch,
                  ...(patch.sourcePath ? { sourcePath: cleanPath(patch.sourcePath) } : {}),
                }
              : item,
          ),
        })),
      removeMapping: (id) =>
        set((state) => ({ mappings: state.mappings.filter((item) => item.id !== id) })),
      setDefaultDest: (dest) =>
        set({
          defaultDestUri: dest?.uri ?? null,
          defaultDestLabel: dest?.label ?? null,
        }),
    }),
    { name: "teledrive-download-mappings" },
  ),
);

/** The mapping for this exact TeleDrive folder, if the user created one. */
export function mappingForFolder(folderPath: string): DownloadMapping | null {
  const path = cleanPath(folderPath);
  return useDownloadMappings.getState().mappings.find((item) => item.sourcePath === path) ?? null;
}

export function defaultDownloadDest(): { uri: string; label: string } | null {
  const { defaultDestUri, defaultDestLabel } = useDownloadMappings.getState();
  if (!defaultDestUri) return null;
  return { uri: defaultDestUri, label: defaultDestLabel || "Downloads" };
}

/**
 * Creates a new file in the mapped Android folder.
 * Returns null when there is no mapping and no default, or when this is not Android.
 * A failure falls back to the save dialog instead of overwriting anything.
 */
export async function resolveMappedDownloadUri(
  fileName: string,
  folderPath: string | undefined,
  mime: string,
): Promise<string | null> {
  if (!hasAndroidBridge()) return null;
  const mapped = folderPath ? mappingForFolder(folderPath) : null;
  const dest = mapped ? { uri: mapped.destUri } : defaultDownloadDest();
  if (!dest?.uri) return null;
  try {
    return await androidBridge.createMappedDownload(dest.uri, fileName, mime || "application/octet-stream");
  } catch {
    return null;
  }
}
