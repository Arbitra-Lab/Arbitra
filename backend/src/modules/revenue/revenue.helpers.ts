import { roundMoney } from '../payments/payment.helpers';

export interface RatablePeriod {
  /** First day of the recognized month, formatted YYYY-MM-01. */
  periodMonth: string;
  amount: number;
}

/** Accepts 'YYYY-MM' or 'YYYY-MM-DD' and normalizes to the first-of-month 'YYYY-MM-01'. */
export function normalizeMonthInput(month: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) {
    throw new Error(`Invalid month "${month}", expected YYYY-MM`);
  }
  return `${match[1]}-${match[2]}-01`;
}

export function currentMonthKey(now: Date = new Date()): string {
  return monthKey(now);
}

/** Returns the `count` month keys immediately following `fromMonth` (exclusive). */
export function futureMonthKeys(fromMonth: string, count: number): string[] {
  const normalized = normalizeMonthInput(fromMonth);
  const [year, month] = normalized.split('-').map(Number);
  const keys: string[] = [];
  for (let i = 1; i <= count; i++) {
    keys.push(monthKey(new Date(Date.UTC(year, month - 1 + i, 1))));
  }
  return keys;
}

/**
 * Projects `horizon` future values from a simple ordinary-least-squares linear
 * trend fitted to `actuals` (oldest first). Forecasts are floored at zero —
 * revenue cannot be negative. With fewer than 2 data points the trend is flat,
 * repeating the last (or only) known value.
 */
export function linearTrendForecast(
  actuals: number[],
  horizon: number,
): number[] {
  const n = actuals.length;
  if (n === 0) {
    return new Array(horizon).fill(0);
  }
  if (n === 1) {
    return new Array(horizon).fill(roundMoney(actuals[0]));
  }

  const meanX = (n - 1) / 2;
  const meanY = actuals.reduce((sum, value) => sum + value, 0) / n;

  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i++) {
    numerator += (i - meanX) * (actuals[i] - meanY);
    denominator += (i - meanX) ** 2;
  }
  const slope = denominator === 0 ? 0 : numerator / denominator;
  const intercept = meanY - slope * meanX;

  const forecasts: number[] = [];
  for (let h = 1; h <= horizon; h++) {
    const x = n - 1 + h;
    forecasts.push(roundMoney(Math.max(0, intercept + slope * x)));
  }
  return forecasts;
}

export function monthKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return `${year}-${String(month + 1).padStart(2, '0')}-01`;
}

export function startOfMonthUTC(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

export function addMonthsUTC(date: Date, months: number): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  );
}

/**
 * Splits `totalAmount` across every calendar month overlapping [termStart, termEnd),
 * weighted by the number of days each month contributes to the term. Used to
 * recognize revenue ratably over a subscription/lease term instead of all at once.
 *
 * The last period absorbs any rounding residual so the lines always sum to
 * exactly `totalAmount`.
 */
export function generateRatableSchedule(
  termStart: Date,
  termEnd: Date,
  totalAmount: number,
): RatablePeriod[] {
  if (!(termEnd.getTime() > termStart.getTime())) {
    return [
      { periodMonth: monthKey(termStart), amount: roundMoney(totalAmount) },
    ];
  }

  const totalMs = termEnd.getTime() - termStart.getTime();
  const periods: RatablePeriod[] = [];
  let cursor = startOfMonthUTC(termStart);

  while (cursor.getTime() < termEnd.getTime()) {
    const monthStart = cursor;
    const monthEnd = addMonthsUTC(cursor, 1);
    const overlapStart = Math.max(monthStart.getTime(), termStart.getTime());
    const overlapEnd = Math.min(monthEnd.getTime(), termEnd.getTime());
    const overlapMs = Math.max(0, overlapEnd - overlapStart);

    if (overlapMs > 0) {
      periods.push({
        periodMonth: monthKey(monthStart),
        amount: roundMoney((totalAmount * overlapMs) / totalMs),
      });
    }

    cursor = monthEnd;
  }

  if (periods.length === 0) {
    return [
      { periodMonth: monthKey(termStart), amount: roundMoney(totalAmount) },
    ];
  }

  const roundedSum = roundMoney(
    periods.reduce((sum, period) => sum + period.amount, 0),
  );
  const residual = roundMoney(totalAmount - roundedSum);
  if (residual !== 0) {
    const last = periods[periods.length - 1];
    last.amount = roundMoney(last.amount + residual);
  }

  return periods;
}
