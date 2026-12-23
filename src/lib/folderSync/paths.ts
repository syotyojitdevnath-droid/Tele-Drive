/**
 * Path sanitizing for local relative paths and TeleDrive destination folders. Anything that could
 * escape the destination (".." segments, absolute paths, control characters) is rejected.
 */

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Returns a safe "a/b/c.jpg" relative path, or null when the input cannot be made safe. */
export function sanitizeRelPath(input: string): string | null {
  const normalized = input.replace(/\\/g, "/");
  const segments: string[] = [];
  for (const raw of normalized.split("/")) {
    const seg = raw.trim();
    if (seg === "" || seg === ".") continue;
    if (seg === "..") return null;
    if (CONTROL_CHARS.test(seg)) return null;
    segments.push(seg);
  }
  return segments.length > 0 ? segments.join("/") : null;
}

/** Normalizes a TeleDrive destination folder to "/", "/A", "/A/B" form, or null when unsafe. */
export function sanitizeTargetFolder(input: string): string | null {
  if (input.trim() === "") return "/";
  const rel = sanitizeRelPath(input);
  return rel === null ? null : `/${rel}`;
}

/** Joins a destination folder and a relative path into the remote folder path of the file. */
export function remoteFolderFor(targetFolderPath: string, relPath: string): string {
  const parent = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
  const base = targetFolderPath === "/" ? "" : targetFolderPath.replace(/\/+$/, "");
  return parent ? `${base}/${parent}` || "/" : base || "/";
}
