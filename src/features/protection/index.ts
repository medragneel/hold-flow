/** Strict mode arrives with focus sessions, which it depends on. */
export type ProtectionMode = 'normal' | 'protected';

export interface Protection {
  mode: ProtectionMode;
  delayMinutes: number;
}

export const DELAY_OPTIONS = [15, 30, 60, 180, 1440];
export const MAX_GOAL_LENGTH = 200;

export const isProtection = (mode: unknown, delay: unknown): boolean =>
  (mode === 'normal' || mode === 'protected') && DELAY_OPTIONS.includes(delay as number);

/** True if the change makes blocks easier to lift, so it has to wait. */
export function weakens(from: Protection, to: Protection): boolean {
  if (from.mode === 'normal') return false;
  return to.mode === 'normal' || to.delayMinutes < from.delayMinutes;
}

export const formatDelay = (minutes: number): string => {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = minutes / 60;
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};
