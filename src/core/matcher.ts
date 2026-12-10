import { normalizeHost } from './patterns';

interface Rule {
  scheme: string;
  subdomains: boolean;
  test: (path: string, query: string) => boolean;
}

export type Matcher = (url: string) => boolean;

const SCHEMES = new Set(['http:', 'https:', 'ws:', 'wss:']);

/** Decode and lowercase so /r/%6Eame and /R/Name cannot slip past a rule. */
function canon(s: string): string {
  try {
    return decodeURIComponent(s).toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

function pathTest(rulePath: string): Rule['test'] {
  if (rulePath === '/*') return () => true;

  if (rulePath.includes('*')) {
    const source = canon(rulePath)
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    const re = new RegExp(`^${source}$`);
    return (path, query) => re.test(canon(path + query));
  }

  const q = rulePath.indexOf('?');
  const base = canon(q === -1 ? rulePath : rulePath.slice(0, q));
  const wanted = [...new URLSearchParams(q === -1 ? '' : rulePath.slice(q))];

  return (path, query) => {
    const p = canon(path).replace(/\/+$/, '') || '/';
    const pathOk = p === base || (base !== '/' && p.startsWith(`${base}/`));
    if (!pathOk) return false;
    const have = new URLSearchParams(query);
    return wanted.every(([k, v]) => have.getAll(k).includes(v));
  };
}

export function createMatcher(patterns: Iterable<string>): Matcher {
  const byHost = new Map<string, Rule[]>();

  for (const pattern of patterns) {
    const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
    if (!m) continue;
    const [, scheme, rawHost, path] = m as unknown as [string, string, string, string];
    const subdomains = rawHost.startsWith('*.') || rawHost === '*';
    const host = rawHost === '*' ? '*' : rawHost.replace(/^\*\./, '').toLowerCase();
    const rules = byHost.get(host) ?? [];
    rules.push({ scheme, subdomains, test: pathTest(path) });
    byHost.set(host, rules);
  }

  return (input) => {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return false;
    }
    if (!SCHEMES.has(url.protocol)) return false;

    const host = url.hostname.toLowerCase().replace(/\.+$/, '');
    const labels = host.split('.');
    const candidates = [...labels.map((_, i) => labels.slice(i).join('.')), '*'];

    return candidates.some((candidate) =>
      (byHost.get(candidate) ?? []).some((rule) => {
        const hostOk =
          rule.subdomains || candidate === host || candidate === normalizeHost(host);
        const schemeOk = rule.scheme === '*' || `${rule.scheme}:` === url.protocol;
        return hostOk && schemeOk && rule.test(url.pathname, url.search);
      }),
    );
  };
}
