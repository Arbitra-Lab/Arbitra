/**
 * Tenant rental application tracker.
 *
 * Applications move through: applied → under review → approved / rejected →
 * agreement signed. This module holds the pure logic: filtering, landlord
 * response time, and detecting status changes since the tenant last looked
 * (so they can be notified).
 */

export const APPLICATION_STATUSES = [
  'applied',
  'under_review',
  'approved',
  'rejected',
  'agreement_signed',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  applied: 'Applied',
  under_review: 'Under review',
  approved: 'Approved',
  rejected: 'Rejected',
  agreement_signed: 'Agreement signed',
};

export interface TenantApplication {
  id: string;
  propertyId?: string;
  propertyTitle: string;
  propertyAddress?: string;
  landlordName?: string;
  status: ApplicationStatus;
  appliedAt: string;
  /** When the landlord first responded (moved it past "applied"). */
  firstResponseAt?: string | null;
  updatedAt?: string;
  agreementId?: string | null;
}

export function isApplicationStatus(
  value: unknown,
): value is ApplicationStatus {
  return APPLICATION_STATUSES.includes(value as ApplicationStatus);
}

/** Normalise a status string from the API (e.g. "UNDER_REVIEW", "signed"). */
export function normalizeApplicationStatus(value: unknown): ApplicationStatus {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (isApplicationStatus(normalized)) return normalized;
  if (['pending', 'submitted', 'new'].includes(normalized)) return 'applied';
  if (['reviewing', 'in_review', 'screening'].includes(normalized)) {
    return 'under_review';
  }
  if (['accepted'].includes(normalized)) return 'approved';
  if (['declined', 'denied'].includes(normalized)) return 'rejected';
  if (['signed', 'leased', 'agreement_created'].includes(normalized)) {
    return 'agreement_signed';
  }
  return 'applied';
}

/** Landlord response time in hours, or null while still waiting. */
export function responseTimeHours(
  application: TenantApplication,
): number | null {
  if (!application.firstResponseAt) return null;
  const applied = new Date(application.appliedAt).getTime();
  const responded = new Date(application.firstResponseAt).getTime();
  if (
    Number.isNaN(applied) ||
    Number.isNaN(responded) ||
    responded < applied
  ) {
    return null;
  }
  return (responded - applied) / 3_600_000;
}

/** Human response time, e.g. "45 min", "6 h", "2 days", or waiting time. */
export function formatResponseTime(
  application: TenantApplication,
  now: Date = new Date(),
): string {
  const hours = responseTimeHours(application);
  const format = (h: number) => {
    if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
    if (h < 48) return `${Math.round(h)} h`;
    return `${Math.round(h / 24)} days`;
  };
  if (hours !== null) return format(hours);
  if (application.status !== 'applied') return '—';
  const waiting =
    (now.getTime() - new Date(application.appliedAt).getTime()) / 3_600_000;
  return Number.isNaN(waiting) || waiting < 0
    ? 'Awaiting response'
    : `Waiting ${format(waiting)}`;
}

export interface ApplicationFilters {
  status: ApplicationStatus | 'all';
  /** Inclusive YYYY-MM-DD bounds on the applied date. */
  appliedFrom: string;
  appliedTo: string;
}

export const DEFAULT_APPLICATION_FILTERS: ApplicationFilters = {
  status: 'all',
  appliedFrom: '',
  appliedTo: '',
};

function localDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

/** Filter by status and applied date, newest first. */
export function filterApplications(
  applications: TenantApplication[],
  filters: ApplicationFilters,
): TenantApplication[] {
  return applications
    .filter((application) => {
      if (filters.status !== 'all' && application.status !== filters.status) {
        return false;
      }
      const day = localDate(application.appliedAt);
      if (filters.appliedFrom && day < filters.appliedFrom) return false;
      if (filters.appliedTo && day > filters.appliedTo) return false;
      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.appliedAt).getTime() - new Date(a.appliedAt).getTime(),
    );
}

export function countByStatus(
  applications: TenantApplication[],
): Record<ApplicationStatus, number> {
  const counts = Object.fromEntries(
    APPLICATION_STATUSES.map((status) => [status, 0]),
  ) as Record<ApplicationStatus, number>;
  applications.forEach((application) => {
    counts[application.status] += 1;
  });
  return counts;
}

export interface ApplicationStatusChange {
  application: TenantApplication;
  from: ApplicationStatus;
  to: ApplicationStatus;
}

/** Applications whose status differs from the last snapshot the tenant saw. */
export function detectStatusChanges(
  applications: TenantApplication[],
  previous: Record<string, ApplicationStatus>,
): ApplicationStatusChange[] {
  return applications.flatMap((application) => {
    const from = previous[application.id];
    return from && from !== application.status
      ? [{ application, from, to: application.status }]
      : [];
  });
}

export function statusChangeMessage(change: ApplicationStatusChange): string {
  const { application, to } = change;
  switch (to) {
    case 'under_review':
      return `Your application for ${application.propertyTitle} is now under review.`;
    case 'approved':
      return `Good news: your application for ${application.propertyTitle} was approved.`;
    case 'rejected':
      return `Your application for ${application.propertyTitle} was not accepted.`;
    case 'agreement_signed':
      return `The agreement for ${application.propertyTitle} has been signed.`;
    default:
      return `Your application for ${application.propertyTitle} is now ${APPLICATION_STATUS_LABELS[to].toLowerCase()}.`;
  }
}

export const APPLICATION_SNAPSHOT_KEY = 'arbitra_application_statuses';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readStatusSnapshot(
  storage: StorageLike | null = defaultStorage(),
): Record<string, ApplicationStatus> {
  if (!storage) return {};
  try {
    const raw: unknown = JSON.parse(
      storage.getItem(APPLICATION_SNAPSHOT_KEY) ?? '{}',
    );
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw as Record<string, unknown>).filter(
        (entry): entry is [string, ApplicationStatus] =>
          isApplicationStatus(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

export function writeStatusSnapshot(
  applications: TenantApplication[],
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      APPLICATION_SNAPSHOT_KEY,
      JSON.stringify(
        Object.fromEntries(applications.map((a) => [a.id, a.status])),
      ),
    );
  } catch {
    // Storage full or unavailable: notifications will simply repeat.
  }
}
