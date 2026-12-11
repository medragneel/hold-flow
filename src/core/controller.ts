import type { Message } from '../services/messages';
import { blocklistCatalog } from '../features/blocklists/catalog';
import { loadLists, type Lists, type ReadFile } from '../features/blocklists/loader';
import { createMatcher, type Matcher } from './matcher';
import { normalizeHost, toPattern } from './patterns';
import { LEGACY_KEYS, STORAGE_KEY, loadState, newSite, type State } from './state';

export interface Storage {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

/** All blocking logic, with no direct dependency on browser APIs. */
export function createController(
  storage: Storage,
  readFile: ReadFile,
  now: () => number = Date.now,
) {
  let lists: Lists | null = null;
  let state: State | null = null;
  let matcher: Matcher = () => false;
  let queue: Promise<unknown> = Promise.resolve();

  const rebuild = () => {
    const custom = state?.sites.filter((s) => s.enabled).map((s) => s.pattern) ?? [];
    // Until settings load (or if they cannot), the default categories apply.
    const builtIn = blocklistCatalog
      .filter((c) => state?.categories[c.id] ?? c.enabledByDefault)
      .flatMap((c) => lists?.[c.id] ?? []);
    matcher = createMatcher([...builtIn, ...custom]);
  };

  async function init() {
    lists = await loadLists(readFile);
    rebuild(); // defaults protect even if storage fails below
    try {
      const loaded = loadState(await storage.get([STORAGE_KEY, ...LEGACY_KEYS]), now());
      state = loaded;
      rebuild(); // block the user's sites even if the write below fails
      await storage.set({ [STORAGE_KEY]: loaded });
    } catch (err) {
      console.error('Could not load saved settings', err);
    }
  }

  const ready = init();

  /** Writes run one at a time; memory only changes once storage succeeded. */
  function commit<T>(change: (draft: State) => T, rulesChanged = true): Promise<T> {
    const run = queue.then(async () => {
      if (!state) throw new Error('Saved settings are unavailable');
      const draft = structuredClone(state);
      const result = change(draft);
      await storage.set({ [STORAGE_KEY]: draft });
      state = draft;
      if (rulesChanged) rebuild();
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  function add(draft: State, pattern: string): boolean {
    delete draft.pending[pattern]; // blocking it again cancels a pending removal
    if (draft.sites.some((s) => s.id === pattern)) return false;
    draft.sites.push(newSite(pattern, now()));
    return true;
  }

  function analyzeUrl(input: string) {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      return { supported: false as const };
    }
    const sitePattern = toPattern(url.hostname);
    if (!/^https?:$/.test(url.protocol) || !sitePattern) return { supported: false as const };

    const full = toPattern(input);
    const pagePattern = full === sitePattern ? null : full;
    const has = (p: string) => !!state?.sites.some((s) => s.pattern === p);

    return {
      supported: true as const,
      url: input,
      host: normalizeHost(url.hostname),
      sitePattern,
      pagePattern,
      // Blocked as a whole if even an unrelated path on this host is blocked.
      siteBlocked: has(sitePattern) || matcher(`${url.origin}/holdflow-probe`),
      pageBlocked: matcher(input),
    };
  }

  async function handle(msg: Message) {
    await ready;
    switch (msg.action) {
      case 'getState':
        if (!state) throw new Error('Saved settings are unavailable');
        return {
          ...state,
          categoryList: blocklistCatalog.map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description,
            count: lists?.[c.id].length ?? 0,
          })),
        };

      // Turning protection on is instant and also cancels a pending turn-off.
      case 'enableCategory':
        return commit((d) => {
          d.categories[msg.category] = true;
          delete d.pendingCategories[msg.category];
          return { success: true };
        });

      case 'requestDisableCategory':
        return commit((d) => {
          if (!d.categories[msg.category]) return { success: false };
          d.pendingCategories[msg.category] ??= now() + d.removalDelayMinutes * 60_000;
          return { success: true };
        });

      case 'disableCategory':
        return commit((d) => {
          const unlocksAt = d.pendingCategories[msg.category];
          if (!unlocksAt || now() < unlocksAt) return { success: false, error: 'locked' };
          d.categories[msg.category] = false;
          delete d.pendingCategories[msg.category];
          return { success: true };
        });

      case 'analyzeUrl':
        return analyzeUrl(msg.url);

      case 'addPattern':
      case 'blockUrl': {
        let pattern: string | null;
        if (msg.action === 'addPattern') {
          pattern = toPattern(msg.pattern);
        } else {
          const info = analyzeUrl(msg.url);
          pattern = !info.supported
            ? null
            : msg.scope === 'page' ? info.pagePattern : info.sitePattern;
        }
        if (!pattern) return { success: false, error: 'Invalid domain or URL' };
        const valid = pattern;
        await commit((d) => add(d, valid));
        return { success: true, pattern: valid };
      }

      case 'requestRemoval':
        return commit((d) => {
          if (!d.sites.some((s) => s.id === msg.pattern)) return { success: false };
          d.pending[msg.pattern] ??= {
            siteId: msg.pattern,
            requestedAt: now(),
            unlocksAt: now() + d.removalDelayMinutes * 60_000,
          };
          return { success: true };
        });

      case 'cancelRemoval':
        return commit((d) => {
          delete d.pending[msg.pattern];
          return { success: true };
        });

      case 'removePattern':
        return commit((d) => {
          const entry = d.pending[msg.pattern];
          if (!entry || now() < entry.unlocksAt) return { success: false, error: 'locked' };
          d.sites = d.sites.filter((s) => s.id !== msg.pattern);
          delete d.pending[msg.pattern];
          return { success: true };
        });

      case 'importPatterns':
        return commit((d) => {
          let added = 0;
          let duplicates = 0;
          let invalid = 0;
          for (const raw of msg.patterns) {
            const p = toPattern(raw);
            if (!p) invalid++;
            else if (add(d, p)) added++;
            else duplicates++;
          }
          return { success: true, added, duplicates, invalid };
        });

      case 'resetCount':
        return commit((d) => {
          d.blockCount = 0;
          return { success: true };
        });
    }
  }

  return {
    ready,
    handle,
    isBlocked: (url: string) => matcher(url),
    countBlock: () => commit((d) => void d.blockCount++, false),
  };
}
