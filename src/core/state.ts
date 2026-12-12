import type { AllowlistedSite } from '../features/allowlist';
import { DEFAULT_RETENTION, recordFocus, type StatsByDay } from '../features/stats';
import type { Schedule } from '../features/schedule';
import type { FocusRecord, FocusSession } from '../features/focus';
import type { Protection, ProtectionMode } from '../features/protection';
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
  version: 8;
  stats: StatsByDay;
  /** Days of statistics kept. */
  retentionDays: number;
  /** Focus minutes per day / per week to aim for; 0 = no goal. */
  dailyFocusGoal: number;
  weeklyFocusGoal: number;
  schedules: Schedule[];
  focusSession: FocusSession | null;
  focusHistory: FocusRecord[];
  protectionMode: ProtectionMode;
  /** A change that weakens protection, waiting to be confirmed. */
  pendingProtection: (Protection & { unlocksAt: number }) | null;
  onboardingCompleted: boolean;
  goal: string;
  allowlist: AllowlistedSite[];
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

/** What v5 adds. Existing users are not sent through first-run setup. */
const settings = (onboardingCompleted: boolean) => ({
  version: 8 as const,
  stats: {} as StatsByDay,
  retentionDays: DEFAULT_RETENTION,
  dailyFocusGoal: 0,
  weeklyFocusGoal: 0,
  schedules: [] as Schedule[],
  focusSession: null as FocusSession | null,
  focusHistory: [] as FocusRecord[],
  protectionMode: 'protected' as ProtectionMode,
  pendingProtection: null,
  onboardingCompleted,
  goal: '',
});

/** v2 (or BlockX data) -> current. */
const withCategories = (old: object, onboarded: boolean): State => ({
  ...(old as Pick<State, 'sites' | 'pending' | 'blockCount' | 'removalDelayMinutes'>),
  ...settings(onboarded),
  allowlist: [],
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
    if (!Array.isArray(current?.sites) || ![2, 3, 4, 5, 6, 7, 8].includes(current.version as number)) {
      throw new Error('Unrecognised HOLDFLOW storage; left untouched');
    }
    if (current.version === 2) return withCategories(current, true);
    const state = current as State;
    const stats: StatsByDay = state.stats ?? {};
    if (!state.stats) {
      // v7 and older kept no daily figures; rebuild focus time from the session history.
      for (const r of state.focusHistory ?? []) recordFocus(stats, r.durationMinutes, r.status === 'completed', r.endedAt);
    }
    return {
      ...((current.version ?? 0) >= 5 ? {} : settings(true)),
      ...state,
      version: 8,
      stats,
      retentionDays: state.retentionDays ?? DEFAULT_RETENTION,
      dailyFocusGoal: state.dailyFocusGoal ?? 0,
      weeklyFocusGoal: state.weeklyFocusGoal ?? 0,
      schedules: state.schedules ?? [],
      focusSession: state.focusSession ?? null,
      focusHistory: state.focusHistory ?? [],
      allowlist: state.allowlist ?? [],
      // Categories added by an update get their default, existing choices stay.
      categories: { ...defaultCategories(), ...state.categories },
    };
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

  const fromBlockX = LEGACY_KEYS.some((key) => stored[key] !== undefined);
  return withCategories({
    sites: patterns.map((p) => newSite(p, now)),
    pending,
    blockCount: typeof stored.blockCount === 'number' ? stored.blockCount : 0,
    removalDelayMinutes,
  }, fromBlockX);
}
