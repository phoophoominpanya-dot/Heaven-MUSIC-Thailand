export const APP_VERSION = '2.6.5';
export const APP_BUILD = 263;

export interface VersionManifest {
  version: string;
  minSupported?: string;
  build?: number;
  releaseDate?: string;
  notes?: string;
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function isRemoteVersionNewer(
  remote: Partial<VersionManifest> | null | undefined,
  currentVersion = APP_VERSION,
  currentBuild = APP_BUILD
): boolean {
  if (!remote) return false;
  if (typeof remote.build === 'number' && Number.isFinite(remote.build)) {
    if (remote.build > currentBuild) return true;
  }
  if (typeof remote.version === 'string' && remote.version.trim()) {
    return compareSemver(remote.version.trim(), currentVersion) > 0;
  }
  return false;
}

/**
 * Converts a GitHub repo link (e.g. "https://github.com/user/repo" or "user/repo")
 * or a raw JSON URL into a direct raw.githubusercontent.com URL pointing to public/version.json.
 */
export function normalizeGithubVersionUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  // Direct JSON endpoint (raw.githubusercontent.com or custom CDN)
  if (/\.json(\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }

  // Full GitHub repo URL, optionally with /tree/<branch>
  const ghMatch = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^/\s#?]+))?\/?$/i
  );
  if (ghMatch) {
    const [, owner, repo, branch] = ghMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch || 'main'}/public/version.json`;
  }

  // Shorthand "owner/repo"
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    const [, owner, repo] = shortMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/main/public/version.json`;
  }

  return trimmed;
}
