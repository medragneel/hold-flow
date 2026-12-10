import { describe, expect, it } from 'vitest';
import { createController } from '../src/core/controller';
import { createMatcher } from '../src/core/matcher';
import { toDefaultPattern, toPattern } from '../src/core/patterns';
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
    const c = createController(store, async () => 'bad.com');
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
    const start = () => createController(store, async () => '', () => time);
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
    const c = createController(store, async () => '');
    await c.ready;
    store.fail = true;
    await expect(c.handle({ action: 'addPattern', pattern: 'a.com' })).rejects.toThrow();
    expect(c.isBlocked('https://a.com/')).toBe(false);
  });

  it('still blocks saved sites if the first write fails', async () => {
    const store = memory(legacy);
    store.fail = true;
    const c = createController(store, async () => '');
    await c.ready;
    expect(c.isBlocked('https://a.com/')).toBe(true);
  });

  it('never overwrites unknown storage, and still blocks defaults', async () => {
    const store = memory({ holdflow: { version: 99 } });
    const c = createController(store, async () => 'bad.com');
    await c.ready;
    expect(store.data.holdflow).toEqual({ version: 99 });
    expect(c.isBlocked('https://bad.com/')).toBe(true);
  });
});
