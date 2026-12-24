'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiClient } from '@/lib/api-client';
import { notify } from '@/components/ui/toast';
import {
  blockedDatesFrom,
  buildCalendarMonths,
  expandDateRange,
  expandRecurringBlock,
  firstAvailableDate,
  getCalendarRange,
  normalizeAvailability,
  toDateKey,
  WEEKDAY_LABELS,
  type RecurringPattern,
} from '@/lib/properties/availability';

interface AvailabilityCalendarProps {
  propertyId: string;
  /** Landlord mode: select dates and block or unblock them in bulk. */
  editable?: boolean;
  /** Renter mode: the chosen move-in date. */
  selectedDate?: string | null;
  onSelectDate?: (date: string) => void;
}

type BulkPattern = 'all' | 'weekends' | 'weekdays';

const FIELD_CLASS =
  'mt-1 w-full rounded-lg border border-border-subtle bg-background px-3 py-2 text-foreground';

/**
 * Twelve-month availability calendar (#572). Blocked dates are highlighted and
 * cannot be picked; available dates are clickable. In `editable` mode a
 * landlord can select dates, add a range or a recurring weekly block, and
 * block or unblock them in one request.
 */
export function AvailabilityCalendar({
  propertyId,
  editable = false,
  selectedDate = null,
  onSelectDate,
}: AvailabilityCalendarProps) {
  const today = useMemo(() => toDateKey(new Date()), []);
  const range = useMemo(() => getCalendarRange(), []);
  const months = useMemo(() => buildCalendarMonths(), []);

  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [bulkStart, setBulkStart] = useState('');
  const [bulkEnd, setBulkEnd] = useState('');
  const [bulkPattern, setBulkPattern] = useState<BulkPattern>('all');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        startDate: range.start,
        endDate: range.end,
      });
      const { data } = await apiClient.get<unknown>(
        `/properties/${encodeURIComponent(propertyId)}/availability?${params}`,
      );
      setBlocked(blockedDatesFrom(normalizeAvailability(data)));
    } catch {
      setError('We could not load availability for this property.');
    } finally {
      setLoading(false);
    }
  }, [propertyId, range.start, range.end]);

  useEffect(() => {
    setSelection(new Set());
    void load();
  }, [load]);

  const nextAvailable = useMemo(
    () => firstAvailableDate(blocked, today, range.end),
    [blocked, today, range.end],
  );

  const toggleSelected = (date: string) =>
    setSelection((previous) => {
      const next = new Set(previous);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });

  const handleDayClick = (date: string) => {
    if (editable) {
      toggleSelected(date);
    } else if (!blocked.has(date)) {
      onSelectDate?.(date);
    }
  };

  const addBulkSelection = () => {
    if (!bulkStart || !bulkEnd || bulkEnd < bulkStart) {
      notify.error('Choose a start date and an end date after it.');
      return;
    }
    const start = bulkStart < today ? today : bulkStart;
    const end = bulkEnd > range.end ? range.end : bulkEnd;
    const dates =
      bulkPattern === 'all'
        ? expandDateRange(start, end)
        : expandRecurringBlock(start, end, bulkPattern as RecurringPattern);
    setSelection((previous) => new Set([...previous, ...dates]));
  };

  const applySelection = async (block: boolean) => {
    if (selection.size === 0) return;
    const dates = [...selection].sort();
    setSaving(true);
    try {
      await apiClient.post(
        `/properties/${encodeURIComponent(propertyId)}/availability/${
          block ? 'block' : 'unblock'
        }`,
        { dates },
      );
      setBlocked((previous) => {
        const next = new Set(previous);
        dates.forEach((date) => (block ? next.add(date) : next.delete(date)));
        return next;
      });
      setSelection(new Set());
      notify.success(
        `${dates.length} ${dates.length === 1 ? 'date' : 'dates'} ${
          block ? 'blocked' : 'unblocked'
        }`,
      );
    } catch {
      notify.error('Availability could not be updated. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <p role="status" className="text-sm text-text-muted">
        Loading availability…
      </p>
    );
  }

  if (error) {
    return (
      <div role="alert" className="text-sm text-text-muted">
        {error}{' '}
        <button
          type="button"
          onClick={() => void load()}
          className="font-semibold text-brand-accent"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-xs text-text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-border-subtle" />
          Available
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-red-500/30" />
          Blocked
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-brand-blue" />
          Selected
        </span>
        {!editable && (
          <span className="ml-auto">
            {nextAvailable
              ? `Next available: ${nextAvailable}`
              : 'No availability in the next 12 months'}
          </span>
        )}
      </div>

      {editable && (
        <section
          aria-labelledby="bulk-block-heading"
          className="space-y-3 rounded-xl border border-border-subtle p-4"
        >
          <h3 id="bulk-block-heading" className="font-semibold">
            Bulk select dates
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm text-text-muted">
              From
              <input
                type="date"
                min={today}
                max={range.end}
                value={bulkStart}
                onChange={(event) => setBulkStart(event.target.value)}
                className={FIELD_CLASS}
              />
            </label>
            <label className="text-sm text-text-muted">
              To
              <input
                type="date"
                min={bulkStart || today}
                max={range.end}
                value={bulkEnd}
                onChange={(event) => setBulkEnd(event.target.value)}
                className={FIELD_CLASS}
              />
            </label>
            <label className="text-sm text-text-muted">
              Repeat
              <select
                value={bulkPattern}
                onChange={(event) =>
                  setBulkPattern(event.target.value as BulkPattern)
                }
                className={FIELD_CLASS}
              >
                <option value="all">Every day</option>
                <option value="weekends">Weekends only</option>
                <option value="weekdays">Weekdays only</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={addBulkSelection}
              className="rounded-lg border border-border-subtle px-3 py-2 text-sm font-semibold"
            >
              Add to selection
            </button>
            <span className="text-sm text-text-muted" aria-live="polite">
              {selection.size} selected
            </span>
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                disabled={saving || selection.size === 0}
                onClick={() => setSelection(new Set())}
                className="rounded-lg px-3 py-2 text-sm disabled:opacity-50"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={saving || selection.size === 0}
                onClick={() => void applySelection(false)}
                className="rounded-lg border border-border-subtle px-3 py-2 text-sm font-semibold disabled:opacity-50"
              >
                Unblock
              </button>
              <button
                type="button"
                disabled={saving || selection.size === 0}
                onClick={() => void applySelection(true)}
                className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Block'}
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
        {months.map((month) => (
          <section key={month.key} aria-label={month.label}>
            <h3 className="mb-2 text-sm font-semibold">{month.label}</h3>
            <div
              role="grid"
              className="grid grid-cols-7 gap-1 text-center text-xs"
            >
              {WEEKDAY_LABELS.map((label) => (
                <span
                  key={label}
                  role="columnheader"
                  className="py-1 font-semibold text-text-muted"
                >
                  {label.slice(0, 2)}
                </span>
              ))}
              {month.cells.map((date, index) => {
                if (!date) {
                  return <span key={`pad-${index}`} aria-hidden="true" />;
                }
                const isPast = date < today;
                const isBlocked = blocked.has(date);
                const isSelected = editable
                  ? selection.has(date)
                  : date === selectedDate;
                const disabled = isPast || (!editable && isBlocked);
                return (
                  <button
                    key={date}
                    type="button"
                    role="gridcell"
                    disabled={disabled}
                    aria-pressed={isSelected}
                    aria-label={`${date}${isBlocked ? ', blocked' : ', available'}`}
                    onClick={() => handleDayClick(date)}
                    className={`rounded-md py-1.5 transition-colors ${
                      isSelected
                        ? 'bg-brand-blue text-white'
                        : isBlocked
                          ? 'bg-red-500/30 text-red-200 line-through'
                          : 'border border-border-subtle hover:bg-brand-blue/20'
                    } ${isPast ? 'opacity-30' : ''} disabled:cursor-not-allowed`}
                  >
                    {Number(date.slice(8))}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
