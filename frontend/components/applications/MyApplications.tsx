'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ClipboardList } from 'lucide-react';
import { notify } from '@/components/ui/toast';
import { useNotificationStore } from '@/store/notificationStore';
import { useTenantApplications } from '@/lib/query/hooks/use-tenant-applications';
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_LABELS,
  countByStatus,
  DEFAULT_APPLICATION_FILTERS,
  detectStatusChanges,
  filterApplications,
  formatResponseTime,
  readStatusSnapshot,
  statusChangeMessage,
  writeStatusSnapshot,
  type ApplicationFilters,
  type ApplicationStatus,
} from '@/lib/applications/application-tracker';

const STATUS_BADGE: Record<ApplicationStatus, string> = {
  applied: 'text-sky-300 bg-sky-500/10 border-sky-500/20',
  under_review: 'text-amber-300 bg-amber-500/10 border-amber-500/20',
  approved: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20',
  rejected: 'text-rose-300 bg-rose-500/10 border-rose-500/20',
  agreement_signed: 'text-violet-300 bg-violet-500/10 border-violet-500/20',
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${STATUS_BADGE[status]}`}
    >
      {APPLICATION_STATUS_LABELS[status]}
    </span>
  );
}

/** "My Applications": every rental application and where it stands. */
export function MyApplications() {
  const {
    data: applications = [],
    isLoading,
    error,
  } = useTenantApplications();
  const addNotification = useNotificationStore(
    (state) => state.addNotification,
  );
  const [filters, setFilters] = useState<ApplicationFilters>(
    DEFAULT_APPLICATION_FILTERS,
  );

  // Notify the tenant about status changes since they last looked.
  useEffect(() => {
    if (applications.length === 0) return;
    const changes = detectStatusChanges(applications, readStatusSnapshot());
    changes.forEach((change) => {
      const message = statusChangeMessage(change);
      addNotification({
        id: `application-${change.application.id}-${change.to}`,
        type: 'message',
        title: `Application ${APPLICATION_STATUS_LABELS[change.to].toLowerCase()}`,
        body: message,
        read: false,
        createdAt: new Date().toISOString(),
        link: '/user/applications',
      });
      if (change.to === 'rejected') notify.warning(message);
      else notify.info(message);
    });
    writeStatusSnapshot(applications);
  }, [applications, addNotification]);

  const visible = useMemo(
    () => filterApplications(applications, filters),
    [applications, filters],
  );
  const counts = useMemo(() => countByStatus(applications), [applications]);
  const filtered =
    filters.status !== 'all' ||
    Boolean(filters.appliedFrom) ||
    Boolean(filters.appliedTo);

  const update = (patch: Partial<ApplicationFilters>) =>
    setFilters((current) => ({ ...current, ...patch }));

  return (
    <div className="space-y-6 pb-10">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          My Applications
        </h2>
        <p className="mt-1 text-neutral-200/60">
          Track every property you have applied to. You are notified when a
          landlord updates an application.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {APPLICATION_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={filters.status === status}
            onClick={() =>
              update({ status: filters.status === status ? 'all' : status })
            }
            className={`rounded-2xl border p-4 text-left transition-colors ${
              filters.status === status
                ? 'border-brand-accent/50 bg-brand-accent/10'
                : 'border-white/10 bg-white/5 hover:border-white/20'
            }`}
          >
            <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-200/60">
              {APPLICATION_STATUS_LABELS[status]}
            </p>
            <p className="mt-1 text-2xl font-bold text-white">
              {counts[status]}
            </p>
          </button>
        ))}
      </div>

      <section
        aria-label="Application filters"
        className="flex flex-wrap items-end gap-4 rounded-2xl border border-white/10 bg-white/5 p-4"
      >
        <label className="text-sm text-neutral-200/70">
          Status
          <select
            value={filters.status}
            onChange={(event) =>
              update({
                status: event.target.value as ApplicationFilters['status'],
              })
            }
            className="mt-1 block rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
          >
            <option value="all">All statuses</option>
            {APPLICATION_STATUSES.map((status) => (
              <option key={status} value={status}>
                {APPLICATION_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-neutral-200/70">
          Applied from
          <input
            type="date"
            value={filters.appliedFrom}
            max={filters.appliedTo || undefined}
            onChange={(event) => update({ appliedFrom: event.target.value })}
            className="mt-1 block rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="text-sm text-neutral-200/70">
          Applied to
          <input
            type="date"
            value={filters.appliedTo}
            min={filters.appliedFrom || undefined}
            onChange={(event) => update({ appliedTo: event.target.value })}
            className="mt-1 block rounded-lg border border-white/10 bg-slate-900 px-3 py-2 text-sm text-white"
          />
        </label>
        {filtered && (
          <button
            type="button"
            onClick={() => setFilters(DEFAULT_APPLICATION_FILTERS)}
            className="rounded-lg px-3 py-2 text-sm font-semibold text-brand-accent"
          >
            Clear filters
          </button>
        )}
      </section>

      <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/5 shadow-xl">
        {isLoading ? (
          <p role="status" className="p-8 text-center text-neutral-200/60">
            Loading applications…
          </p>
        ) : error ? (
          <p role="alert" className="p-8 text-center text-rose-300">
            We couldn’t load your applications. Please try again.
          </p>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center p-10 text-center">
            <ClipboardList
              size={40}
              className="text-neutral-200/40"
              aria-hidden="true"
            />
            <p className="mt-3 font-semibold text-white">
              {applications.length
                ? 'No applications match these filters'
                : 'You have not applied to any properties yet'}
            </p>
            {!applications.length && (
              <Link
                href="/properties"
                className="mt-3 text-sm font-semibold text-brand-accent"
              >
                Browse properties
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-white/5 text-neutral-200/40">
                <tr>
                  <th className="px-6 py-4 text-[10px] font-bold uppercase tracking-widest">
                    Property
                  </th>
                  <th className="px-6 py-4 text-[10px] font-bold uppercase tracking-widest">
                    Applied
                  </th>
                  <th className="px-6 py-4 text-[10px] font-bold uppercase tracking-widest">
                    Status
                  </th>
                  <th className="px-6 py-4 text-[10px] font-bold uppercase tracking-widest">
                    Landlord response time
                  </th>
                  <th className="px-6 py-4 text-[10px] font-bold uppercase tracking-widest">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {visible.map((application) => (
                  <tr key={application.id} className="hover:bg-white/5">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-white">
                        {application.propertyTitle}
                      </p>
                      <p className="text-xs text-neutral-200/50">
                        {[application.propertyAddress, application.landlordName]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-neutral-200/80">
                      {new Date(application.appliedAt).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={application.status} />
                    </td>
                    <td className="px-6 py-4 text-neutral-200/80">
                      {formatResponseTime(application)}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {application.agreementId && (
                        <Link
                          href={`/user/agreements/${encodeURIComponent(application.agreementId)}`}
                          className="text-xs font-bold uppercase tracking-widest text-brand-accent"
                        >
                          View agreement
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
