import { toDefaultPattern } from '../../core/patterns';
import { blocklistCatalog, type CategoryId } from './catalog';
import { parseList } from './parser';

export type Lists = Record<CategoryId, string[]>;
export type ReadFile = (file: string) => Promise<string>;

/** Used only if the adult list cannot be read (same safety net as BlockX). */
const ADULT_FALLBACK = ['pornhub.com', 'xvideos.com', 'xnxx.com'];

const toPatterns = (lines: string[]) => [
  ...new Set(lines.map(toDefaultPattern).filter((p): p is string => !!p)),
];

/** Each file loads on its own, so one bad file cannot disable the others. */
export async function loadLists(read: ReadFile): Promise<Lists> {
  const loaded = await Promise.all(
    blocklistCatalog.map(async ({ id, file }) => {
      let patterns: string[] = [];
      try {
        const { entries, rejected } = parseList(await read(file));
        if (rejected.length) console.warn(`${file}: skipped ${rejected.length} lines`, rejected[0]);
        patterns = toPatterns(entries);
      } catch (err) {
        console.error(`Could not load ${file}`, err);
      }
      if (!patterns.length && id === 'adult') patterns = toPatterns(ADULT_FALLBACK);
      return [id, patterns] as const;
    }),
  );
  return Object.fromEntries(loaded) as Lists;
}
