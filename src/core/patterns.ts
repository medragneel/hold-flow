/**
 * Pattern formats (all are strings that look like WebExtension match patterns):
 *   *://*.site.com/*              whole site
 *   *://*.site.com/page           that page and its sub-paths (not /page-other)
 *   *://*.site.com/watch?v=abc    that page with that query value
 *   *://*.site.com/page*          prefix match (BlockX entries, default list)
 */
const PATTERN_RE = /^(\*|https?):\/\/(\*|\*\.[^/*]+|[^/*]+)(\/.*)$/;
const HOST_RE = /^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/;
const TRACKING_PARAM = /^(utm_.*|fbclid|gclid)$/i;

export const isValidPattern = (p: unknown): p is string =>
  typeof p === 'string' && PATTERN_RE.test(p);

export const normalizeHost = (host: string): string =>
  host.toLowerCase().replace(/\.+$/, '').replace(/^www\./, '');

/** Turns a domain, URL or match pattern typed by the user into a stored pattern. */
export function toPattern(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (!s) return null;
  if (s.startsWith('*://')) return isValidPattern(s) ? s : null;
  if (/\s/.test(s)) return null;

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`);
  } catch {
    return null;
  }
  const host = normalizeHost(url.hostname);
  if (!HOST_RE.test(host)) return null;

  const path = url.pathname.replace(/\/+$/, '').replace(/\*/g, '%2A');
  const params = new URLSearchParams(url.search);
  for (const key of [...params.keys()]) {
    const youtubeTime = key === 't' && /(^|\.)youtube\.com$/.test(host);
    if (TRACKING_PARAM.test(key) || youtubeTime) params.delete(key);
  }
  const query = params.toString().replace(/\*/g, '%2A');

  if (!path && !query) return `*://*.${host}/*`;
  return `*://*.${host}${path || '/'}${query ? `?${query}` : ''}`;
}

/** The default list keeps BlockX's prefix behaviour so protection never loosens. */
export function toDefaultPattern(line: string): string | null {
  const p = toPattern(line);
  if (!p || p.endsWith('*')) return p;
  return `${p}*`;
}

export function parseListLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));
}

export function domainOf(pattern: string): string {
  return (PATTERN_RE.exec(pattern)?.[2] ?? '').replace(/^\*\./, '');
}
