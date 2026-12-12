/** Strict = protected, plus locked while a focus session runs. */
export type ProtectionMode = 'normal' | 'protected' | 'strict';

const RANK: Record<ProtectionMode, number> = { normal: 0, protected: 1, strict: 2 };

export interface Protection {
  mode: ProtectionMode;
  delayMinutes: number;
}

export const DELAY_OPTIONS = [15, 30, 60, 180, 1440];
export const MAX_GOAL_LENGTH = 200;

export const isProtection = (mode: unknown, delay: unknown): boolean =>
  (mode === 'normal' || mode === 'protected' || mode === 'strict') && DELAY_OPTIONS.includes(delay as number);

/** True if the change makes blocks easier to lift, so it has to wait. */
export function weakens(from: Protection, to: Protection): boolean {
  if (from.mode === 'normal') return false;
  return RANK[to.mode] < RANK[from.mode] || to.delayMinutes < from.delayMinutes;
}

export const formatDelay = (minutes: number): string => {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = minutes / 60;
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};
