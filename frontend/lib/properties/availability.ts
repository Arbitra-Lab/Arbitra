/**
 * Property availability calendar helpers (#572).
 *
 * Dates are `YYYY-MM-DD` strings in local time, matching the backend's
 * `GET /properties/:id/availability` response and the search filters.
 */

export interface AvailabilityDay {
  date: string;
  available: boolean;
  notes?: string | null;
}

export interface CalendarMonth {
  /** First day of the month, `YYYY-MM-01`. */
  key: string;
  label: string;
  /** Leading `null`s pad the first week so day 1 falls on its weekday (Sunday first). */
  cells: Array<string | null>;
}

export type RecurringPattern = 'weekends' | 'weekdays' | number[];

export const CALENDAR_MONTHS = 12;
export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function toDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function fromDateKey(key: string): Date {
  return new Date(`${key}T00:00:00`);
}

/** The first and last day of the 12-month window starting this month. */
export function getCalendarRange(
  now: Date = new Date(),
  months = CALENDAR_MONTHS,
): { start: string; end: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + months, 0);
  return { start: toDateKey(start), end: toDateKey(end) };
}

/** Month grids for the next `months` months, starting with the current month. */
export function buildCalendarMonths(
  now: Date = new Date(),
  months = CALENDAR_MONTHS,
): CalendarMonth[] {
  const result: CalendarMonth[] = [];
  for (let offset = 0; offset < months; offset += 1) {
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const daysInMonth = new Date(
      first.getFullYear(),
      first.getMonth() + 1,
      0,
    ).getDate();
    const cells: Array<string | null> = Array.from(
      { length: first.getDay() },
      () => null,
    );
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells.push(
        toDateKey(new Date(first.getFullYear(), first.getMonth(), day)),
      );
    }
    result.push({
      key: toDateKey(first),
      label: first.toLocaleDateString(undefined, {
        month: 'long',
        year: 'numeric',
      }),
      cells,
    });
  }
  return result;
}

/** Every date from `start` to `end` inclusive; empty when the range is reversed or invalid. */
export function expandDateRange(start: string, end: string): string[] {
  const cursor = fromDateKey(start);
  const last = fromDateKey(end);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime())) {
    return [];
  }
  const dates: string[] = [];
  while (cursor <= last) {
    dates.push(toDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

function patternDays(pattern: RecurringPattern): number[] {
  if (pattern === 'weekends') return [0, 6];
  if (pattern === 'weekdays') return [1, 2, 3, 4, 5];
  return pattern;
}

/** Dates in `start`..`end` that fall on the pattern's weekdays (0 = Sunday). */
export function expandRecurringBlock(
  start: string,
  end: string,
  pattern: RecurringPattern,
): string[] {
  const days = new Set(patternDays(pattern));
  return expandDateRange(start, end).filter((date) =>
    days.has(fromDateKey(date).getDay()),
  );
}

/** The set of blocked dates from the backend's calendar response. */
export function blockedDatesFrom(days: AvailabilityDay[]): Set<string> {
  return new Set(days.filter((day) => !day.available).map((day) => day.date));
}

/** Read `GET /properties/:id/availability` whether it is an array or `{ data: [...] }`. */
export function normalizeAvailability(raw: unknown): AvailabilityDay[] {
  const list = Array.isArray(raw)
    ? raw
    : raw &&
        typeof raw === 'object' &&
        Array.isArray((raw as { data?: unknown }).data)
      ? (raw as { data: unknown[] }).data
      : [];
  return list.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (typeof row.date !== 'string') return [];
    return [
      {
        date: row.date.slice(0, 10),
        available: row.available !== false,
        notes: typeof row.notes === 'string' ? row.notes : null,
      },
    ];
  });
}

/** The first date on or after `from` that is not blocked, within the window. */
export function firstAvailableDate(
  blocked: Set<string>,
  from: string,
  until: string,
): string | null {
  return (
    expandDateRange(from, until).find((date) => !blocked.has(date)) ?? null
  );
}
