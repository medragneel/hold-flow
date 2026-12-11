/**
 * Reads plain domain lists, hosts files and simple AdGuard domain rules.
 * Anything else is rejected with a reason: guessing at a rule we do not
 * understand could block (or allow) far more than its author meant.
 */
import { toPattern } from '../../core/patterns';

export interface Rejected {
  line: number;
  text: string;
  reason: string;
}

export interface ParseResult {
  /** Domains, URLs or `*://` patterns, without duplicates. */
  entries: string[];
  duplicates: number;
  rejected: Rejected[];
}

const HOSTS_IP = /^(0\.0\.0\.0|127\.0\.0\.1|::1?|fe80::1(%\w+)?|ff0\d::\d|255\.255\.255\.255)$/i;
/** Standard lines found at the top of hosts files; not sites to block. */
const LOCAL_NAMES = /^(localhost(\.localdomain)?|local|broadcasthost|ip6-[\w-]+|0\.0\.0\.0)$/i;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

type LineResult = { entries: string[] } | { reason: string };

function parseLine(line: string): LineResult {
  if (line.startsWith('@@')) return { reason: 'allow rules are not imported' };
  if (/#[@?$%]*#/.test(line)) return { reason: 'page element rules are not supported' };
  if (line.startsWith('*://')) {
    return toPattern(line) ? { entries: [line] } : { reason: 'invalid pattern' };
  }

  if (line.startsWith('||')) {
    const match = /^\|\|(?:\*\.)?([^\^/$*|]+)\^\|?$/.exec(line);
    if (!match) return { reason: 'only ||domain^ rules are supported' };
    return domain(match[1]!);
  }

  const [first = '', ...rest] = line.split(/\s+/);
  if (rest.length) {
    if (!HOSTS_IP.test(first)) return { reason: 'unrecognised line' };
    const names = rest.filter((n) => !LOCAL_NAMES.test(n));
    if (names.some((n) => !toPattern(n))) return { reason: 'invalid domain' };
    return { entries: names.map((n) => n.toLowerCase()) };
  }

  if (line.startsWith('*.')) return domain(line.slice(2));
  if (/^[|/]|[*^$]/.test(line)) return { reason: 'unsupported filter syntax' };
  if (LOCAL_NAMES.test(line)) return { entries: [] };
  // user@host would silently turn into a rule for the host.
  if (/^[^/]*@/.test(line.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''))) return { reason: 'invalid domain' };
  if (IPV4.test(line) || !toPattern(line)) return { reason: 'invalid domain' };
  return { entries: [line] };
}

function domain(value: string): LineResult {
  return !/[:@?#]/.test(value) && toPattern(value)
    ? { entries: [value.toLowerCase()] }
    : { reason: 'invalid domain' };
}

export function parseList(text: string): ParseResult {
  const entries = new Map<string, string>(); // normalised pattern -> entry
  const rejected: Rejected[] = [];
  let duplicates = 0;

  text.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, index) => {
    // A comment marker after a space ends the line; "#" inside a URL does not.
    const line = raw.trim().replace(/\s+#.*$/, '');
    if (!line || /^(#|!|\/\/|\[)/.test(line)) return; // comments and headers

    const result = parseLine(line);
    if ('reason' in result) {
      rejected.push({ line: index + 1, text: line.slice(0, 60), reason: result.reason });
      return;
    }
    for (const entry of result.entries) {
      const key = toPattern(entry)!;
      if (entries.has(key)) duplicates++;
      else entries.set(key, entry);
    }
  });

  return { entries: [...entries.values()], duplicates, rejected };
}
