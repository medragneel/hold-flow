import { isCategoryId, type CategoryId } from '../features/blocklists/catalog';

// Hand-written validation: small, and free of the eval-like code that
// schema libraries bundle (Firefox add-on review flags it).
export type Message =
  | { action: 'getState' | 'resetCount' }
  | { action: 'enableCategory' | 'requestDisableCategory' | 'disableCategory'; category: CategoryId }
  | { action: 'analyzeUrl'; url: string }
  | { action: 'addPattern'; pattern: string }
  | { action: 'requestRemoval' | 'cancelRemoval' | 'removePattern'; pattern: string }
  | { action: 'blockUrl'; url: string; scope: 'site' | 'page' }
  | { action: 'importPatterns'; patterns: string[] };

const isString = (v: unknown): v is string => typeof v === 'string';

export function isMessage(raw: unknown): raw is Message {
  if (typeof raw !== 'object' || raw === null) return false;
  const m = raw as Record<string, unknown>;
  switch (m.action) {
    case 'getState':
    case 'resetCount':
      return true;
    case 'enableCategory':
    case 'requestDisableCategory':
    case 'disableCategory':
      return isCategoryId(m.category);
    case 'analyzeUrl':
      return isString(m.url);
    case 'addPattern':
    case 'requestRemoval':
    case 'cancelRemoval':
    case 'removePattern':
      return isString(m.pattern) && m.pattern.length <= 2048;
    case 'blockUrl':
      return isString(m.url) && (m.scope === 'site' || m.scope === 'page');
    case 'importPatterns':
      return Array.isArray(m.patterns) && m.patterns.length <= 20000 && m.patterns.every(isString);
    default:
      return false;
  }
}
