import { MAX_DAILY_GOAL, MAX_WEEKLY_GOAL, isRetention, isStatsGoal } from '../features/stats';
import { isScheduleInput } from '../features/schedule';
import { isMinutes } from '../features/focus';
import { MAX_GOAL_LENGTH, isProtection, type ProtectionMode } from '../features/protection';
import type { Scope } from '../features/allowlist';
import { isCategoryId, type CategoryId } from '../features/blocklists/catalog';

// Hand-written validation: small, and free of the eval-like code that
// schema libraries bundle (Firefox add-on review flags it).
export type Message =
  | { action: 'getState' | 'getSummary' | 'resetCount' | 'getStats' | 'clearStats' }
  | { action: 'setStatsSettings'; retentionDays: number; dailyFocusGoal: number; weeklyFocusGoal: number }
  | { action: 'searchDomains'; query: string }
  | { action: 'getGoal' | 'confirmProtection' | 'cancelProtection' }
  | { action: 'requestRemoveSchedule' | 'cancelRemoveSchedule' | 'removeSchedule'; id: string }
  | { action: 'addSchedule'; name: string; days: number[]; start: number; end: number; categories: CategoryId[] }
  | { action: 'pauseFocus' | 'resumeFocus' | 'cancelFocus' }
  | { action: 'startFocus'; minutes: number; categories: CategoryId[] }
  | { action: 'setProtection'; mode: ProtectionMode; delayMinutes: number }
  | { action: 'setGoal'; goal: string }
  | {
      action: 'completeOnboarding';
      categories: CategoryId[];
      mode: ProtectionMode;
      delayMinutes: number;
      goal: string;
    }
  | { action: 'enableCategory' | 'requestDisableCategory' | 'disableCategory'; category: CategoryId }
  | { action: 'analyzeUrl'; url: string }
  | { action: 'addPattern'; pattern: string }
  | { action: 'requestRemoval' | 'cancelRemoval' | 'removePattern'; pattern: string }
  | { action: 'blockUrl'; url: string; scope: 'site' | 'page' }
  | { action: 'importText'; text: string }
  | { action: 'requestAllow'; domain: string; scope: Scope }
  | { action: 'confirmAllow' | 'removeAllow'; domain: string };

export const MAX_IMPORT_CHARS = 2_000_000;
export const MAX_IMPORT_ENTRIES = 20_000;

const isString = (v: unknown): v is string => typeof v === 'string';

const isGoal = (v: unknown) => isString(v) && v.length <= MAX_GOAL_LENGTH;

export function isMessage(raw: unknown): raw is Message {
  if (typeof raw !== 'object' || raw === null) return false;
  const m = raw as Record<string, unknown>;
  switch (m.action) {
    case 'setStatsSettings':
      return isRetention(m.retentionDays) && isStatsGoal(m.dailyFocusGoal, MAX_DAILY_GOAL) && isStatsGoal(m.weeklyFocusGoal, MAX_WEEKLY_GOAL);
    case 'getState':
    case 'getStats':
    case 'clearStats':
    case 'getSummary':
    case 'getGoal':
    case 'pauseFocus':
    case 'resumeFocus':
    case 'cancelFocus':
    case 'confirmProtection':
    case 'cancelProtection':
    case 'resetCount':
      return true;
    case 'enableCategory':
    case 'requestDisableCategory':
    case 'disableCategory':
      return isCategoryId(m.category);
    case 'analyzeUrl':
      return isString(m.url);
    case 'requestRemoveSchedule':
    case 'cancelRemoveSchedule':
    case 'removeSchedule':
      return isString(m.id) && m.id.length <= 100;
    case 'addSchedule':
      return isScheduleInput(m) && Array.isArray(m.categories) && m.categories.length > 0 &&
        m.categories.every(isCategoryId);
    case 'startFocus':
      return isMinutes(m.minutes) && Array.isArray(m.categories) && m.categories.length > 0 &&
        m.categories.every(isCategoryId);
    case 'setProtection':
      return isProtection(m.mode, m.delayMinutes);
    case 'setGoal':
      return isGoal(m.goal);
    case 'completeOnboarding':
      return isProtection(m.mode, m.delayMinutes) && isGoal(m.goal) &&
        Array.isArray(m.categories) && m.categories.every(isCategoryId);
    case 'searchDomains':
      return isString(m.query) && m.query.length <= 253;
    case 'addPattern':
    case 'requestRemoval':
    case 'cancelRemoval':
    case 'removePattern':
      return isString(m.pattern) && m.pattern.length <= 2048;
    case 'blockUrl':
      return isString(m.url) && (m.scope === 'site' || m.scope === 'page');
    case 'importText':
      return isString(m.text) && m.text.length <= MAX_IMPORT_CHARS;
    case 'requestAllow':
      return isString(m.domain) && (m.scope === 'exact' || m.scope === 'subdomains');
    case 'confirmAllow':
    case 'removeAllow':
      return isString(m.domain);
    default:
      return false;
  }
}
