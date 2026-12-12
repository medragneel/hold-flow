import type { CategoryId } from '../blocklists/catalog';

/** Times follow the computer's own clock and time zone, daylight saving included. */
export interface Schedule {
  id: string;
  name: string;
  /** 0 = Sunday ... 6 = Saturday, as in Date.getDay(). */
  days: number[];
  /** Minutes after midnight. */
  start: number;
  end: number;
  categories: CategoryId[];
  createdAt: number;
  /** Set once removal has been requested and is waiting. */
  removalUnlocksAt: number | null;
}

export const MAX_SCHEDULES = 20;
export const MAX_NAME_LENGTH = 40;
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const isMinute = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1440;

export function isScheduleInput(m: { days?: unknown; start?: unknown; end?: unknown; name?: unknown }): boolean {
  return (
    typeof m.name === 'string' && m.name.length <= MAX_NAME_LENGTH &&
    Array.isArray(m.days) && m.days.length > 0 && new Set(m.days).size === m.days.length &&
    m.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) &&
    isMinute(m.start) && isMinute(m.end) && m.start !== m.end
  );
}

/** A window with end before start runs past midnight into the next day. */
export function isScheduleActive(s: Pick<Schedule, 'days' | 'start' | 'end'>, at: number): boolean {
  const d = new Date(at);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const today = d.getDay();
  if (s.start < s.end) return s.days.includes(today) && minutes >= s.start && minutes < s.end;
  return (s.days.includes(today) && minutes >= s.start) || (s.days.includes((today + 6) % 7) && minutes < s.end);
}

export const formatTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

export const parseTime = (value: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
