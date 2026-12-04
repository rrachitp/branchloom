/**
 * Update check against GitHub Releases. Only reads public release metadata;
 * nothing about the user is sent. Installing stays a manual, informed step.
 */
import type { FetchLike } from './llm/client';

export const RELEASES_API = 'https://api.github.com/repos/rrachitp/branchloom/releases/latest';
export const RELEASES_PAGE = 'https://github.com/rrachitp/branchloom/releases';

/** Compares "1.2.3", "v1.2.3" or "1.2.3-beta.1". Returns -1, 0 or 1. Pre-releases sort before releases. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core = '', pre = ''] = v.trim().replace(/^v/i, '').split('-', 2);
    const nums = core.split('.').map((n) => Number.parseInt(n, 10) || 0);
    while (nums.length < 3) nums.push(0);
    return { nums, pre };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre.localeCompare(y.pre, undefined, { numeric: true }) > 0 ? 1 : -1;
}

export interface UpdateInfo {
  available: boolean;
  latest: string;
  url: string;
  notes: string;
}

export async function checkForUpdate(
  current: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal,
): Promise<UpdateInfo> {
  const res = await fetchImpl(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, signal });
  if (res.status === 404) return { available: false, latest: current, url: RELEASES_PAGE, notes: '' };
  if (!res.ok) throw new Error(`GitHub answered ${res.status}. Try again later.`);
  const json = (await res.json()) as {
    tag_name?: unknown;
    html_url?: unknown;
    body?: unknown;
    draft?: unknown;
    prerelease?: unknown;
  };
  const latest = typeof json.tag_name === 'string' ? json.tag_name.replace(/^v/i, '') : current;
  const url =
    typeof json.html_url === 'string' && json.html_url.startsWith('https://github.com/')
      ? json.html_url
      : RELEASES_PAGE;
  return {
    available: !json.draft && !json.prerelease && compareVersions(latest, current) > 0,
    latest,
    url,
    notes: typeof json.body === 'string' ? json.body.slice(0, 2000) : '',
  };
}
