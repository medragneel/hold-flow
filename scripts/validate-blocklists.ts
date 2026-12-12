/** npm run lists:check — verifies the generated files in public/blocklists/. Exit 1 on any problem. */
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { blocklistCatalog } from '../src/features/blocklists/catalog';
import { parseList } from '../src/features/blocklists/parser';
import { COMPILED_HEADER } from '../src/features/blocklists/loader';
import { parseAllowList, validateCompiled } from '../src/features/blocklists/updater';

const root = join(import.meta.dirname, '..');
const allow = parseAllowList(existsSync(join(root, 'lists/allow.txt')) ? readFileSync(join(root, 'lists/allow.txt'), 'utf8') : '');
const meta = existsSync(join(root, 'public/blocklists/meta.json'))
  ? (JSON.parse(readFileSync(join(root, 'public/blocklists/meta.json'), 'utf8')) as { categories: Record<string, { count: number }> }).categories
  : {};
let failed = false;

for (const c of blocklistCatalog) {
  const path = join(root, 'public', 'blocklists', basename(c.file));
  if (!existsSync(path)) { console.error(`${c.id}: file missing`); failed = true; continue; }
  const text = readFileSync(path, 'utf8');
  if (!text.startsWith(COMPILED_HEADER)) { console.log(`${c.id}: hand-written list, not checked`); continue; }
  // Hand-picked entries are the owner's choice, so the allow list does not apply to them.
  const curatedPath = join(root, 'lists', 'curated', basename(c.file));
  const curated = new Set(existsSync(curatedPath) ? parseList(readFileSync(curatedPath, 'utf8')).entries : []);
  const problems = validateCompiled(text, new Set([...allow].filter((a) => !curated.has(a))));
  const declared = Number(/^# domains: (\d+)$/m.exec(text)?.[1]);
  const paths = text.split('\n').filter((l) => l.startsWith('*://')).length;
  if (meta[c.id] && meta[c.id]!.count !== declared + paths) problems.push(`meta.json says ${meta[c.id]!.count}, file has ${declared + paths}`);
  console.log(`${c.id}: ${problems.length ? 'PROBLEMS' : 'ok'} (${declared} domains)`);
  for (const p of problems) console.error(`  ${p}`);
  if (problems.length) failed = true;
}
process.exit(failed ? 1 : 0);
