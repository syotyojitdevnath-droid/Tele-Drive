export interface ReleaseInfo {
  version: string;
  notes: string;
  pageUrl: string;
  /** Direct APK download link when the release has one. */
  apkUrl: string | null;
}

/** Turns "v1.2.3-beta" into [1, 2, 3]. */
function parts(version: string): number[] {
  return version
    .trim()
    .replace(/^v/i, "")
    .split(/[-+]/)[0]
    .split(".")
    .map((p) => parseInt(p, 10) || 0);
}

/** > 0 when a is newer than b. */
export function compareVersions(a: string, b: string): number {
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function isValidRepo(repo: string): boolean {
  return /^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repo.trim());
}

type GitHubRelease = {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  assets?: Array<{ name: string; browser_download_url: string }>;
};

function releaseFromApi(data: GitHubRelease, repo: string): ReleaseInfo {
  const version = (data.tag_name || data.name || "").trim();
  if (!version) throw new Error("no_tag");
  const apk = data.assets?.find((asset) => asset.name.toLowerCase().endsWith(".apk"));
  return {
    version: version.replace(/^v/i, ""),
    notes: (data.body || "").trim(),
    pageUrl: data.html_url || `https://github.com/${repo}/releases/latest`,
    apkUrl: apk?.browser_download_url ?? null,
  };
}

/**
 * GitHub's unauthenticated REST API has a shared rate limit. The public
 * Releases Atom feed is a separate read-only route and can still identify
 * the newest published release when the API returns 403/429 or is unavailable.
 */
async function fetchLatestReleaseFromFeed(repo: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  const response = await fetch(`https://github.com/${repo}/releases.atom`, {
    headers: { Accept: "application/atom+xml, application/xml, text/xml" },
    signal,
  });
  if (!response.ok) throw new Error(`feed:${response.status}`);

  const xml = await response.text();
  const entry = xml.match(/<entry(?:\\s[^>]*)?>([\\s\\S]*?)<\\/entry>/i)?.[1];
  if (!entry) throw new Error("feed:no_release");

  const title = entry.match(/<title(?:\\s[^>]*)?>([\\s\\S]*?)<\\/title>/i)?.[1]
    ?.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
  const link = entry.match(/<link\\b[^>]*href=["']([^"']+)["'][^>]*>/i)?.[1];
  if (!title || !link) throw new Error("feed:invalid_release");

  const pageUrl = link.replace(/&amp;/g, "&");
  const tag = pageUrl.match(/\\/releases\\/tag\\/([^/?#]+)/i)?.[1];
  const versionSource = tag ? decodeURIComponent(tag) : title;
  const version = versionSource.replace(/^v/i, "").trim();
  if (!version) throw new Error("no_tag");

  // TeleDrive's release workflow publishes one APK with this stable filename.
  const apkUrl = tag
    ? `https://github.com/${repo}/releases/download/${tag}/teledrive.apk`
    : null;

  return { version, notes: "", pageUrl, apkUrl };
}

export async function fetchLatestRelease(repo: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  const normalizedRepo = repo.trim();
  let apiError: unknown;

  try {
    const response = await fetch(`https://api.github.com/repos/${normalizedRepo}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
      signal,
    });

    if (response.status === 404) throw new Error("not_found");
    if (response.ok) return releaseFromApi(await response.json() as GitHubRelease, normalizedRepo);

    // 403 is commonly the unauthenticated API rate limit; 429 and 5xx
    // are also transient and should use the public feed fallback.
    if (response.status !== 403 && response.status !== 429 && response.status < 500) {
      throw new Error(`server:${response.status}`);
    }
    apiError = new Error(`server:${response.status}`);
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof Error && (error.message === "not_found" || /^server:4/.test(error.message))) {
      throw error;
    }
    apiError = error;
  }

  try {
    return await fetchLatestReleaseFromFeed(normalizedRepo, signal);
  } catch (feedError) {
    if (signal?.aborted) throw feedError;
    if (apiError instanceof Error && apiError.message.startsWith("server:")) throw apiError;
    throw new Error(feedError instanceof Error ? feedError.message : "update_unavailable");
  }
}
