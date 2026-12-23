'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileText,
  Gavel,
  TrendingUp,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n';
import {
  EMPTY_TIMELINE_FILTERS,
  filterTimelineEvents,
  getTimelineParticipants,
  sortTimelineEvents,
  TIMELINE_EVENT_TYPES,
  timelineMonthKey,
  type TimelineEvent,
  type TimelineEventType,
  type TimelineFilters,
} from '@/lib/timeline';

const TYPE_STYLES: Record<
  TimelineEventType,
  { icon: LucideIcon; node: string; chip: string }
> = {
  agreement: {
    icon: FileText,
    node: 'bg-brand-accent/15 text-brand-accent border-brand-accent/40',
    chip: 'border-brand-accent/40 bg-brand-accent/15 text-brand-accent',
  },
  payment: {
    icon: Wallet,
    node: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
    chip: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  },
  dispute: {
    icon: AlertTriangle,
    node: 'bg-amber-500/15 text-amber-400 border-amber-500/40',
    chip: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  },
  escalation: {
    icon: TrendingUp,
    node: 'bg-red-500/15 text-red-400 border-red-500/40',
    chip: 'border-red-500/40 bg-red-500/15 text-red-300',
  },
  decision: {
    icon: Gavel,
    node: 'bg-purple-500/15 text-purple-400 border-purple-500/40',
    chip: 'border-purple-500/40 bg-purple-500/15 text-purple-300',
  },
};

const fieldClass =
  'rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-brand-accent focus:ring-1 focus:ring-brand-accent/50';

interface TransactionTimelineProps {
  events: TimelineEvent[];
}

/**
 * Chronological, filterable timeline of agreements, payments, disputes,
 * escalations and decisions (#582). Hovering or focusing an event shows its
 * details.
 */
export function TransactionTimeline({ events }: TransactionTimelineProps) {
  const { t, locale } = useTranslation();
  const [filters, setFilters] = useState<TimelineFilters>(
    EMPTY_TIMELINE_FILTERS,
  );
  const [activeId, setActiveId] = useState<string | null>(null);

  const participants = useMemo(() => getTimelineParticipants(events), [events]);

  const visible = useMemo(
    () => sortTimelineEvents(filterTimelineEvents(events, filters)),
    [events, filters],
  );

  const groups = useMemo(() => {
    const byMonth = new Map<string, TimelineEvent[]>();
    for (const event of visible) {
      const key = timelineMonthKey(event);
      byMonth.set(key, [...(byMonth.get(key) ?? []), event]);
    }
    return Array.from(byMonth.entries());
  }, [visible]);

  const hasFilters =
    filters.types.length > 0 ||
    Boolean(filters.from || filters.to || filters.participant);

  const toggleType = (type: TimelineEventType) =>
    setFilters((current) => ({
      ...current,
      types: current.types.includes(type)
        ? current.types.filter((value) => value !== type)
        : [...current.types, type],
    }));

  const formatDateTime = (timestamp: string) => {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return timestamp;
    const hasTime = timestamp.includes('T');
    return date.toLocaleString(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  };

  const formatMonth = (key: string) => {
    const date = new Date(`${key}-01T00:00:00`);
    return Number.isNaN(date.getTime())
      ? key
      : date.toLocaleDateString(locale, { year: 'numeric', month: 'long' });
  };

  return (
    <section className="space-y-6 rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm">
      <header>
        <h2 className="text-lg font-bold text-white">{t('timeline.title')}</h2>
        <p className="mt-1 text-sm text-neutral-200/60">
          {t('timeline.description')}
        </p>
      </header>

      {/* Filters */}
      <div className="space-y-4">
        <div
          role="group"
          aria-label={t('timeline.allTypes')}
          className="flex flex-wrap gap-2"
        >
          <button
            type="button"
            aria-pressed={filters.types.length === 0}
            onClick={() => setFilters((current) => ({ ...current, types: [] }))}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
              filters.types.length === 0
                ? 'border-white/30 bg-white/15 text-white'
                : 'border-white/10 text-neutral-200/60 hover:bg-white/10'
            }`}
          >
            {t('timeline.allTypes')}
          </button>
          {TIMELINE_EVENT_TYPES.map((type) => {
            const { icon: Icon, chip } = TYPE_STYLES[type];
            const selected = filters.types.includes(type);
            return (
              <button
                key={type}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleType(type)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? chip
                    : 'border-white/10 text-neutral-200/60 hover:bg-white/10'
                }`}
              >
                <Icon size={13} aria-hidden />
                {t(`timeline.types.${type}`)}
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex flex-col gap-1 text-xs font-medium text-neutral-200/60">
            {t('timeline.dateFrom')}
            <input
              type="date"
              value={filters.from ?? ''}
              max={filters.to || undefined}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  from: event.target.value || undefined,
                }))
              }
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-neutral-200/60">
            {t('timeline.dateTo')}
            <input
              type="date"
              value={filters.to ?? ''}
              min={filters.from || undefined}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  to: event.target.value || undefined,
                }))
              }
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-neutral-200/60">
            {t('timeline.participant')}
            <select
              value={filters.participant ?? ''}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  participant: event.target.value || undefined,
                }))
              }
              className={fieldClass}
            >
              <option value="" className="bg-slate-900">
                {t('timeline.allParticipants')}
              </option>
              {participants.map((name) => (
                <option key={name} value={name} className="bg-slate-900">
                  {name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => setFilters(EMPTY_TIMELINE_FILTERS)}
              disabled={!hasFilters}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-40"
            >
              <X size={14} aria-hidden />
              {t('timeline.clearFilters')}
            </button>
          </div>
        </div>
      </div>

      {/* Timeline */}
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-sm text-neutral-200/50">
          {t('timeline.noEvents')}
        </p>
      ) : (
        <div className="space-y-8">
          {groups.map(([month, monthEvents]) => (
            <div key={month}>
              <h3 className="mb-4 text-xs font-bold uppercase tracking-widest text-neutral-200/40">
                {formatMonth(month)}
              </h3>
              <ol className="relative space-y-4 border-s border-white/10 ms-5">
                {monthEvents.map((event) => {
                  const { icon: Icon, node } = TYPE_STYLES[event.type];
                  const isActive = activeId === event.id;
                  const detailsId = `timeline-details-${event.id}`;
                  return (
                    <li key={event.id} className="relative ps-8">
                      <span
                        className={`absolute -start-5 top-0 flex h-10 w-10 items-center justify-center rounded-full border ${node}`}
                        aria-hidden
                      >
                        <Icon size={18} />
                      </span>
                      <button
                        type="button"
                        onMouseEnter={() => setActiveId(event.id)}
                        onMouseLeave={() => setActiveId(null)}
                        onFocus={() => setActiveId(event.id)}
                        onBlur={() => setActiveId(null)}
                        // Touch devices have no hover: a tap opens the details.
                        onClick={() => setActiveId(event.id)}
                        aria-expanded={isActive}
                        aria-describedby={isActive ? detailsId : undefined}
                        className={`w-full rounded-2xl border px-4 py-3 text-start transition-colors ${
                          isActive
                            ? 'border-white/20 bg-white/10'
                            : 'border-white/5 bg-white/[0.03] hover:bg-white/5'
                        }`}
                      >
                        <span className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-white">
                            {event.title}
                          </span>
                          <time
                            dateTime={event.timestamp}
                            className="text-xs text-neutral-200/50"
                          >
                            {formatDateTime(event.timestamp)}
                          </time>
                        </span>
                        <span className="mt-0.5 block text-xs text-neutral-200/50">
                          {t(`timeline.types.${event.type}`)}
                          {event.reference ? ` · ${event.reference}` : ''}
                        </span>
                      </button>

                      {isActive && (
                        <div
                          id={detailsId}
                          role="tooltip"
                          className="mt-2 space-y-2 rounded-2xl border border-white/10 bg-slate-900/95 p-4 text-sm shadow-xl"
                        >
                          {event.description && (
                            <p className="text-neutral-100">
                              {event.description}
                            </p>
                          )}
                          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                            {event.amount && (
                              <>
                                <dt className="text-neutral-200/50">
                                  {t('payments.amount')}
                                </dt>
                                <dd className="font-semibold text-white">
                                  {event.amount}
                                </dd>
                              </>
                            )}
                            {event.status && (
                              <>
                                <dt className="text-neutral-200/50">
                                  {t('payments.status')}
                                </dt>
                                <dd className="capitalize text-white">
                                  {event.status}
                                </dd>
                              </>
                            )}
                            <dt className="text-neutral-200/50">
                              {t('timeline.participants')}
                            </dt>
                            <dd className="text-white">
                              {event.participants.join(', ')}
                            </dd>
                          </dl>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
