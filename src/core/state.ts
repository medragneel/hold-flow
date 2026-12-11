import { blocklistCatalog, type CategoryId } from '../features/blocklists/catalog';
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
  version: 3;
  categories: Record<CategoryId, boolean>;
  /** Category -> time at which it may be turned off. */
  pendingCategories: Partial<Record<CategoryId, number>>;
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

/** BlockX only had the adult list, so that is the one that starts enabled. */
const defaultCategories = () =>
  Object.fromEntries(
    blocklistCatalog.map((c) => [c.id, c.enabledByDefault]),
  ) as State['categories'];

const withCategories = (old: object): State => ({
  ...(old as Omit<State, 'version' | 'categories' | 'pendingCategories'>),
  version: 3,
  categories: defaultCategories(),
  pendingCategories: {},
});

/**
 * Builds the current state from whatever is in storage. Throws on data it does
 * not understand, so the caller never overwrites it with an empty list.
 */
export function loadState(stored: Record<string, unknown>, now: number): State {
  const current = stored[STORAGE_KEY] as { version?: number; sites?: unknown } | undefined;
  if (current !== undefined) {
    if (!Array.isArray(current?.sites) || (current.version !== 2 && current.version !== 3)) {
      throw new Error('Unrecognised HOLDFLOW storage; left untouched');
    }
    if (current.version === 2) return withCategories(current);
    const state = current as State;
    // Categories added by an update get their default, existing choices stay.
    return { ...state, categories: { ...defaultCategories(), ...state.categories } };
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

  return withCategories({
    sites: patterns.map((p) => newSite(p, now)),
    pending,
    blockCount: typeof stored.blockCount === 'number' ? stored.blockCount : 0,
    removalDelayMinutes,
  });
}
