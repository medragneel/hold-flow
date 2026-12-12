/**
 * The blocklist update pipeline, kept free of network and file access so it can
 * be tested. scripts/update-blocklists.ts supplies the downloads and files.
 *
 *   download -> extract domains -> check -> combine -> drop allowed
 *            -> drop redundant subdomains -> check -> compile
 */
import { HOST_RE, toPattern } from '../../core/patterns';
import { COMPILED_HEADER, type CategoryMeta } from './loader';
import { toDefaultPattern } from '../../core/patterns';
import { parseList } from './parser';

export interface SourceConfig {
  id: string;
  name: string;
  url: string;
  category: string;
  format: 'plain' | 'hosts' | 'adguard';
  license: string;
  licenseUrl?: string;
  repository?: string;
  enabled: boolean;
  /** Why a source is off, or what to review before turning it on. */
  note?: string;
}

export interface Limits {
  /** More rejected lines than this share means the upstream format changed. */
  maxRejectedRatio: number;
  /** A new list smaller than this share of the previous one is refused. */
  minKeepRatio: number;
  /** A source or category with fewer domains is refused, so an empty file never wins. */
  minDomains: number;
}
export const DEFAULT_LIMITS: Limits = { maxRejectedRatio: 0.05, minKeepRatio: 0.7, minDomains: 1 };

export interface Extracted {
  domains: string[];
  /** Entries that carry a path; community lists should only hold whole sites. */
  skippedPaths: number;
  rejected: number;
  /** Lines that held data (not comments or blanks). */
  lines: number;
}

const WHOLE_DOMAIN = /^\*:\/\/\*\.([^/*]+)\/\*$/;

/** Reads an upstream file in any supported format and keeps only whole sites. */
export function extractDomains(text: string): Extracted {
  const { entries, rejected, duplicates } = parseList(text);
  const domains: string[] = [];
  let skippedPaths = 0;
  for (const entry of entries) {
    const m = WHOLE_DOMAIN.exec(toPattern(entry) ?? '');
    if (m) domains.push(m[1]!);
    else skippedPaths++;
  }
  return {
    domains,
    skippedPaths,
    rejected: rejected.length,
    lines: entries.length + rejected.length + duplicates,
  };
}

/** Why an upstream file should not be used, or null if it looks healthy. */
export function checkSource(
  name: string, got: Extracted, previousCount: number | undefined, limits: Limits = DEFAULT_LIMITS,
): string | null {
  if (got.domains.length < limits.minDomains) return `${name}: no usable domains`;
  if (got.lines && got.rejected / got.lines > limits.maxRejectedRatio) {
    return `${name}: ${got.rejected} of ${got.lines} lines were not understood (format changed?)`;
  }
  if (previousCount && got.domains.length < previousCount * limits.minKeepRatio) {
    return `${name}: ${got.domains.length} domains, down from ${previousCount}`;
  }
  return null;
}

export interface Combined {
  domains: string[];
  /** Listed twice across sources. */
  duplicates: number;
  /** Removed because the allow list names them. */
  allowed: number;
  /** Removed because a parent domain is already blocked. */
  redundant: number;
}

/**
 * Merges lists. The allow list only applies to community lists: an entry
 * removes that exact domain, never its subdomains, so allowing a site does not
 * reopen everything under it. Hand-picked (curated) entries are always kept.
 * Blocking `a.com` already blocks `x.a.com`, so the longer one is dropped.
 */
export function combine(community: string[][], allow: ReadonlySet<string> = new Set(), curated: string[] = []): Combined {
  const theirs = new Set<string>();
  let total = curated.length;
  for (const part of community) for (const d of part) { total++; theirs.add(d.toLowerCase()); }
  let allowed = 0;
  for (const a of allow) if (theirs.delete(a.toLowerCase())) allowed++;

  const all = new Set<string>(theirs);
  for (const d of curated) all.add(d.toLowerCase());
  const duplicates = total - allowed - all.size;

  const kept: string[] = [];
  for (const d of all) {
    let covered = false;
    for (let i = d.indexOf('.'); i !== -1 && d.indexOf('.', i + 1) !== -1; i = d.indexOf('.', i + 1)) {
      if (all.has(d.slice(i + 1))) { covered = true; break; }
    }
    if (!covered) kept.push(d);
  }
  kept.sort();
  return { domains: kept, duplicates, allowed, redundant: all.size - kept.length };
}

export function parseAllowList(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim().toLowerCase();
    if (line && HOST_RE.test(line)) out.add(line);
  }
  return out;
}

/** Why a finished category should not replace the current file, or null. */
export function checkCategory(
  name: string, count: number, previousCount: number | undefined, limits: Limits = DEFAULT_LIMITS,
): string | null {
  if (count < limits.minDomains) return `${name}: result is empty`;
  if (previousCount && count < previousCount * limits.minKeepRatio) {
    return `${name}: ${count} domains, down from ${previousCount}`;
  }
  return null;
}

export interface CompileInfo {
  category: string;
  sources: Pick<SourceConfig, 'name' | 'license' | 'url'>[];
  curated: boolean;
}

/** The file the extension loads. No dates, so unchanged content gives an identical file. */
export function compile(domains: string[], paths: string[], info: CompileInfo): string {
  const head = [
    COMPILED_HEADER,
    `# category: ${info.category}`,
    `# domains: ${domains.length}`,
    ...(info.curated ? ['# includes: hand-picked entries (lists/curated)'] : []),
    ...info.sources.map((s) => `# source: ${s.name} (${s.license}) ${s.url}`),
    '# Generated by scripts/update-blocklists.ts. Do not edit; change lists/ and run npm run lists:update.',
  ];
  return `${[...head, ...paths, ...domains].join('\n')}\n`;
}

/** Checks a generated file the way the extension will read it. Returns problems, empty if fine. */
export function validateCompiled(text: string, allow: ReadonlySet<string> = new Set()): string[] {
  const problems: string[] = [];
  if (!text.startsWith(COMPILED_HEADER)) return ['missing header'];
  const declared = /^# domains: (\d+)$/m.exec(text)?.[1];
  const seen = new Set<string>();
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('*://')) continue;
    if (!HOST_RE.test(line)) problems.push(`invalid line: ${line.slice(0, 40)}`);
    else if (seen.has(line)) problems.push(`duplicate: ${line}`);
    seen.add(line);
  }
  if (declared === undefined || Number(declared) !== seen.size) {
    problems.push(`header says ${declared ?? 'nothing'} domains, file has ${seen.size}`);
  }
  for (const a of allow) if (seen.has(a)) problems.push(`allow-listed site is blocked: ${a}`);
  for (const d of seen) {
    for (let i = d.indexOf('.'); i !== -1 && d.indexOf('.', i + 1) !== -1; i = d.indexOf('.', i + 1)) {
      if (seen.has(d.slice(i + 1))) { problems.push(`redundant: ${d}`); break; }
    }
    if (problems.length >= 10) break;
  }
  return problems.slice(0, 10);
}

export interface BuildInput {
  category: { id: string; name: string };
  /** Downloaded text for each enabled source. */
  downloads: { source: SourceConfig; text: string }[];
  /** lists/curated/<file>, or null when there is none. */
  curatedText: string | null;
  allow: ReadonlySet<string>;
  previous?: CategoryMeta;
  limits?: Limits;
}
export type BuildResult =
  | { ok: true; text: string; count: number; meta: Omit<CategoryMeta, 'updatedAt'>; stats: Combined }
  | { ok: false; error: string };

/** Everything between "downloaded" and "written", with every refusal in one place. */
export function buildCategory(input: BuildInput): BuildResult {
  const limits = input.limits ?? DEFAULT_LIMITS;
  const extracted: { source: SourceConfig; data: Extracted }[] = [];
  for (const { source, text } of input.downloads) {
    const data = extractDomains(text);
    const problem = checkSource(source.name, data, input.previous?.sources.find((s) => s.id === source.id)?.domains, limits);
    if (problem) return { ok: false, error: problem };
    extracted.push({ source, data });
  }

  const curated = parseList(input.curatedText ?? '').entries
    .map((e) => toDefaultPattern(e))
    .filter((p): p is string => !!p);
  const whole = (p: string) => /^\*:\/\/\*\.([^/*]+)\/\*$/.exec(p)?.[1];
  const curatedDomains = curated.flatMap((p) => whole(p) ?? []);
  const curatedPaths = curated.filter((p) => !whole(p));

  const merged = combine(extracted.map((e) => e.data.domains), input.allow, curatedDomains);
  const count = merged.domains.length + curatedPaths.length;
  const problem = checkCategory(input.category.name, count, input.previous?.count, limits);
  if (problem) return { ok: false, error: problem };

  const text = compile(merged.domains, curatedPaths, {
    category: input.category.id,
    sources: extracted.map((e) => e.source),
    curated: input.curatedText !== null,
  });
  return {
    ok: true, text, count, stats: merged,
    meta: {
      count,
      curated: curated.length,
      sources: extracted.map(({ source, data }) => ({
        id: source.id, name: source.name, url: source.url, license: source.license,
        licenseUrl: source.licenseUrl, domains: data.domains.length,
      })),
    },
  };
}
