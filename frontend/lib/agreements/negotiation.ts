/**
 * Agreement negotiation: proposals, counter-offers and term diffs (#571).
 *
 * A negotiation is an ordered list of revisions. The first revision is the
 * original proposal; each counter-offer copies the latest terms, changes some
 * of them and becomes the new pending revision for the other party to review.
 * Revisions are kept on this device, keyed by agreement id.
 */

export type Party = 'landlord' | 'tenant';

export type RevisionStatus = 'pending' | 'accepted' | 'rejected' | 'superseded';

export interface AgreementTerms {
  monthlyRent: number;
  securityDeposit: number;
  leaseDurationMonths: number;
  startDate: string;
  paymentDueDay: number;
  petsAllowed: boolean;
  utilitiesIncluded: boolean;
}

export type TermKey = keyof AgreementTerms;

export interface AgreementRevision {
  id: string;
  /** 1 for the original proposal, then 2, 3, … */
  number: number;
  proposedBy: Party;
  terms: AgreementTerms;
  /** Terms that differ from the previous revision. */
  changedKeys: TermKey[];
  note?: string;
  status: RevisionStatus;
  createdAt: string;
  respondedAt?: string;
}

export interface Negotiation {
  agreementId: string;
  revisions: AgreementRevision[];
}

export interface TermChange {
  key: TermKey;
  label: string;
  before: AgreementTerms[TermKey];
  after: AgreementTerms[TermKey];
}

export type NegotiationResult =
  | { ok: true; negotiation: Negotiation }
  | { ok: false; error: string };

type TermKind = 'currency' | 'months' | 'date' | 'day' | 'boolean';

export const TERM_DEFINITIONS: ReadonlyArray<{
  key: TermKey;
  label: string;
  kind: TermKind;
}> = [
  { key: 'monthlyRent', label: 'Monthly rent', kind: 'currency' },
  { key: 'securityDeposit', label: 'Security deposit', kind: 'currency' },
  { key: 'leaseDurationMonths', label: 'Lease duration', kind: 'months' },
  { key: 'startDate', label: 'Start date', kind: 'date' },
  { key: 'paymentDueDay', label: 'Rent due day', kind: 'day' },
  { key: 'petsAllowed', label: 'Pets allowed', kind: 'boolean' },
  { key: 'utilitiesIncluded', label: 'Utilities included', kind: 'boolean' },
];

export const NEGOTIATION_STORAGE_KEY = 'arbitra_agreement_negotiations';

export function otherParty(party: Party): Party {
  return party === 'landlord' ? 'tenant' : 'landlord';
}

export function termDefinition(key: TermKey) {
  return TERM_DEFINITIONS.find((definition) => definition.key === key)!;
}

export function formatTermValue(
  key: TermKey,
  value: AgreementTerms[TermKey],
): string {
  const { kind } = termDefinition(key);
  switch (kind) {
    case 'currency':
      return `$${Number(value).toLocaleString()}`;
    case 'months':
      return `${value} ${Number(value) === 1 ? 'month' : 'months'}`;
    case 'day':
      return `Day ${value} of each month`;
    case 'boolean':
      return value ? 'Yes' : 'No';
    case 'date': {
      const date = new Date(`${String(value)}T00:00:00`);
      return Number.isNaN(date.getTime())
        ? String(value)
        : date.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          });
    }
  }
}

/** Every term whose value differs between two sets of terms, in display order. */
export function diffTerms(
  before: AgreementTerms,
  after: AgreementTerms,
): TermChange[] {
  return TERM_DEFINITIONS.filter(
    ({ key }) => before[key] !== after[key],
  ).map(({ key, label }) => ({
    key,
    label,
    before: before[key],
    after: after[key],
  }));
}

/** A validation message for one term value, or `null` when it is acceptable. */
export function validateTermValue(
  key: TermKey,
  value: AgreementTerms[TermKey],
): string | null {
  const { kind, label } = termDefinition(key);
  switch (kind) {
    case 'currency':
      return Number.isFinite(value) && Number(value) >= 0
        ? null
        : `${label} must be zero or more.`;
    case 'months':
      return Number.isInteger(value) &&
        Number(value) >= 1 &&
        Number(value) <= 120
        ? null
        : `${label} must be between 1 and 120 months.`;
    case 'day':
      return Number.isInteger(value) &&
        Number(value) >= 1 &&
        Number(value) <= 28
        ? null
        : `${label} must be between 1 and 28.`;
    case 'date':
      return typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
        ? null
        : `${label} must be a valid date.`;
    case 'boolean':
      return typeof value === 'boolean' ? null : `${label} must be yes or no.`;
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `rev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createNegotiation(
  agreementId: string,
  terms: AgreementTerms,
  proposedBy: Party,
  now: Date = new Date(),
): Negotiation {
  return {
    agreementId,
    revisions: [
      {
        id: newId(),
        number: 1,
        proposedBy,
        terms,
        changedKeys: [],
        status: 'pending',
        createdAt: now.toISOString(),
      },
    ],
  };
}

export function latestRevision(negotiation: Negotiation): AgreementRevision {
  return negotiation.revisions[negotiation.revisions.length - 1];
}

export function previousRevision(
  negotiation: Negotiation,
  revision: AgreementRevision,
): AgreementRevision | null {
  const index = negotiation.revisions.findIndex(
    (item) => item.id === revision.id,
  );
  return index > 0 ? negotiation.revisions[index - 1] : null;
}

/** The party who must act next, or `null` once the latest revision is settled. */
export function awaitingParty(negotiation: Negotiation): Party | null {
  const latest = latestRevision(negotiation);
  return latest.status === 'pending' ? otherParty(latest.proposedBy) : null;
}

/**
 * The reviewing party proposes different values for some terms. The current
 * revision is superseded and a new pending revision goes back to the party
 * who proposed it.
 */
export function proposeCounterOffer(
  negotiation: Negotiation,
  by: Party,
  changes: Partial<AgreementTerms>,
  note = '',
  now: Date = new Date(),
): NegotiationResult {
  const latest = latestRevision(negotiation);
  if (latest.status !== 'pending') {
    return { ok: false, error: 'This negotiation is already settled.' };
  }
  if (latest.proposedBy === by) {
    return {
      ok: false,
      error: 'Wait for the other party to review your proposal.',
    };
  }

  for (const [key, value] of Object.entries(changes) as Array<
    [TermKey, AgreementTerms[TermKey]]
  >) {
    const error = validateTermValue(key, value);
    if (error) return { ok: false, error };
  }

  const terms: AgreementTerms = { ...latest.terms, ...changes };
  const changedKeys = diffTerms(latest.terms, terms).map(({ key }) => key);
  if (changedKeys.length === 0) {
    return { ok: false, error: 'Change at least one term to counter.' };
  }

  const revisions = negotiation.revisions.map((revision) =>
    revision.id === latest.id
      ? {
          ...revision,
          status: 'superseded' as const,
          respondedAt: now.toISOString(),
        }
      : revision,
  );
  revisions.push({
    id: newId(),
    number: latest.number + 1,
    proposedBy: by,
    terms,
    changedKeys,
    note: note.trim() || undefined,
    status: 'pending',
    createdAt: now.toISOString(),
  });
  return { ok: true, negotiation: { ...negotiation, revisions } };
}

/** The reviewing party accepts or rejects the latest pending revision. */
export function respondToRevision(
  negotiation: Negotiation,
  by: Party,
  response: 'accepted' | 'rejected',
  now: Date = new Date(),
): NegotiationResult {
  const latest = latestRevision(negotiation);
  if (latest.status !== 'pending') {
    return { ok: false, error: 'This negotiation is already settled.' };
  }
  if (latest.proposedBy === by) {
    return { ok: false, error: 'You cannot respond to your own proposal.' };
  }
  const revisions = negotiation.revisions.map((revision) =>
    revision.id === latest.id
      ? { ...revision, status: response, respondedAt: now.toISOString() }
      : revision,
  );
  return { ok: true, negotiation: { ...negotiation, revisions } };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isNegotiation(value: unknown): value is Negotiation {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.agreementId === 'string' &&
    Array.isArray(v.revisions) &&
    v.revisions.length > 0
  );
}

function readAll(storage: StorageLike | null): Negotiation[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(NEGOTIATION_STORAGE_KEY) ?? '[]',
    );
    return Array.isArray(parsed) ? parsed.filter(isNegotiation) : [];
  } catch {
    return [];
  }
}

export function readNegotiation(
  agreementId: string,
  storage: StorageLike | null = defaultStorage(),
): Negotiation | null {
  return (
    readAll(storage).find((item) => item.agreementId === agreementId) ?? null
  );
}

/** Saves (or replaces) one agreement's negotiation. Returns false when storage is unavailable. */
export function saveNegotiation(
  negotiation: Negotiation,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  const others = readAll(storage).filter(
    (item) => item.agreementId !== negotiation.agreementId,
  );
  try {
    storage.setItem(
      NEGOTIATION_STORAGE_KEY,
      JSON.stringify([...others, negotiation]),
    );
    return true;
  } catch {
    return false;
  }
}
