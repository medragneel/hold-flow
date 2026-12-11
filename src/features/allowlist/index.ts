/** Exceptions: sites the user allows even though a list would block them. */
import { normalizeHost, toPattern } from '../../core/patterns';

export type Scope = 'exact' | 'subdomains';

export interface AllowlistedSite {
  id: string;
  domain: string;
  scope: Scope;
  createdAt: number;
  /** An exception only applies once the wait is over and it is confirmed. */
  unlocksAt: number;
  active: boolean;
}

/** Domains only: accepting a URL path would allow more than the user typed. */
export function toAllowDomain(input: string): string | null {
  const pattern = toPattern(input.trim());
  const match = pattern && /^\*:\/\/\*\.([^/*]+)\/\*$/.exec(pattern);
  return match && !input.includes('*') ? match[1]! : null;
}

export const covers = (e: Pick<AllowlistedSite, 'domain' | 'scope'>, host: string): boolean => {
  const h = normalizeHost(host);
  return h === e.domain || (e.scope === 'subdomains' && h.endsWith(`.${e.domain}`));
};

export function isAllowed(list: AllowlistedSite[], url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return list.some((e) => e.active && covers(e, hostname));
  } catch {
    return false;
  }
}
