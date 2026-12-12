import { covers, isAllowed, toAllowDomain } from '../features/allowlist';
import { HISTORY_LIMIT, isActive, remainingMs, type FocusSession } from '../features/focus';
import { prune, recordBlock, recordFocus, summarize, dayKey } from '../features/stats';
import { MAX_SCHEDULES, isScheduleActive } from '../features/schedule';
import { weakens, type Protection } from '../features/protection';
import { parseList } from '../features/blocklists/parser';
import { MAX_IMPORT_ENTRIES, type Message } from '../services/messages';
import { blocklistCatalog } from '../features/blocklists/catalog';
import { listSize, loadLists, loadMeta, type ListMeta, type Lists, type ReadFile } from '../features/blocklists/loader';
import { createMatcher, type Matcher } from './matcher';
import { domainOf, normalizeHost, prettyPattern, toPattern } from './patterns';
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
  let meta: ListMeta = {};
  let state: State | null = null;
  // One matcher per category, built once: toggling never re-parses a list.
  let categoryMatchers: [string, Matcher][] = [];
  let customMatcher: Matcher = () => false;
  let queue: Promise<unknown> = Promise.resolve();

  const rebuild = () => {
    customMatcher = createMatcher(state?.sites.filter((s) => s.enabled).map((s) => s.pattern) ?? []);
  };

  /** Ids of the enabled lists ("custom" is the user's own) that would block this URL, ignoring exceptions. */
  function blockingIds(url: string): string[] {
    // Until settings load (or if they cannot), the default categories apply.
    const names = categoryMatchers
      .filter(([id, match]) => {
        const category = blocklistCatalog.find((c) => c.id === id)!;
        const on = state?.categories[category.id] ?? category.enabledByDefault;
        // A focus session blocks its categories even if they are normally off.
        const inSession = isActive(state?.focusSession, now()) && state!.focusSession!.categories.includes(category.id);
        const scheduled = !!state?.schedules.some((s) => s.categories.includes(category.id) && isScheduleActive(s, now()));
        return (on || inSession || scheduled) && match(url);
      })
      .map(([id]) => id as string);
    return customMatcher(url) ? [...names, 'custom'] : names;
  }

  /** Names of the lists that would block this URL, ignoring exceptions. */
  const blockedBy = (url: string): string[] =>
    blockingIds(url).map((id) => (id === 'custom' ? 'your list' : blocklistCatalog.find((c) => c.id === id)!.name));

  /** Precedence: exceptions first, then categories, then the user's own list. */
  const isBlocked = (url: string) =>
    !isAllowed(state?.allowlist ?? [], url) && blockedBy(url).length > 0;

  async function init() {
    lists = await loadLists(readFile); // defaults protect even if storage fails below
    meta = await loadMeta(readFile);
    categoryMatchers = blocklistCatalog.map((c) => [c.id, createMatcher(lists![c.id].patterns, lists![c.id].domains)]);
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

  const LOCKED = { success: false, error: 'Locked until the focus session ends' } as const;
  /** Strict mode: while a session runs, nothing can be unblocked. */
  const locked = (d: State) => d.protectionMode === 'strict' && isActive(d.focusSession, now());

  function record(d: State, s: FocusSession, status: 'completed' | 'cancelled', endedAt: number) {
    d.focusHistory = [
      ...d.focusHistory,
      {
        id: s.id, startedAt: s.startedAt, endedAt, status, categories: s.categories,
        durationMinutes: Math.round((s.elapsedMs + (s.runningSince === null ? 0 : endedAt - s.runningSince)) / 60_000),
      },
    ].slice(-HISTORY_LIMIT);
    recordFocus(d.stats, d.focusHistory.at(-1)!.durationMinutes, status === 'completed', endedAt);
    d.focusSession = null;
  }

  /** Moves a session whose time is up into the history. */
  function finalize(d: State) {
    prune(d.stats, d.retentionDays, now());
    const s = d.focusSession;
    if (s && remainingMs(s, now()) <= 0) {
      record(d, s, 'completed', s.runningSince === null ? now() : s.runningSince + (s.durationMs - s.elapsedMs));
    }
  }

  function focusView(d: State) {
    const s = d.focusSession;
    if (!isActive(s, now())) return null;
    const left = remainingMs(s, now());
    return {
      categories: s.categories.map((id) => blocklistCatalog.find((c) => c.id === id)!.name),
      durationMinutes: Math.round(s.durationMs / 60_000),
      paused: s.runningSince === null,
      remainingMs: left,
      endsAt: s.runningSince === null ? null : now() + left,
    };
  }

  /** Writes run one at a time; memory only changes once storage succeeded. */
  function commit<T>(change: (draft: State) => T, rulesChanged = true): Promise<T> {
    const run = queue.then(async () => {
      if (!state) throw new Error('Saved settings are unavailable');
      const draft = structuredClone(state);
      finalize(draft);
      const result = change(draft);
      await storage.set({ [STORAGE_KEY]: draft });
      state = draft;
      if (rulesChanged) rebuild();
      return result;
    });
    queue = run.catch(() => {});
    return run;
  }

  /** Blocking something also cancels a pending removal or exception for it. */
  function add(draft: State, patterns: string[]): number {
    const known = new Set(draft.sites.map((s) => s.id));
    const domains = new Set(patterns.map(domainOf));
    draft.allowlist = draft.allowlist.filter((e) => e.active || !domains.has(e.domain));
    let added = 0;
    for (const pattern of patterns) {
      delete draft.pending[pattern];
      if (known.has(pattern)) continue;
      known.add(pattern);
      draft.sites.push(newSite(pattern, now()));
      added++;
    }
    return added;
  }

  /** How long a weakening change has to wait. Normal mode: not at all. */
  const waitMs = (d: State) =>
    d.protectionMode === 'normal' ? 0 : d.removalDelayMinutes * 60_000;

  function applyProtection(d: State, to: Protection) {
    d.protectionMode = to.mode;
    d.removalDelayMinutes = to.delayMinutes;
    d.pendingProtection = null;
    if (to.mode !== 'normal') return;
    // No more waiting: what was counting down can be confirmed now.
    for (const entry of Object.values(d.pending)) entry.unlocksAt = now();
    for (const id of Object.keys(d.pendingCategories) as (keyof State['categories'])[]) {
      d.pendingCategories[id] = now();
    }
    for (const entry of d.allowlist) entry.unlocksAt = Math.min(entry.unlocksAt, now());
    for (const s of d.schedules) if (s.removalUnlocksAt !== null) s.removalUnlocksAt = now();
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
    const exception = state?.allowlist.find((e) => e.active && covers(e, url.hostname));

    return {
      supported: true as const,
      url: input,
      host: normalizeHost(url.hostname),
      sitePattern,
      pagePattern,
      exception: exception?.domain ?? null,
      blockedBy: exception ? [] : blockedBy(input),
      // Blocked as a whole if even an unrelated path on this host is blocked.
      siteBlocked: isBlocked(`${url.origin}/holdflow-probe`),
      pageBlocked: isBlocked(input),
    };
  }

  async function handle(msg: Message) {
    await ready;
    await queue; // a read never sees the state from before a pending write
    if (state?.focusSession && !isActive(state.focusSession, now())) await commit(() => 0, false);
    switch (msg.action) {
      case 'getState':
        if (!state) throw new Error('Saved settings are unavailable');
        const { stats: _stats, ...rest } = state; // statistics have their own message
        return {
          ...rest,
          focus: focusView(state),
          locked: locked(state),
          schedules: state.schedules.map((s) => ({ ...s, active: isScheduleActive(s, now()) })),
          allowlist: state.allowlist.map((e) => ({
            ...e,
            conflicts: blockedBy(`https://${e.domain}/`),
          })),
          categoryList: blocklistCatalog.map((c) => ({
            id: c.id,
            name: c.name,
            description: c.description,
            source: c.source,
            count: lists ? listSize(lists[c.id]) : 0,
            updatedAt: meta[c.id]?.updatedAt ?? null,
            sources: (meta[c.id]?.sources ?? []).map((s) => ({ name: s.name, license: s.license, url: s.url })),
          })),
        };

      // Small answer for the popup, which must stay fast with large lists.
      case 'getSummary':
        if (!state) throw new Error('Saved settings are unavailable');
        return {
          blockCount: state.blockCount,
          siteCount: state.sites.length,
          activeCategories: blocklistCatalog.filter((c) => state!.categories[c.id]).map((c) => c.name),
          removalDelayMinutes: state.removalDelayMinutes,
          protectionMode: state.protectionMode,
          onboardingCompleted: state.onboardingCompleted,
          blockedToday: state.stats[dayKey(now())]?.blocked ?? 0,
          activeSchedules: state.schedules.filter((s) => isScheduleActive(s, now())).map((s) => s.name),
          focus: focusView(state),
        };

      case 'getStats':
        if (!state) throw new Error('Saved settings are unavailable');
        await queue; // never read before a pending write lands
        return {
          ...summarize(state.stats, state, now()),
          retentionDays: state.retentionDays,
          dailyFocusGoal: state.dailyFocusGoal,
          weeklyFocusGoal: state.weeklyFocusGoal,
        };

      case 'setStatsSettings':
        return commit((d) => {
          d.retentionDays = msg.retentionDays;
          d.dailyFocusGoal = msg.dailyFocusGoal;
          d.weeklyFocusGoal = msg.weeklyFocusGoal;
          prune(d.stats, d.retentionDays, now());
          return { success: true };
        }, false);

      case 'clearStats':
        return commit((d) => {
          d.stats = {};
          return { success: true };
        }, false);

      case 'getGoal':
        return { goal: state?.goal ?? '', focus: state ? focusView(state) : null };

      case 'addSchedule':
        return commit((d) => {
          if (d.schedules.length >= MAX_SCHEDULES) return { success: false, error: `Up to ${MAX_SCHEDULES} schedules` };
          d.schedules.push({
            id: crypto.randomUUID(), name: msg.name.trim() || 'Schedule', days: [...msg.days].sort(),
            start: msg.start, end: msg.end, categories: [...new Set(msg.categories)],
            createdAt: now(), removalUnlocksAt: null,
          });
          return { success: true };
        }, false);

      case 'requestRemoveSchedule':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          const s = d.schedules.find((x) => x.id === msg.id);
          if (!s) return { success: false, error: 'No such schedule' };
          if (!waitMs(d)) d.schedules = d.schedules.filter((x) => x.id !== msg.id);
          else s.removalUnlocksAt ??= now() + waitMs(d);
          return { success: true };
        }, false);

      case 'cancelRemoveSchedule':
        return commit((d) => {
          const s = d.schedules.find((x) => x.id === msg.id);
          if (s) s.removalUnlocksAt = null;
          return { success: true };
        }, false);

      case 'removeSchedule':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          const s = d.schedules.find((x) => x.id === msg.id);
          if (!s || s.removalUnlocksAt === null || now() < s.removalUnlocksAt) return { success: false, error: 'locked' };
          d.schedules = d.schedules.filter((x) => x.id !== msg.id);
          return { success: true };
        }, false);

      case 'startFocus':
        return commit((d) => {
          if (d.focusSession) return { success: false, error: 'A session is already running' };
          d.focusSession = {
            id: `${now()}`, startedAt: now(), durationMs: msg.minutes * 60_000, elapsedMs: 0,
            runningSince: now(), categories: [...new Set(msg.categories)],
          };
          return { success: true };
        }, false);

      case 'pauseFocus':
        return commit((d) => {
          const s = d.focusSession;
          if (!s || s.runningSince === null) return { success: false, error: 'No running session' };
          if (locked(d)) return LOCKED;
          s.elapsedMs += now() - s.runningSince;
          s.runningSince = null;
          return { success: true };
        }, false);

      case 'resumeFocus':
        return commit((d) => {
          const s = d.focusSession;
          if (!s || s.runningSince !== null) return { success: false, error: 'No paused session' };
          s.runningSince = now();
          return { success: true };
        }, false);

      case 'cancelFocus':
        return commit((d) => {
          if (!d.focusSession) return { success: false, error: 'No session' };
          if (locked(d)) return LOCKED;
          record(d, d.focusSession, 'cancelled', now());
          return { success: true };
        }, false);

      case 'setGoal':
        return commit((d) => {
          d.goal = msg.goal.trim();
          return { success: true };
        }, false);

      case 'setProtection':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          const from = { mode: d.protectionMode, delayMinutes: d.removalDelayMinutes };
          const to = { mode: msg.mode, delayMinutes: msg.delayMinutes };
          if (!weakens(from, to)) applyProtection(d, to);
          else d.pendingProtection = { ...to, unlocksAt: now() + waitMs(d) };
          return { success: true };
        }, false);

      case 'confirmProtection':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          const next = d.pendingProtection;
          if (!next || now() < next.unlocksAt) return { success: false, error: 'locked' };
          applyProtection(d, next);
          return { success: true };
        }, false);

      case 'cancelProtection':
        return commit((d) => {
          d.pendingProtection = null;
          return { success: true };
        }, false);

      // The one time choices apply without waiting, including turning lists off.
      case 'completeOnboarding':
        return commit((d) => {
          if (d.onboardingCompleted) return { success: false, error: 'Setup is already complete' };
          for (const c of blocklistCatalog) d.categories[c.id] = msg.categories.includes(c.id);
          d.pendingCategories = {};
          d.protectionMode = msg.mode;
          d.removalDelayMinutes = msg.delayMinutes;
          d.goal = msg.goal.trim();
          d.onboardingCompleted = true;
          return { success: true };
        }, false);

      case 'searchDomains': {
        const query = msg.query.trim().toLowerCase();
        if (query.length < 2) return { matches: [], total: 0 };
        const matches: { entry: string; list: string; enabled: boolean }[] = [];
        let total = 0;
        const hit = (entry: string, list: string, enabled: boolean) => {
          if (!entry.toLowerCase().includes(query)) return;
          total++;
          if (matches.length < 50) matches.push({ entry, list, enabled });
        };
        for (const s of state?.sites ?? []) hit(prettyPattern(s.pattern), 'Your sites', true);
        for (const c of blocklistCatalog) {
          const enabled = !!state?.categories[c.id];
          for (const d of lists?.[c.id].domains ?? []) hit(d, c.name, enabled);
          for (const p of lists?.[c.id].patterns ?? []) hit(prettyPattern(p), c.name, enabled);
        }
        return { matches, total };
      }

      // Turning protection on is instant and also cancels a pending turn-off.
      case 'enableCategory':
        return commit((d) => {
          d.categories[msg.category] = true;
          delete d.pendingCategories[msg.category];
          return { success: true };
        });

      case 'requestDisableCategory':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          if (!d.categories[msg.category]) return { success: false };
          if (!waitMs(d)) {
            d.categories[msg.category] = false;
            delete d.pendingCategories[msg.category];
          } else d.pendingCategories[msg.category] ??= now() + waitMs(d);
          return { success: true };
        });

      case 'disableCategory':
        return commit((d) => {
          if (locked(d)) return LOCKED;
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
        await commit((d) => add(d, [valid]));
        const exception = state?.allowlist.find((e) => e.active && covers(e, domainOf(valid)));
        return {
          success: true,
          pattern: valid,
          warning: exception
            ? `Saved, but your exception for ${exception.domain} still allows it.`
            : null,
        };
      }

      case 'requestAllow': {
        const domain = toAllowDomain(msg.domain);
        if (!domain) return { success: false, error: 'Enter a domain only, such as example.com' };
        return commit((d) => {
          if (locked(d)) return LOCKED;
          if (d.allowlist.some((e) => e.domain === domain)) {
            return { success: false, error: 'Already listed. Remove it first to change it.' };
          }
          d.allowlist.push({
            id: domain,
            domain,
            scope: msg.scope,
            createdAt: now(),
            unlocksAt: now() + waitMs(d),
            active: !waitMs(d),
          });
          return { success: true };
        });
      }

      case 'confirmAllow':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          const entry = d.allowlist.find((e) => e.domain === msg.domain);
          if (!entry || now() < entry.unlocksAt) return { success: false, error: 'locked' };
          entry.active = true;
          return { success: true };
        });

      // Removing an exception only adds protection, so it is instant.
      case 'removeAllow':
        return commit((d) => {
          d.allowlist = d.allowlist.filter((e) => e.domain !== msg.domain);
          return { success: true };
        });

      case 'requestRemoval':
        return commit((d) => {
          if (!d.sites.some((s) => s.id === msg.pattern)) return { success: false };
          if (locked(d)) return LOCKED;
          if (!waitMs(d)) {
            d.sites = d.sites.filter((s) => s.id !== msg.pattern);
            delete d.pending[msg.pattern];
          } else {
            d.pending[msg.pattern] ??= {
              siteId: msg.pattern,
              requestedAt: now(),
              unlocksAt: now() + waitMs(d),
            };
          }
          return { success: true };
        });

      case 'cancelRemoval':
        return commit((d) => {
          delete d.pending[msg.pattern];
          return { success: true };
        });

      case 'removePattern':
        return commit((d) => {
          if (locked(d)) return LOCKED;
          const entry = d.pending[msg.pattern];
          if (!entry || now() < entry.unlocksAt) return { success: false, error: 'locked' };
          d.sites = d.sites.filter((s) => s.id !== msg.pattern);
          delete d.pending[msg.pattern];
          return { success: true };
        });

      case 'importText': {
        const { entries, duplicates, rejected } = parseList(msg.text);
        if (entries.length > MAX_IMPORT_ENTRIES) {
          return { success: false, error: `Too many entries (limit ${MAX_IMPORT_ENTRIES})` };
        }
        const patterns = [...new Set(entries.map((e) => toPattern(e)!))];
        const added = patterns.length ? await commit((d) => add(d, patterns)) : 0;
        return {
          success: true,
          added,
          duplicates: duplicates + entries.length - added,
          invalid: rejected.length,
          errors: rejected.slice(0, 3),
        };
      }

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
    isBlocked,
    // The first real block also closes first-run setup, so it cannot be
    // reopened later as a way to switch a list off without waiting.
    countBlock: (url = '') =>
      commit((d) => {
        d.blockCount++;
        recordBlock(d.stats, url, blockingIds(url), now());
        d.onboardingCompleted = true;
      }, false),
    /** An update (including from BlockX) is not a first run. */
    async installed(reason: string): Promise<boolean> {
      await ready;
      if (!state || state.onboardingCompleted) return false;
      if (reason === 'install') return true;
      await commit((d) => void (d.onboardingCompleted = true), false);
      return false;
    },
  };
}
