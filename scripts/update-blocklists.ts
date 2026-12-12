/**
 * Downloads the community lists named in lists/sources.json, merges them with
 * lists/curated/, and writes validated files to public/blocklists/.
 *
 *   npm run lists:update              update every category
 *   npm run lists:update -- --only=adult
 *   npm run lists:update -- --force   accept a list that shrank a lot
 *   npm run lists:update -- --dry-run write nothing
 *
 * A category is only replaced when every step passes. Otherwise the current
 * file stays in place, the problem is printed, and the exit code is 1.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { blocklistCatalog } from '../src/features/blocklists/catalog';
import type { ListMeta } from '../src/features/blocklists/loader';
import { DEFAULT_LIMITS, buildCategory, parseAllowList, type SourceConfig } from '../src/features/blocklists/updater';

const root = join(import.meta.dirname, '..');
const outDir = join(root, 'public', 'blocklists');
const args = process.argv.slice(2);
const force = args.includes('--force');
const dryRun = args.includes('--dry-run');
const only = args.find((a) => a.startsWith('--only='))?.slice(7);
const limits = force ? { ...DEFAULT_LIMITS, minKeepRatio: 0 } : DEFAULT_LIMITS;
const MAX_CHARS = 200 * 1024 * 1024;

async function download(url: string): Promise<string> {
  if (!url.startsWith('https://')) throw new Error('only https downloads are allowed');
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(180_000), redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (text.length > MAX_CHARS) throw new Error('file is larger than 200 MB');
      return text;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  throw lastError;
}

const read = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function writeAtomic(path: string, text: string) {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path); // never leaves a half-written list behind
}

const sources = (JSON.parse(readFileSync(join(root, 'lists', 'sources.json'), 'utf8')) as { sources: SourceConfig[] }).sources;
const allow = parseAllowList(read(join(root, 'lists', 'allow.txt')) ?? '');
const previous: ListMeta = (() => {
  try { return (JSON.parse(read(join(outDir, 'meta.json')) ?? '{}') as { categories?: ListMeta }).categories ?? {}; }
  catch { return {}; }
})();

const problems: string[] = [];
const next: ListMeta = { ...previous };
let changed = 0;

for (const category of blocklistCatalog) {
  if (only && only !== category.id) continue;
  const file = basename(category.file);
  const active = sources.filter((s) => s.enabled && s.category === category.id && s.url);
  const curatedText = read(join(root, 'lists', 'curated', file));
  if (!active.length && curatedText === null) continue; // nothing to build from: leave the file alone

  try {
    const prev = previous[category.id];
    const downloads: { source: SourceConfig; text: string }[] = [];
    for (const source of active) downloads.push({ source, text: await download(source.url) });

    const built = buildCategory({ category, downloads, curatedText, allow, previous: prev, limits });
    if (!built.ok) throw new Error(built.error);

    const target = join(outDir, file);
    const current = read(target);
    const unchanged = current !== null && sha(current) === sha(built.text);
    console.log(`${category.id}: ${built.count} domains (${built.stats.redundant} redundant, ${built.stats.allowed} allowed)${unchanged ? ', unchanged' : ''}`);
    next[category.id] = { ...built.meta, updatedAt: unchanged && prev ? prev.updatedAt : Date.now() };

    if (!unchanged && !dryRun) {
      mkdirSync(join(root, 'lists', 'backup'), { recursive: true });
      mkdirSync(outDir, { recursive: true });
      if (current !== null) copyFileSync(target, join(root, 'lists', 'backup', file)); // previous version
      writeAtomic(target, built.text);
      changed++;
    }
  } catch (err) {
    problems.push(`${category.id}: ${(err as Error).message}`);
    console.error(`${category.id}: NOT UPDATED. ${(err as Error).message}`);
  }
}

if (!dryRun) writeAtomic(join(outDir, 'meta.json'), `${JSON.stringify({ version: 1, categories: next }, null, 2)}\n`);
console.log(`\n${changed} file(s) changed, ${problems.length} problem(s).`);
if (problems.length) process.exit(1);
