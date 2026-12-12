import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createController } from '../src/core/controller';
import { createMatcher } from '../src/core/matcher';
import { toDefaultPattern, toPattern } from '../src/core/patterns';
import { blocklistCatalog } from '../src/features/blocklists/catalog';
import { parseList } from '../src/features/blocklists/parser';
import { isMessage } from '../src/services/messages';
import { loadState } from '../src/core/state';

const blocks = (input: string, url: string) => createMatcher([toPattern(input)!]).call(null, url);

describe('patterns and matching', () => {
  it('blocks a domain with its subdomains, not lookalikes', () => {
    expect(blocks('https://www.Example.com/', 'https://m.example.com/a')).toBe(true);
    expect(blocks('example.com', 'https://example.com./a')).toBe(true);
    expect(blocks('example.com', 'https://notexample.com/')).toBe(false);
    expect(blocks('example.com', 'https://safe.org/?u=example.com')).toBe(false);
  });
  it('page rules stop at a path boundary', () => {
    expect(blocks('site.com/user', 'https://site.com/user/photos')).toBe(true);
    expect(blocks('site.com/user', 'https://site.com/username')).toBe(false);
  });
  it('page rules keep the query, so one video is not every video', () => {
    const rule = 'https://youtube.com/watch?v=abc&t=5s';
    expect(blocks(rule, 'https://www.youtube.com/watch?t=90&v=abc')).toBe(true);
    expect(blocks(rule, 'https://www.youtube.com/watch?v=xyz')).toBe(false);
  });
  it('cannot be dodged with case or percent-encoding', () => {
    expect(blocks('reddit.com/r/abc', 'https://reddit.com/R/%41BC')).toBe(true);
  });
  it('keeps prefix behaviour for old entries and the default list', () => {
    const m = createMatcher([toDefaultPattern('reddit.com/r/abc')!]);
    expect(m('https://reddit.com/r/abc_more')).toBe(true);
  });
  it('ignores non-web schemes and rejects junk', () => {
    expect(blocks('example.com', 'ftp://example.com/')).toBe(false);
    expect(blocks('example.com', 'about:blank')).toBe(false);
    for (const bad of ['', 'localhost', 'two words.com', '*://']) expect(toPattern(bad)).toBeNull();
  });
});

/** Reads the real starter lists; only the adult file is faked. */
const read = (adult: string) => async (file: string) =>
  file === 'blocklists/adult.txt' ? adult : readFileSync(`public/${file}`, 'utf8');

function memory(initial: Record<string, unknown> = {}) {
  const data = { ...initial };
  return {
    data,
    fail: false,
    async get() { return structuredClone(data); },
    async set(items: Record<string, unknown>) {
      if (this.fail) throw new Error('disk');
      Object.assign(data, structuredClone(items));
    },
  };
}
const legacy = {
  customPatterns: ['*://*.a.com/*', '*://*.b.com/x*'],
  pendingRemovals: { '*://*.a.com/*': 5_000_000 },
  blockCount: 7,
};

describe('storage and removal', () => {
  it('migrates BlockX data without losing or deleting it', async () => {
    const store = memory(legacy);
    const c = createController(store, read('bad.com'));
    await c.ready;
    const state = store.data.holdflow as ReturnType<typeof loadState>;
    expect(state.sites.map((s) => s.pattern)).toEqual(legacy.customPatterns);
    expect(state.blockCount).toBe(7);
    expect(state.pending['*://*.a.com/*']?.unlocksAt).toBe(5_000_000);
    expect(store.data.customPatterns).toEqual(legacy.customPatterns);
    expect(c.isBlocked('https://b.com/xyz')).toBe(true);
  });

  it('enforces the waiting period, including after a restart', async () => {
    const store = memory();
    let time = 0;
    const start = () => createController(store, read(''), () => time);
    let c = start();
    const pattern = '*://*.a.com/*';
    await c.handle({ action: 'addPattern', pattern: 'a.com' });
    await c.handle({ action: 'requestRemoval', pattern });
    c = start();
    expect(await c.handle({ action: 'removePattern', pattern })).toMatchObject({ success: false });
    time = 30 * 60_000;
    expect(await c.handle({ action: 'removePattern', pattern })).toMatchObject({ success: true });
    expect(c.isBlocked('https://a.com/')).toBe(false);
  });

  it('does not change anything when a write fails', async () => {
    const store = memory();
    const c = createController(store, read(''));
    await c.ready;
    store.fail = true;
    await expect(c.handle({ action: 'addPattern', pattern: 'a.com' })).rejects.toThrow();
    expect(c.isBlocked('https://a.com/')).toBe(false);
  });

  it('still blocks saved sites if the first write fails', async () => {
    const store = memory(legacy);
    store.fail = true;
    const c = createController(store, read(''));
    await c.ready;
    expect(c.isBlocked('https://a.com/')).toBe(true);
  });

  it('never overwrites unknown storage, and still blocks defaults', async () => {
    const store = memory({ holdflow: { version: 99 } });
    const c = createController(store, read('bad.com'));
    await c.ready;
    expect(store.data.holdflow).toEqual({ version: 99 });
    expect(c.isBlocked('https://bad.com/')).toBe(true);
  });
});

describe('categories', () => {
  const start = (store = memory(), time = () => 0, text = 'bad.com') =>
    createController(store, read(text), time);

  it('starts with only adult content on', async () => {
    const c = start();
    await c.ready;
    expect(c.isBlocked('https://bad.com/')).toBe(true);
    expect(c.isBlocked('https://facebook.com/')).toBe(false);
  });

  it('turns on instantly but off only after the wait', async () => {
    let time = 0;
    const c = start(memory(), () => time);
    const category = 'social' as const;
    await c.handle({ action: 'enableCategory', category });
    expect(c.isBlocked('https://m.facebook.com/')).toBe(true);
    expect(await c.handle({ action: 'disableCategory', category })).toMatchObject({ success: false });
    await c.handle({ action: 'requestDisableCategory', category });
    expect(await c.handle({ action: 'disableCategory', category })).toMatchObject({ success: false });
    time = 30 * 60_000;
    await c.handle({ action: 'disableCategory', category });
    expect(c.isBlocked('https://facebook.com/')).toBe(false);
  });

  it('upgrades v0.1 storage and keeps its data', async () => {
    const old = { version: 2, sites: [], pending: {}, blockCount: 4, removalDelayMinutes: 30 };
    const store = memory({ holdflow: old });
    await start(store).ready;
    expect(store.data.holdflow).toMatchObject({ version: 8, onboardingCompleted: true, blockCount: 4, categories: { adult: true } });
  });

  it('falls back to a minimal adult list if the file is unreadable', async () => {
    const c = createController(memory(), async () => { throw new Error('missing'); });
    await c.ready;
    expect(c.isBlocked('https://pornhub.com/')).toBe(true);
  });

  it('gives categories added later their default without losing choices', async () => {
    const old = { version: 3, sites: [], pending: {}, pendingCategories: {}, blockCount: 0,
      removalDelayMinutes: 30, categories: { adult: true, social: true } };
    const store = memory({ holdflow: old });
    await start(store).ready;
    expect(store.data.holdflow).toMatchObject({ categories: { social: true, gambling: false } });
  });

  it('keeps other categories working when one file is unreadable', async () => {
    const c = createController(memory(), async (file) => {
      if (file.includes('gaming')) throw new Error('missing');
      return 'bad.com';
    });
    await c.handle({ action: 'enableCategory', category: 'shopping' });
    expect(c.isBlocked('https://bad.com/')).toBe(true);
  });

  it('ships a non-empty, valid file for every built-in category', () => {
    for (const { id, file } of blocklistCatalog) {
      if (id === 'adult') continue; // copied from BlockX by the developer
      const { entries, rejected } = parseList(readFileSync(`public/${file}`, 'utf8'));
      expect(entries.length).toBeGreaterThan(0);
      expect(rejected).toEqual([]);
    }
  });
});

describe('list parser', () => {
  it('reads plain, hosts and AdGuard lines and removes duplicates', () => {
    const result = parseList([
      '\uFEFF# comment', '########', '## Title', '! comment', '[Adblock Plus 2.0]', '',
      'A.com  # inline', '127.0.0.1 localhost', '::1 ip6-localhost',
      '0.0.0.0 b.com www.a.com', '||c.com^', '||*.d.com^', '*.e.com',
      'f.com/page', '*://*.g.com/x*',
    ].join('\r\n'));
    expect(result.entries).toEqual(
      ['A.com', 'b.com', 'c.com', 'd.com', 'e.com', 'f.com/page', '*://*.g.com/x*']);
    expect(result.duplicates).toBe(1);
    expect(result.rejected).toEqual([]);
  });

  it('rejects what it does not understand instead of guessing', () => {
    const bad = ['@@||a.com^', 'a.com##.ad', '||a.com^$third-party', '||a.com/path^',
      '/regex/', 'a*.com', '192.168.1.1 router.lan', 'user@a.com', '1.2.3.4', 'not a domain'];
    const result = parseList(bad.join('\n'));
    expect(result.entries).toEqual([]);
    expect(result.rejected.map((r) => r.line)).toEqual(bad.map((_, i) => i + 1));
  });

  it('keeps @ in a URL path', () => {
    expect(parseList('tiktok.com/@someone').entries).toEqual(['tiktok.com/@someone']);
  });
});

describe('allowlist', () => {
  async function setup() {
    const store = memory();
    let time = 0;
    const make = () => createController(store, read('bad.com'), () => time);
    const c = make();
    await c.ready;
    const allow = async (domain: string, scope: 'exact' | 'subdomains') => {
      await c.handle({ action: 'requestAllow', domain, scope });
      time += 30 * 60_000;
      await c.handle({ action: 'confirmAllow', domain });
    };
    return { c, make, allow };
  }

  it('does nothing until the wait is over and confirmed', async () => {
    const { c } = await setup();
    await c.handle({ action: 'requestAllow', domain: 'bad.com', scope: 'exact' });
    expect(await c.handle({ action: 'confirmAllow', domain: 'bad.com' })).toMatchObject({ success: false });
    expect(c.isBlocked('https://bad.com/')).toBe(true);
  });

  it('exact scope allows one host, not its subdomains or parent', async () => {
    const { c, allow } = await setup();
    await allow('ok.bad.com', 'exact');
    expect(c.isBlocked('https://ok.bad.com/')).toBe(false);
    expect(c.isBlocked('https://x.ok.bad.com/')).toBe(true);
    expect(c.isBlocked('https://bad.com/')).toBe(true);
  });

  it('wins over categories and custom rules, and survives a restart', async () => {
    const { c, make, allow } = await setup();
    await allow('bad.com', 'subdomains');
    const added = await c.handle({ action: 'addPattern', pattern: 'bad.com' });
    expect(added).toMatchObject({ warning: expect.stringContaining('bad.com') });
    const restarted = make();
    await restarted.ready;
    expect(restarted.isBlocked('https://m.bad.com/')).toBe(false);
    await restarted.handle({ action: 'removeAllow', domain: 'bad.com' });
    expect(restarted.isBlocked('https://m.bad.com/')).toBe(true);
  });

  it('refuses paths and cancels a pending exception when the site is blocked', async () => {
    const { c } = await setup();
    const res = await c.handle({ action: 'requestAllow', domain: 'bad.com/page', scope: 'exact' });
    expect(res).toMatchObject({ success: false });
    await c.handle({ action: 'requestAllow', domain: 'bad.com', scope: 'exact' });
    await c.handle({ action: 'addPattern', pattern: 'bad.com' });
    expect(await c.handle({ action: 'getState' })).toMatchObject({ allowlist: [] });
  });

  it('imports a hosts file and reports skipped lines', async () => {
    const { c } = await setup();
    const res = await c.handle({ action: 'importText', text: '0.0.0.0 h.com\n||i.com^\n@@||j.com^' });
    expect(res).toMatchObject({ added: 2, invalid: 1 });
    expect(c.isBlocked('https://i.com/')).toBe(true);
  });
});

describe('dashboard data', () => {
  it('summarises without sending the whole list', async () => {
    const c = createController(memory(), read('bad.com'));
    await c.handle({ action: 'addPattern', pattern: 'mine.com' });
    expect(await c.handle({ action: 'getSummary' })).toEqual({
      blockCount: 0, siteCount: 1, activeCategories: ['Adult content'], removalDelayMinutes: 30,
      protectionMode: 'protected', onboardingCompleted: false, blockedToday: 0, activeSchedules: [], focus: null,
    });
  });

  it('searches which list holds a domain, and says why a page is blocked', async () => {
    const c = createController(memory(), read('bad.com'));
    expect(await c.handle({ action: 'searchDomains', query: 'faceb' })).toEqual({
      total: 1, matches: [{ entry: 'facebook.com', list: 'Social media', enabled: false }],
    });
    expect(await c.handle({ action: 'analyzeUrl', url: 'https://bad.com/' }))
      .toMatchObject({ blockedBy: ['Adult content'] });
  });
});

describe('protection modes and setup', () => {
  async function setup(store = memory()) {
    const clock = { time: 0 };
    const c = createController(store, read('bad.com'), () => clock.time);
    await c.ready;
    const get = async () => (await c.handle({ action: 'getState' })) as any;
    return { c, clock, get, store };
  }
  const normal = { action: 'setProtection', mode: 'normal', delayMinutes: 30 } as const;

  it('makes weaker settings wait, applies stronger ones at once', async () => {
    const { c, clock, get } = await setup();
    await c.handle({ action: 'setProtection', mode: 'protected', delayMinutes: 60 });
    expect(await get()).toMatchObject({ removalDelayMinutes: 60, pendingProtection: null });
    await c.handle({ action: 'setProtection', mode: 'protected', delayMinutes: 15 });
    expect(await c.handle({ action: 'confirmProtection' })).toMatchObject({ success: false });
    expect((await get()).removalDelayMinutes).toBe(60);
    clock.time = 60 * 60_000;
    await c.handle({ action: 'confirmProtection' });
    expect((await get()).removalDelayMinutes).toBe(15);
  });

  it('removes immediately in normal mode, which itself needs the wait', async () => {
    const { c, clock, get } = await setup();
    await c.handle({ action: 'addPattern', pattern: 'a.com' });
    await c.handle({ action: 'requestRemoval', pattern: '*://*.a.com/*' });
    await c.handle(normal);
    expect((await get()).protectionMode).toBe('protected');
    clock.time = 30 * 60_000;
    await c.handle({ action: 'confirmProtection' });
    await c.handle({ action: 'requestDisableCategory', category: 'adult' });
    expect(c.isBlocked('https://bad.com/')).toBe(false);
    await c.handle({ action: 'requestRemoval', pattern: '*://*.a.com/*' });
    expect((await get()).sites).toEqual([]);
    await c.handle({ action: 'setProtection', mode: 'protected', delayMinutes: 30 });
    expect((await get()).protectionMode).toBe('protected');
  });

  const choose = { action: 'completeOnboarding', categories: ['social'], mode: 'protected',
    delayMinutes: 60, goal: ' Study ' } as const;

  it('applies first-run choices exactly once', async () => {
    const { c, get } = await setup();
    await c.handle({ ...choose, categories: ['social'] });
    expect(await get()).toMatchObject({ goal: 'Study', categories: { adult: false, social: true } });
    expect(await c.handle({ ...choose, categories: [] })).toMatchObject({ success: false });
  });

  it('closes setup after the first block', async () => {
    const { c } = await setup();
    await c.countBlock();
    expect(await c.handle({ ...choose, categories: [] })).toMatchObject({ success: false });
    expect(c.isBlocked('https://bad.com/')).toBe(true);
  });

  it('only shows setup on a real first install', async () => {
    expect(await (await setup()).c.installed('install')).toBe(true);
    expect(await (await setup(memory(legacy))).c.installed('install')).toBe(false);
    const updated = await setup();
    expect(await updated.c.installed('update')).toBe(false);
    expect((await updated.get()).onboardingCompleted).toBe(true);
  });
});

it('a change notice never leads to a read of the old state', async () => {
  const store = memory();
  const c = createController(store, read('bad.com'));
  await c.ready;
  let seen: any;
  const set = store.set.bind(store);
  store.set = async (items) => {
    await set(items);
    // like storage.onChanged: fires before the write call has returned
    seen = c.handle({ action: 'getState' });
  };
  await c.handle({ action: 'addPattern', pattern: 'a.com' });
  expect((await seen).sites).toHaveLength(1);
});

describe('focus sessions and strict mode', () => {
  const MIN = 60_000;
  async function setup() {
    const clock = { time: 1_000_000 };
    const c = createController(memory(), read('bad.com'), () => clock.time);
    await c.ready;
    const get = async () => (await c.handle({ action: 'getState' })) as any;
    return { c, clock, get };
  }
  const start = { action: 'startFocus' as const, minutes: 25, categories: ['social' as const] };

  it('blocks its categories only while it runs, then records it', async () => {
    const { c, clock, get } = await setup();
    expect(c.isBlocked('https://facebook.com/')).toBe(false);
    await c.handle(start);
    expect(c.isBlocked('https://facebook.com/')).toBe(true);
    expect((await get()).focus).toMatchObject({ durationMinutes: 25, paused: false });
    clock.time += 25 * MIN;
    expect(c.isBlocked('https://facebook.com/')).toBe(false);
    const state = await get();
    expect(state.focus).toBeNull();
    expect(state.focusHistory).toMatchObject([{ status: 'completed', durationMinutes: 25 }]);
    expect(state.categories.social).toBe(false);
  });

  it('pauses and resumes without losing time, and allows one session at a time', async () => {
    const { c, clock, get } = await setup();
    await c.handle(start);
    clock.time += 10 * MIN;
    await c.handle({ action: 'pauseFocus' });
    clock.time += 60 * MIN;
    expect((await get()).focus).toMatchObject({ paused: true, remainingMs: 15 * MIN });
    expect(await c.handle(start)).toMatchObject({ success: false });
    await c.handle({ action: 'resumeFocus' });
    clock.time += 14 * MIN;
    expect((await get()).focus).not.toBeNull();
    clock.time += 1 * MIN;
    expect((await get()).focus).toBeNull();
  });

  it('cancelling records a shorter, cancelled session', async () => {
    const { c, clock, get } = await setup();
    await c.handle(start);
    clock.time += 5 * MIN;
    await c.handle({ action: 'cancelFocus' });
    expect((await get()).focusHistory).toMatchObject([{ status: 'cancelled', durationMinutes: 5 }]);
  });

  it('strict mode locks every way of unblocking during a session', async () => {
    const { c, clock, get } = await setup();
    await c.handle({ action: 'addPattern', pattern: 'mine.com' });
    await c.handle({ action: 'requestRemoval', pattern: '*://*.mine.com/*' });
    await c.handle({ action: 'requestDisableCategory', category: 'adult' });
    await c.handle({ action: 'requestAllow', domain: 'bad.com', scope: 'exact' });
    await c.handle({ action: 'setProtection', mode: 'strict', delayMinutes: 30 });
    expect((await get()).protectionMode).toBe('strict');
    await c.handle(start);
    clock.time += 30 * MIN;
    await c.handle({ action: 'startFocus', minutes: 60, categories: ['social'] }); // already ended: starts a new one
    const locked = { success: false, error: expect.stringContaining('Locked') };
    for (const msg of [
      { action: 'removePattern', pattern: '*://*.mine.com/*' },
      { action: 'disableCategory', category: 'adult' },
      { action: 'confirmAllow', domain: 'bad.com' },
      { action: 'requestAllow', domain: 'other.com', scope: 'exact' },
      { action: 'requestRemoval', pattern: '*://*.mine.com/*' },
      { action: 'requestDisableCategory', category: 'social' },
      { action: 'setProtection', mode: 'normal', delayMinutes: 30 },
      { action: 'pauseFocus' },
      { action: 'cancelFocus' },
    ] as const) expect(await c.handle(msg)).toMatchObject(locked);
    expect((await get()).locked).toBe(true);
    // adding protection still works
    expect(await c.handle({ action: 'addPattern', pattern: 'new.com' })).toMatchObject({ success: true });
    clock.time += 60 * MIN;
    expect((await get()).locked).toBe(false);
    expect(await c.handle({ action: 'removePattern', pattern: '*://*.mine.com/*' })).toMatchObject({ success: true });
  });

  it('protected mode does not lock, strict outside a session still waits', async () => {
    const { c, get } = await setup();
    await c.handle(start);
    expect(await c.handle({ action: 'cancelFocus' })).toMatchObject({ success: true });
    await c.handle({ action: 'setProtection', mode: 'strict', delayMinutes: 30 });
    await c.handle({ action: 'setProtection', mode: 'protected', delayMinutes: 30 });
    expect((await get()).protectionMode).toBe('strict');
    expect((await get()).pendingProtection).not.toBeNull();
  });

  it('upgrades v5 storage and validates session requests', async () => {
    const old = { version: 5, sites: [], pending: {}, pendingCategories: {}, allowlist: [], blockCount: 2,
      removalDelayMinutes: 30, protectionMode: 'protected', pendingProtection: null,
      onboardingCompleted: true, goal: 'x', categories: { adult: true } };
    const store = memory({ holdflow: old });
    await createController(store, read('bad.com')).ready;
    expect(store.data.holdflow).toMatchObject({ version: 8, focusSession: null, focusHistory: [], goal: 'x' });
    expect(isMessage({ action: 'startFocus', minutes: 25, categories: ['social'] })).toBe(true);
    for (const bad of [{ minutes: 0 }, { minutes: 25.5 }, { minutes: 9999 }, { categories: [] }, { categories: ['nope'] }]) {
      expect(isMessage({ action: 'startFocus', minutes: 25, categories: ['social'], ...bad })).toBe(false);
    }
  });
});

describe('schedules', () => {
  const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime(); // Dec 14 2026 is a Monday
  async function setup(store = memory()) {
    const clock = { time: at(14, 10) };
    const make = () => createController(store, read('bad.com'), () => clock.time);
    const c = make();
    await c.ready;
    return { c, clock, make, store, get: async () => (await c.handle({ action: 'getState' })) as any };
  }
  const weekdays = { action: 'addSchedule' as const, name: 'Work', days: [1, 2, 3, 4, 5], start: 540, end: 1020, categories: ['social' as const] };
  const night = { action: 'addSchedule' as const, name: 'Night', days: [5], start: 1320, end: 360, categories: ['gaming' as const] };

  it('blocks only inside its days and hours', async () => {
    const { c, clock } = await setup();
    await c.handle(weekdays);
    expect(c.isBlocked('https://facebook.com/')).toBe(true);
    clock.time = at(14, 8, 59); expect(c.isBlocked('https://facebook.com/')).toBe(false);
    clock.time = at(14, 17); expect(c.isBlocked('https://facebook.com/')).toBe(false);
    clock.time = at(19, 10); expect(c.isBlocked('https://facebook.com/')).toBe(false); // Saturday
    clock.time = at(18, 16, 59); expect(c.isBlocked('https://facebook.com/')).toBe(true); // Friday
    expect(c.isBlocked('https://steampowered.com/')).toBe(false);
  });

  it('a window past midnight belongs to the day it started on', async () => {
    const { c, clock } = await setup();
    await c.handle(night);
    const game = 'https://steampowered.com/';
    clock.time = at(18, 23); expect(c.isBlocked(game)).toBe(true);
    clock.time = at(19, 2); expect(c.isBlocked(game)).toBe(true);
    clock.time = at(19, 6); expect(c.isBlocked(game)).toBe(false);
    clock.time = at(19, 23); expect(c.isBlocked(game)).toBe(false);
    clock.time = at(18, 5); expect(c.isBlocked(game)).toBe(false); // Friday morning: Thursday night had no rule
  });

  it('survives a restart and reports which schedule is active', async () => {
    const { c, clock, make, get } = await setup();
    await c.handle(weekdays);
    expect((await c.handle({ action: 'getSummary' }) as any).activeSchedules).toEqual(['Work']);
    const again = make(); await again.ready;
    expect(again.isBlocked('https://facebook.com/')).toBe(true);
    clock.time = at(19, 10);
    expect((await get()).schedules[0].active).toBe(false);
  });

  it('removal waits in protected mode, is instant in normal, locked in strict sessions', async () => {
    const { c, clock, get } = await setup();
    await c.handle(weekdays);
    const id = (await get()).schedules[0].id;
    expect(await c.handle({ action: 'removeSchedule', id })).toMatchObject({ success: false });
    await c.handle({ action: 'requestRemoveSchedule', id });
    expect(await c.handle({ action: 'removeSchedule', id })).toMatchObject({ success: false });
    expect(c.isBlocked('https://facebook.com/')).toBe(true);
    await c.handle({ action: 'cancelRemoveSchedule', id });
    await c.handle({ action: 'requestRemoveSchedule', id });
    clock.time += 30 * 60_000;
    expect(await c.handle({ action: 'removeSchedule', id })).toMatchObject({ success: true });
    expect(c.isBlocked('https://facebook.com/')).toBe(false);

    await c.handle(weekdays);
    await c.handle({ action: 'setProtection', mode: 'strict', delayMinutes: 30 });
    await c.handle({ action: 'startFocus', minutes: 25, categories: ['news'] });
    const id2 = (await get()).schedules[0].id;
    expect(await c.handle({ action: 'requestRemoveSchedule', id: id2 })).toMatchObject({ success: false, error: expect.stringContaining('Locked') });
  });

  it('removes at once in normal mode', async () => {
    const { c, get } = await setup();
    await c.handle(weekdays);
    await c.handle({ action: 'setProtection', mode: 'normal', delayMinutes: 30 });
    await c.handle({ action: 'requestRemoveSchedule', id: (await get()).schedules[0].id });
    expect((await get()).schedules).toHaveLength(1); // still protected: the change itself is waiting
  });

  it('validates schedules and upgrades v6 storage', async () => {
    for (const bad of [{ days: [] }, { days: [7] }, { days: [1, 1] }, { start: 600, end: 600 }, { start: 1440 }, { categories: [] }, { categories: ['x'] }, { name: 'x'.repeat(41) }]) {
      expect(isMessage({ ...weekdays, ...bad })).toBe(false);
    }
    expect(isMessage(weekdays)).toBe(true);
    const old = { version: 6, sites: [], pending: {}, pendingCategories: {}, allowlist: [], blockCount: 1,
      removalDelayMinutes: 30, protectionMode: 'protected', pendingProtection: null, onboardingCompleted: true,
      goal: '', categories: { adult: true }, focusSession: null, focusHistory: [] };
    const store = memory({ holdflow: old });
    await createController(store, read('bad.com')).ready;
    expect(store.data.holdflow).toMatchObject({ version: 8, schedules: [], blockCount: 1 });
  });
});

describe('statistics', () => {
  const at = (day: number, h = 10) => new Date(2026, 11, day, h).getTime();
  async function setup() {
    const clock = { time: at(14) };
    const c = createController(memory(), read('bad.com'), () => clock.time);
    await c.ready;
    return { c, clock, stats: async () => (await c.handle({ action: 'getStats' })) as any };
  }

  it('counts per day by host and list, never keeping the path or query', async () => {
    const { c, clock, stats } = await setup();
    await c.countBlock('https://www.bad.com/secret/path?q=private');
    await c.countBlock('https://bad.com/other');
    clock.time = at(15);
    await c.countBlock('https://bad.com/');
    const s = await stats();
    expect(s.today.blocked).toBe(1);
    expect(s.week.blocked).toBe(3);
    expect(s.totals.blocked).toBe(3);
    expect(s.topDomains).toEqual([['bad.com', 3]]);
    expect(s.categories).toEqual([['adult', 3]]);
    expect(JSON.stringify(s)).not.toMatch(/secret|private/);
    expect(s.days).toHaveLength(14);
    expect(s.days.at(-1)).toMatchObject({ day: '2026-12-15', blocked: 1 });
    expect(((await c.handle({ action: 'getSummary' })) as any).blockedToday).toBe(1);
  });

  it('tolerates a block with no usable address', async () => {
    const { c, stats } = await setup();
    await c.countBlock();
    await c.countBlock('about:blank');
    expect((await stats()).totals.blocked).toBe(2);
    expect((await stats()).topDomains).toEqual([]);
  });

  it('records focus time for completed and cancelled sessions', async () => {
    const { c, clock, stats } = await setup();
    await c.handle({ action: 'startFocus', minutes: 25, categories: ['news'] });
    clock.time += 25 * 60_000;
    await c.handle({ action: 'getSummary' }); // a read finishes the session
    await c.handle({ action: 'startFocus', minutes: 45, categories: ['news'] });
    clock.time += 10 * 60_000;
    await c.handle({ action: 'cancelFocus' });
    const s = await stats();
    expect(s.totals).toMatchObject({ focusMinutes: 35, sessions: 1 });
    expect(s.today.focusMinutes).toBe(35);
  });

  it('streak needs the daily goal, and today in progress does not break it', async () => {
    const { c, clock, stats } = await setup();
    const focus = async (minutes: number) => {
      await c.handle({ action: 'startFocus', minutes, categories: ['news'] });
      clock.time += minutes * 60_000;
      await c.handle({ action: 'getSummary' });
    };
    await c.handle({ action: 'setStatsSettings', retentionDays: 90, dailyFocusGoal: 25, weeklyFocusGoal: 0 });
    await focus(25); clock.time = at(15); await focus(25);
    clock.time = at(16, 9);
    expect((await stats()).streak).toBe(2); // 14th and 15th, 16th not done yet
    clock.time = at(17, 9);
    expect((await stats()).streak).toBe(0); // the 16th passed with no session
    clock.time = at(15, 20);
    await focus(5); // 5 min: still counts for today (already met)
    expect((await stats()).streak).toBe(2);
  });

  it('forgets days older than the retention period', async () => {
    const { c, clock, stats } = await setup();
    await c.countBlock('https://bad.com/');
    clock.time = at(14) + 8 * 86_400_000;
    await c.handle({ action: 'setStatsSettings', retentionDays: 7, dailyFocusGoal: 0, weeklyFocusGoal: 0 });
    expect((await stats()).totals.blocked).toBe(0);
    expect(((await c.handle({ action: 'getState' })) as any).blockCount).toBe(1); // the lifetime counter stays
  });

  it('clears statistics on request and validates settings', async () => {
    const { c, stats } = await setup();
    await c.countBlock('https://bad.com/');
    await c.handle({ action: 'clearStats' });
    expect((await stats()).totals.blocked).toBe(0);
    const ok = { action: 'setStatsSettings', retentionDays: 30, dailyFocusGoal: 60, weeklyFocusGoal: 300 };
    expect(isMessage(ok)).toBe(true);
    for (const bad of [{ retentionDays: 10 }, { dailyFocusGoal: -1 }, { dailyFocusGoal: 1441 }, { weeklyFocusGoal: 1.5 }, { weeklyFocusGoal: 10_081 }]) {
      expect(isMessage({ ...ok, ...bad })).toBe(false);
    }
  });

  it('caps hosts per day but still counts the attempt', async () => {
    const { c, stats } = await setup();
    for (let i = 0; i < 105; i++) await c.countBlock(`https://site${i}.com/`);
    const s = await stats();
    expect(s.totals.blocked).toBe(105);
    expect(s.topDomains).toHaveLength(5);
  });

  it('upgrades v7 storage and rebuilds focus time from its history', async () => {
    const t = at(10);
    const old = { version: 7, sites: [], pending: {}, pendingCategories: {}, allowlist: [], blockCount: 4,
      removalDelayMinutes: 30, protectionMode: 'protected', pendingProtection: null, onboardingCompleted: true,
      goal: '', categories: { adult: true }, focusSession: null, schedules: [],
      focusHistory: [{ id: 'a', startedAt: t - 1500_000, endedAt: t, durationMinutes: 25, status: 'completed', categories: ['news'] }] };
    const store = memory({ holdflow: old });
    const c = createController(store, read('bad.com'), () => at(10));
    await c.ready;
    expect(store.data.holdflow).toMatchObject({ version: 8, blockCount: 4, retentionDays: 90, dailyFocusGoal: 0 });
    expect(((await c.handle({ action: 'getStats' })) as any).totals).toMatchObject({ focusMinutes: 25, sessions: 1, blocked: 0 });
  });
});
