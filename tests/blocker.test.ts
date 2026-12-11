import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createController } from '../src/core/controller';
import { createMatcher } from '../src/core/matcher';
import { parseListLines, toDefaultPattern, toPattern } from '../src/core/patterns';
import { blocklistCatalog } from '../src/features/blocklists/catalog';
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
    expect(store.data.holdflow).toMatchObject({ version: 3, blockCount: 4, categories: { adult: true } });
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
      const lines = parseListLines(readFileSync(`public/${file}`, 'utf8'));
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(toPattern(line)).not.toBeNull();
    }
  });
});
