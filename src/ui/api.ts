import { useCallback, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import type { createController } from '../core/controller';
import type { Message } from '../services/messages';

type Reply = Awaited<ReturnType<ReturnType<typeof createController>['handle']>>;
/** Picks the reply that has the given field. */
export type ReplyWith<K extends string> = Extract<Reply, Record<K, unknown>>;

export type DashboardState = ReplyWith<'categoryList'>;
export type Summary = ReplyWith<'siteCount'>;
export type Stats = ReplyWith<'topDomains'>;
export type UrlInfo = ReplyWith<'supported'>;

export async function send<T = { success: boolean; error?: string }>(msg: Message): Promise<T> {
  return (await browser.runtime.sendMessage(msg)) as T;
}

/** Loads data and reloads it whenever stored settings change. */
export function useData<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);

  const reload = useCallback(() => {
    load().then(
      (d) => { setData(d); setError(false); },
      () => setError(true),
    );
  }, [load]);

  useEffect(() => {
    reload();
    browser.storage.onChanged.addListener(reload);
    return () => browser.storage.onChanged.removeListener(reload);
  }, [reload]);

  return { data, error, reload };
}

/** null while unknown. Extensions cannot grant this themselves. */
export function usePrivateAccess(): boolean | null {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => browser.extension.isAllowedIncognitoAccess().then(setAllowed, () => setAllowed(null));
    check();
    addEventListener('focus', check);
    return () => removeEventListener('focus', check);
  }, []);
  return allowed;
}

export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
