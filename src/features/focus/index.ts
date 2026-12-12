import type { CategoryId } from '../blocklists/catalog';

export interface FocusSession {
  id: string;
  startedAt: number;
  durationMs: number;
  /** Time used before the last pause. */
  elapsedMs: number;
  /** null while paused. */
  runningSince: number | null;
  categories: CategoryId[];
}

export interface FocusRecord {
  id: string;
  startedAt: number;
  endedAt: number;
  durationMinutes: number;
  status: 'completed' | 'cancelled';
  categories: CategoryId[];
}

export const PRESETS = [25, 45, 60];
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 480;
export const HISTORY_LIMIT = 100;

export const isMinutes = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= MIN_MINUTES && (v as number) <= MAX_MINUTES;

export const remainingMs = (s: FocusSession, now: number): number =>
  Math.max(0, s.durationMs - s.elapsedMs - (s.runningSince === null ? 0 : now - s.runningSince));

export const isActive = (s: FocusSession | null | undefined, now: number): s is FocusSession =>
  !!s && remainingMs(s, now) > 0;
