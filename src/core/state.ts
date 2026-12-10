import { domainOf, isValidPattern } from './patterns';

export const STORAGE_KEY = 'holdflow';
export const LEGACY_KEYS = ['customPatterns', 'blockCount', 'pendingRemovals'];

export interface BlockedSite {
  id: string;
  pattern: string;
  domain: string;
  categoryId: string;
  enabled: boolean;
  createdAt: number;
}

export interface PendingRemoval {
  siteId: string;
  requestedAt: number;
  unlocksAt: number;
}

export interface State {
  version: 2;
  sites: BlockedSite[];
  pending: Record<string, PendingRemoval>;
  blockCount: number;
  removalDelayMinutes: number;
}

export const newSite = (pattern: string, now: number): BlockedSite => ({
  id: pattern,
  pattern,
  domain: domainOf(pattern),
  categoryId: 'custom',
  enabled: true,
  createdAt: now,
});

/**
 * Builds the current state from whatever is in storage. Throws on data it does
 * not understand, so the caller never overwrites it with an empty list.
 */
export function loadState(stored: Record<string, unknown>, now: number): State {
  const current = stored[STORAGE_KEY] as State | undefined;
  if (current !== undefined) {
    if (current?.version !== 2 || !Array.isArray(current.sites)) {
      throw new Error('Unrecognised HOLDFLOW storage; left untouched');
    }
    return current;
  }

  // BlockX 1.x. The old keys are read but never deleted, as a fallback.
  const patterns = Array.isArray(stored.customPatterns)
    ? [...new Set(stored.customPatterns.filter(isValidPattern))]
    : [];
  const oldPending = (stored.pendingRemovals ?? {}) as Record<string, unknown>;
  const removalDelayMinutes = 30;
  const pending: State['pending'] = {};

  for (const pattern of patterns) {
    const unlocksAt = oldPending[pattern];
    if (typeof unlocksAt === 'number') {
      pending[pattern] = {
        siteId: pattern,
        requestedAt: unlocksAt - removalDelayMinutes * 60_000,
        unlocksAt,
      };
    }
  }

  return {
    version: 2,
    sites: patterns.map((p) => newSite(p, now)),
    pending,
    blockCount: typeof stored.blockCount === 'number' ? stored.blockCount : 0,
    removalDelayMinutes,
  };
}
