/**
 * Rent due date, reminder schedule and auto-pay helpers (#575).
 *
 * The backend sends the email and SMS reminders (`POST /rent/reminders`).
 * The tenant's auto-pay choice is kept on this device, keyed by agreement, in
 * the same way saved searches are.
 */

/** Days before the due date on which email/SMS reminders go out. */
export const REMINDER_DAYS_BEFORE = [7, 3, 1] as const;

export type ReminderChannel = 'email' | 'sms';

export interface AutoPaySettings {
  agreementId: string;
  enabled: boolean;
  paymentMethodId: string;
  /** Human-readable label, e.g. `Card •••• 4242`. Never more than four digits. */
  paymentMethodLabel: string;
  reminderChannels: ReminderChannel[];
  /** E.164 phone number, only kept when SMS reminders are on. */
  phone?: string;
  confirmedAt: string;
}

export interface Countdown {
  /** True once the due moment has passed. */
  overdue: boolean;
  days: number;
  hours: number;
  minutes: number;
}

export const AUTOPAY_STORAGE_KEY = 'arbitra_autopay_settings';
const PHONE = /^\+?[1-9]\d{6,14}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Same day of month in another month, clamped to that month's last day. */
function dayInMonth(year: number, month: number, day: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(day, lastDay));
}

/**
 * The next monthly due date on or after `now`. Rent falls due on the same day
 * of the month as the lease start; with no start date it falls due on the 1st.
 * Returns `null` when the lease has already ended.
 */
export function getNextDueDate(
  startDate: string | undefined,
  endDate: string | undefined,
  now: Date = new Date(),
): Date | null {
  const start = startDate ? new Date(startDate) : null;
  const dueDay = start && !Number.isNaN(start.getTime()) ? start.getDate() : 1;
  const today = startOfDay(now);

  let due = dayInMonth(today.getFullYear(), today.getMonth(), dueDay);
  if (due < today) {
    due = dayInMonth(today.getFullYear(), today.getMonth() + 1, dueDay);
  }
  if (start && !Number.isNaN(start.getTime()) && due < startOfDay(start)) {
    due = startOfDay(start);
  }

  const end = endDate ? new Date(endDate) : null;
  if (end && !Number.isNaN(end.getTime()) && due > end) return null;
  return due;
}

/** Time left until the end of the due day (rent is on time until midnight). */
export function getCountdown(dueDate: Date, now: Date = new Date()): Countdown {
  const deadline = startOfDay(dueDate).getTime() + DAY_MS;
  const remaining = deadline - now.getTime();
  if (remaining <= 0) {
    return { overdue: true, days: 0, hours: 0, minutes: 0 };
  }
  return {
    overdue: false,
    days: Math.floor(remaining / DAY_MS),
    hours: Math.floor((remaining % DAY_MS) / (60 * 60 * 1000)),
    minutes: Math.floor((remaining % (60 * 60 * 1000)) / (60 * 1000)),
  };
}

/** Whole calendar days from today to the due date (0 on the due day). */
export function daysUntilDue(dueDate: Date, now: Date = new Date()): number {
  return Math.round(
    (startOfDay(dueDate).getTime() - startOfDay(now).getTime()) / DAY_MS,
  );
}

/** Short badge text such as `Due in 5 days`, `Due today` or `Overdue`. */
export function describeDue(dueDate: Date, now: Date = new Date()): string {
  const days = daysUntilDue(dueDate, now);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

/** The reminder dates for a due date, and whether each has already passed. */
export function getReminderSchedule(
  dueDate: Date,
  now: Date = new Date(),
): Array<{ daysBefore: number; date: Date; sent: boolean }> {
  const today = startOfDay(now);
  return REMINDER_DAYS_BEFORE.map((daysBefore) => {
    const date = startOfDay(dueDate);
    date.setDate(date.getDate() - daysBefore);
    return { daysBefore, date, sent: date <= today };
  });
}

export function isValidPhone(phone: string): boolean {
  return PHONE.test(phone.replace(/[\s()-]/g, ''));
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[\s()-]/g, '');
}

function isAutoPaySettings(value: unknown): value is AutoPaySettings {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.agreementId === 'string' &&
    typeof v.enabled === 'boolean' &&
    typeof v.paymentMethodId === 'string' &&
    typeof v.paymentMethodLabel === 'string' &&
    Array.isArray(v.reminderChannels) &&
    typeof v.confirmedAt === 'string'
  );
}

function readAll(storage: StorageLike | null): AutoPaySettings[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(AUTOPAY_STORAGE_KEY) ?? '[]',
    );
    return Array.isArray(parsed) ? parsed.filter(isAutoPaySettings) : [];
  } catch {
    return [];
  }
}

export function readAutoPaySettings(
  agreementId: string,
  storage: StorageLike | null = defaultStorage(),
): AutoPaySettings | null {
  return (
    readAll(storage).find((entry) => entry.agreementId === agreementId) ?? null
  );
}

/** Saves (or replaces) the settings for one agreement. Returns false when storage is unavailable. */
export function saveAutoPaySettings(
  settings: AutoPaySettings,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  const others = readAll(storage).filter(
    (entry) => entry.agreementId !== settings.agreementId,
  );
  try {
    storage.setItem(AUTOPAY_STORAGE_KEY, JSON.stringify([...others, settings]));
    return true;
  } catch {
    return false;
  }
}
