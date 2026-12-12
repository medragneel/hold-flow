/**
 * Progress statistics. Only what the screens need is kept: per local day, a
 * count, the blocked host names (never paths or query strings) and focus time.
 * Everything stays in this browser.
 */
export interface DayStats {
  blocked: number;
  /** Host -> count. Capped so one day cannot grow without limit. */
  domains: Record<string, number>;
  /** Category id (or "custom") -> count. */
  categories: Record<string, number>;
  focusMinutes: number;
  /** Completed focus sessions that ended this day. */
  sessions: number;
}
export type StatsByDay = Record<string, DayStats>;

export const RETENTION_OPTIONS = [7, 30, 90, 365];
export const DEFAULT_RETENTION = 90;
export const MAX_DOMAINS_PER_DAY = 100;
export const MAX_DAILY_GOAL = 1440;
export const MAX_WEEKLY_GOAL = 10_080;

const two = (n: number) => String(n).padStart(2, '0');
/** Local calendar day, so "today" matches the user's clock. */
export const dayKey = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const dayBefore = (key: string, n: number): string => {
  const [y = 0, m = 1, d = 1] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - n, 12).getTime()); // noon avoids daylight-saving edges
};

const empty = (): DayStats => ({ blocked: 0, domains: {}, categories: {}, focusMinutes: 0, sessions: 0 });
const day = (stats: StatsByDay, key: string) => (stats[key] ??= empty());

/** Host only, without "www.". Returns null for anything that is not a web address. */
export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase().replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

export function recordBlock(stats: StatsByDay, url: string, categories: string[], at: number) {
  const d = day(stats, dayKey(at));
  d.blocked++;
  const host = hostOf(url);
  if (host && (host in d.domains || Object.keys(d.domains).length < MAX_DOMAINS_PER_DAY)) {
    d.domains[host] = (d.domains[host] ?? 0) + 1;
  }
  for (const c of categories) d.categories[c] = (d.categories[c] ?? 0) + 1;
}

export function recordFocus(stats: StatsByDay, minutes: number, completed: boolean, at: number) {
  if (minutes <= 0 && !completed) return;
  const d = day(stats, dayKey(at));
  d.focusMinutes += Math.max(0, minutes);
  if (completed) d.sessions++;
}

/** Drops days older than the retention period. */
export function prune(stats: StatsByDay, retentionDays: number, at: number) {
  const oldest = dayBefore(dayKey(at), retentionDays - 1);
  for (const key of Object.keys(stats)) if (key < oldest) delete stats[key];
}

export const isRetention = (v: unknown): v is number => RETENTION_OPTIONS.includes(v as number);
export const isStatsGoal = (v: unknown, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;

export interface Goals {
  dailyFocusGoal: number;
  weeklyFocusGoal: number;
}

const sum = (keys: string[], stats: StatsByDay, pick: (d: DayStats) => number) =>
  keys.reduce((n, k) => n + (stats[k] ? pick(stats[k]) : 0), 0);

function top(maps: Record<string, number>[], limit: number): [string, number][] {
  const total: Record<string, number> = {};
  for (const m of maps) for (const [k, v] of Object.entries(m)) total[k] = (total[k] ?? 0) + v;
  return Object.entries(total).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
}

/**
 * A day counts toward the streak when focus time reaches the daily goal (or
 * any focus time at all when no goal is set). A day that is still in progress
 * does not break it.
 */
export function streak(stats: StatsByDay, goals: Goals, at: number): number {
  const target = Math.max(1, goals.dailyFocusGoal);
  const met = (key: string) => (stats[key]?.focusMinutes ?? 0) >= target;
  const today = dayKey(at);
  let count = 0;
  for (let i = met(today) ? 0 : 1; ; i++) {
    const key = dayBefore(today, i);
    if (!met(key)) break;
    count++;
    if (i > 400) break;
  }
  return count;
}

export function summarize(stats: StatsByDay, goals: Goals, at: number) {
  const today = dayKey(at);
  const week = Array.from({ length: 7 }, (_, i) => dayBefore(today, i));
  const days = Array.from({ length: 14 }, (_, i) => dayBefore(today, 13 - i)).map((key) => ({
    day: key,
    blocked: stats[key]?.blocked ?? 0,
    focusMinutes: stats[key]?.focusMinutes ?? 0,
  }));
  const all = Object.values(stats);
  return {
    today: { blocked: stats[today]?.blocked ?? 0, focusMinutes: stats[today]?.focusMinutes ?? 0 },
    week: {
      blocked: sum(week, stats, (d) => d.blocked),
      focusMinutes: sum(week, stats, (d) => d.focusMinutes),
      sessions: sum(week, stats, (d) => d.sessions),
    },
    totals: {
      blocked: all.reduce((n, d) => n + d.blocked, 0),
      focusMinutes: all.reduce((n, d) => n + d.focusMinutes, 0),
      sessions: all.reduce((n, d) => n + d.sessions, 0),
    },
    streak: streak(stats, goals, at),
    days,
    topDomains: top(all.map((d) => d.domains), 5),
    categories: top(all.map((d) => d.categories), 10),
  };
}
