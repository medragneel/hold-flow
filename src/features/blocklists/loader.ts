import { HOST_RE, toDefaultPattern } from '../../core/patterns';
import { blocklistCatalog, type CategoryId } from './catalog';
import { parseList } from './parser';

/** Whole sites go in a set (fast, small); entries with a path stay as patterns. */
export interface CategoryList {
  patterns: string[];
  domains: ReadonlySet<string>;
}
export type Lists = Record<CategoryId, CategoryList>;
export type ReadFile = (file: string) => Promise<string>;

export const listSize = (l: CategoryList) => l.patterns.length + l.domains.size;

/** Written by scripts/update-blocklists.ts. Lines are already checked, so they load without the full parser. */
export const COMPILED_HEADER = '# holdflow-list v1';

/** Used only if the adult list cannot be read (same safety net as BlockX). */
const ADULT_FALLBACK = ['pornhub.com', 'xvideos.com', 'xnxx.com'];

const WHOLE_DOMAIN = /^\*:\/\/\*\.([^/*]+)\/\*$/;

/** Splits entries from the parser into whole sites and path rules. */
function split(lines: string[]): CategoryList {
  const domains = new Set<string>();
  const patterns = new Set<string>();
  for (const line of lines) {
    const p = toDefaultPattern(line);
    if (!p) continue;
    const w = WHOLE_DOMAIN.exec(p);
    if (w) domains.add(w[1]!.toLowerCase());
    else patterns.add(p);
  }
  return { patterns: [...patterns], domains };
}

/** A compiled file: one site name per line (or a `*://` pattern), comments start with #. */
function readCompiled(text: string): { list: CategoryList; skipped: number } {
  const domains = new Set<string>();
  const patterns: string[] = [];
  let skipped = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.charCodeAt(0) === 35) continue;
    if (HOST_RE.test(line)) domains.add(line);
    else if (line.startsWith('*://') && toDefaultPattern(line) === line) patterns.push(line);
    else skipped++;
  }
  return { list: { patterns, domains }, skipped };
}

export function parseListFile(text: string): { list: CategoryList; skipped: number } {
  const body = text.replace(/^\uFEFF/, '');
  if (body.startsWith(COMPILED_HEADER)) return readCompiled(body);
  const { entries, rejected } = parseList(body);
  return { list: split(entries), skipped: rejected.length };
}

/** Each file loads on its own, so one bad file cannot disable the others. */
export async function loadLists(read: ReadFile): Promise<Lists> {
  const loaded = await Promise.all(
    blocklistCatalog.map(async ({ id, file }) => {
      let list: CategoryList = { patterns: [], domains: new Set() };
      try {
        const { list: parsed, skipped } = parseListFile(await read(file));
        if (skipped) console.warn(`${file}: skipped ${skipped} lines`);
        list = parsed;
      } catch (err) {
        console.error(`Could not load ${file}`, err);
      }
      if (!listSize(list) && id === 'adult') list = split(ADULT_FALLBACK);
      return [id, list] as const;
    }),
  );
  return Object.fromEntries(loaded) as Lists;
}

export interface SourceInfo {
  id: string;
  name: string;
  url: string;
  license: string;
  licenseUrl?: string;
  domains: number;
}
export interface CategoryMeta {
  /** Domains in the compiled file. */
  count: number;
  /** When the file's content last changed. */
  updatedAt: number;
  sources: SourceInfo[];
  curated: number;
}
export type ListMeta = Partial<Record<CategoryId, CategoryMeta>>;

/** Information about where each list came from. Missing or unreadable is fine. */
export async function loadMeta(read: ReadFile): Promise<ListMeta> {
  try {
    const raw = JSON.parse(await read('blocklists/meta.json')) as { categories?: unknown };
    return typeof raw.categories === 'object' && raw.categories !== null ? (raw.categories as ListMeta) : {};
  } catch {
    return {};
  }
}
