'use client';

import { useEffect, useMemo, useState } from 'react';
import { Check, GitCompare, History, Pencil, Undo2, X } from 'lucide-react';
import { notify } from '@/components/ui/toast';
import { useAgreement } from '@/lib/query/hooks/use-agreements';
import { useAuth } from '@/store/authStore';
import {
  awaitingParty,
  createNegotiation,
  diffTerms,
  formatTermValue,
  latestRevision,
  previousRevision,
  proposeCounterOffer,
  readNegotiation,
  respondToRevision,
  saveNegotiation,
  termDefinition,
  TERM_DEFINITIONS,
  validateTermValue,
  type AgreementRevision,
  type AgreementTerms,
  type Negotiation,
  type NegotiationResult,
  type Party,
  type TermKey,
} from '@/lib/agreements/negotiation';

interface AgreementNegotiationProps {
  agreementId: string;
  /** Terms used when the agreement API has none (e.g. demo agreements). */
  fallbackTerms: AgreementTerms;
}

const INPUT_CLASS =
  'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-white outline-none focus:border-brand-accent focus:ring-1 focus:ring-brand-accent/50';

const PARTY_LABEL: Record<Party, string> = {
  landlord: 'Landlord',
  tenant: 'Tenant',
};

function monthsBetween(start?: string, end?: string): number | null {
  if (!start || !end) return null;
  const from = new Date(start);
  const to = new Date(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return null;
  const months =
    (to.getFullYear() - from.getFullYear()) * 12 +
    (to.getMonth() - from.getMonth());
  return months > 0 ? months : null;
}

function statusLabel(revision: AgreementRevision): string {
  switch (revision.status) {
    case 'pending':
      return `Awaiting ${PARTY_LABEL[revision.proposedBy === 'landlord' ? 'tenant' : 'landlord']}`;
    case 'accepted':
      return 'Accepted';
    case 'rejected':
      return 'Rejected';
    case 'superseded':
      return 'Countered';
  }
}

const STATUS_CLASS: Record<AgreementRevision['status'], string> = {
  pending: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  accepted: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  rejected: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
  superseded: 'bg-white/5 text-neutral-200/50 border-white/10',
};

/** An input for one term's counter value. */
function TermInput({
  termKey,
  value,
  onChange,
}: {
  termKey: TermKey;
  value: AgreementTerms[TermKey];
  onChange: (value: AgreementTerms[TermKey]) => void;
}) {
  const { kind, label } = termDefinition(termKey);
  if (kind === 'boolean') {
    return (
      <select
        aria-label={`Counter ${label}`}
        value={value ? 'yes' : 'no'}
        onChange={(event) => onChange(event.target.value === 'yes')}
        className={INPUT_CLASS}
      >
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    );
  }
  if (kind === 'date') {
    return (
      <input
        type="date"
        aria-label={`Counter ${label}`}
        value={String(value)}
        onChange={(event) => onChange(event.target.value)}
        className={INPUT_CLASS}
      />
    );
  }
  return (
    <input
      type="number"
      aria-label={`Counter ${label}`}
      min={kind === 'currency' ? 0 : 1}
      max={kind === 'day' ? 28 : kind === 'months' ? 120 : undefined}
      step={kind === 'currency' ? 'any' : 1}
      value={Number.isFinite(value) ? String(value) : ''}
      onChange={(event) =>
        onChange(
          event.target.value === '' ? Number.NaN : Number(event.target.value),
        )
      }
      className={INPUT_CLASS}
    />
  );
}

/**
 * Side-by-side comparison of an agreement proposal with the terms it replaces,
 * plus inline counter-offers on individual terms (#571). Each counter-offer is
 * a new revision that goes back to the other party to accept, reject or
 * counter again.
 */
export function AgreementNegotiation({
  agreementId,
  fallbackTerms,
}: AgreementNegotiationProps) {
  const { user } = useAuth();
  const { data: agreement } = useAgreement(agreementId);
  const [negotiation, setNegotiation] = useState<Negotiation | null>(null);
  const [viewer, setViewer] = useState<Party>('tenant');
  const [drafts, setDrafts] = useState<Partial<AgreementTerms>>({});
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [comparedId, setComparedId] = useState<string | null>(null);

  const initialTerms = useMemo<AgreementTerms>(() => {
    if (!agreement) return fallbackTerms;
    const start = agreement.startDate?.slice(0, 10);
    return {
      ...fallbackTerms,
      monthlyRent: agreement.monthlyRent ?? fallbackTerms.monthlyRent,
      startDate: start || fallbackTerms.startDate,
      leaseDurationMonths:
        monthsBetween(agreement.startDate, agreement.endDate) ??
        fallbackTerms.leaseDurationMonths,
    };
  }, [agreement, fallbackTerms]);

  // The signed-in user's side of the agreement, when the API tells us.
  useEffect(() => {
    if (!user || !agreement) return;
    if (agreement.landlord?.id === user.id) setViewer('landlord');
    else if (agreement.tenant?.id === user.id) setViewer('tenant');
  }, [user, agreement]);

  useEffect(() => {
    setNegotiation(
      readNegotiation(agreementId) ??
        createNegotiation(agreementId, initialTerms, 'landlord'),
    );
  }, [agreementId, initialTerms]);

  if (!negotiation) return null;

  const latest = latestRevision(negotiation);
  const compared =
    negotiation.revisions.find((revision) => revision.id === comparedId) ??
    latest;
  const baseline = previousRevision(negotiation, compared);
  const changes = baseline ? diffTerms(baseline.terms, compared.terms) : [];
  const changedKeys = new Set(changes.map(({ key }) => key));
  const reviewer = awaitingParty(negotiation);
  const canRespond = reviewer === viewer && compared.id === latest.id;
  const draftKeys = Object.keys(drafts) as TermKey[];

  const persist = (result: NegotiationResult, message: string) => {
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    if (!saveNegotiation(result.negotiation)) {
      setError('The negotiation could not be saved on this device.');
      return false;
    }
    setNegotiation(result.negotiation);
    setComparedId(null);
    setError(null);
    notify.success(message);
    return true;
  };

  const startCounter = (key: TermKey) =>
    setDrafts((previous) => ({ ...previous, [key]: latest.terms[key] }));

  const cancelCounter = (key: TermKey) =>
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });

  const sendCounter = () => {
    for (const key of draftKeys) {
      const message = validateTermValue(key, drafts[key]!);
      if (message) {
        setError(message);
        return;
      }
    }
    const sent = persist(
      proposeCounterOffer(negotiation, viewer, drafts, note),
      `Counter-offer sent to the ${PARTY_LABEL[
        viewer === 'landlord' ? 'tenant' : 'landlord'
      ].toLowerCase()}`,
    );
    if (sent) {
      setDrafts({});
      setNote('');
    }
  };

  const respond = (response: 'accepted' | 'rejected') =>
    persist(
      respondToRevision(negotiation, viewer, response),
      response === 'accepted' ? 'Terms accepted' : 'Proposal rejected',
    );

  return (
    <section
      aria-labelledby="negotiation-heading"
      className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl sm:p-8 space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id="negotiation-heading"
            className="flex items-center gap-2 text-xl font-bold text-white"
          >
            <GitCompare size={20} className="text-brand-accent" />
            Terms &amp; negotiation
          </h2>
          <p className="mt-1 text-sm text-neutral-200/60">
            Revision {compared.number} proposed by{' '}
            {PARTY_LABEL[compared.proposedBy]}
            {baseline
              ? ` · ${changes.length} ${changes.length === 1 ? 'term' : 'terms'} changed from revision ${baseline.number}`
              : ' · original proposal'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${STATUS_CLASS[compared.status]}`}
          >
            {statusLabel(compared)}
          </span>
          <label className="text-xs text-neutral-200/60">
            Reviewing as{' '}
            <select
              value={viewer}
              onChange={(event) => {
                setViewer(event.target.value as Party);
                setDrafts({});
                setError(null);
              }}
              className="ml-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-xs text-white"
            >
              <option value="tenant">Tenant</option>
              <option value="landlord">Landlord</option>
            </select>
          </label>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-neutral-200/40">
            <tr>
              <th className="py-2 pr-4 text-[10px] font-bold uppercase tracking-widest">
                Term
              </th>
              {baseline && (
                <th className="py-2 pr-4 text-[10px] font-bold uppercase tracking-widest">
                  Before (rev. {baseline.number})
                </th>
              )}
              <th className="py-2 pr-4 text-[10px] font-bold uppercase tracking-widest">
                {baseline ? `Proposed (rev. ${compared.number})` : 'Proposed'}
              </th>
              {canRespond && (
                <th className="py-2 text-[10px] font-bold uppercase tracking-widest text-right">
                  Counter
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {TERM_DEFINITIONS.map(({ key, label }) => {
              const changed = changedKeys.has(key);
              const drafting = key in drafts;
              return (
                <tr
                  key={key}
                  className={changed ? 'bg-amber-500/5' : undefined}
                >
                  <td className="py-3 pr-4 font-medium text-neutral-200/80">
                    {label}
                    {changed && (
                      <span className="ml-2 rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-400">
                        Changed
                      </span>
                    )}
                  </td>
                  {baseline && (
                    <td
                      className={`py-3 pr-4 ${
                        changed
                          ? 'text-rose-300/80 line-through'
                          : 'text-neutral-200/60'
                      }`}
                    >
                      {formatTermValue(key, baseline.terms[key])}
                    </td>
                  )}
                  <td
                    className={`py-3 pr-4 ${
                      changed ? 'font-bold text-emerald-400' : 'text-white'
                    }`}
                  >
                    {drafting ? (
                      <TermInput
                        termKey={key}
                        value={drafts[key]!}
                        onChange={(value) =>
                          setDrafts((previous) => ({
                            ...previous,
                            [key]: value,
                          }))
                        }
                      />
                    ) : (
                      formatTermValue(key, compared.terms[key])
                    )}
                  </td>
                  {canRespond && (
                    <td className="py-3 text-right">
                      {drafting ? (
                        <button
                          type="button"
                          onClick={() => cancelCounter(key)}
                          aria-label={`Cancel counter for ${label}`}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-neutral-200/60 hover:text-white"
                        >
                          <Undo2 size={12} /> Undo
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startCounter(key)}
                          aria-label={`Propose a different ${label.toLowerCase()}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-brand-accent/30 bg-brand-accent/10 px-2 py-1 text-xs font-bold text-brand-accent hover:bg-brand-accent/20"
                        >
                          <Pencil size={12} /> Counter
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {compared.note && (
        <p className="rounded-2xl border border-white/10 bg-slate-950/40 p-4 text-sm text-neutral-200/80">
          <span className="font-semibold text-white">
            Note from {PARTY_LABEL[compared.proposedBy].toLowerCase()}:
          </span>{' '}
          {compared.note}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-rose-400">
          {error}
        </p>
      )}

      {canRespond ? (
        <div className="space-y-3">
          {draftKeys.length > 0 && (
            <label className="block text-sm text-neutral-200/60">
              Message (optional)
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Explain your counter-offer"
                className={`${INPUT_CLASS} mt-1`}
              />
            </label>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {draftKeys.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => setDrafts({})}
                  className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-neutral-200/80"
                >
                  Discard changes
                </button>
                <button
                  type="button"
                  onClick={sendCounter}
                  className="rounded-xl bg-brand-accent px-4 py-2 text-sm font-bold text-slate-900"
                >
                  Send counter-offer ({draftKeys.length})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => respond('rejected')}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 px-4 py-2 text-sm font-semibold text-rose-400 hover:bg-rose-500/10"
                >
                  <X size={14} /> Reject
                </button>
                <button
                  type="button"
                  onClick={() => respond('accepted')}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-900 hover:bg-emerald-400"
                >
                  <Check size={14} /> Accept terms
                </button>
              </>
            )}
          </div>
        </div>
      ) : (
        reviewer &&
        compared.id === latest.id && (
          <p className="text-sm text-neutral-200/60">
            Waiting for the {PARTY_LABEL[reviewer].toLowerCase()} to review
            this proposal.
          </p>
        )
      )}

      {negotiation.revisions.length > 1 && (
        <div>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-neutral-200/60">
            <History size={14} /> Revision history
          </h3>
          <ol className="space-y-2">
            {[...negotiation.revisions].reverse().map((revision) => {
              const before = previousRevision(negotiation, revision);
              const revisionChanges = before
                ? diffTerms(before.terms, revision.terms)
                : [];
              const active = revision.id === compared.id;
              return (
                <li key={revision.id}>
                  <button
                    type="button"
                    onClick={() => setComparedId(revision.id)}
                    aria-current={active ? 'true' : undefined}
                    className={`w-full rounded-2xl border p-3 text-left transition-colors ${
                      active
                        ? 'border-brand-accent/40 bg-brand-accent/10'
                        : 'border-white/10 bg-slate-950/40 hover:border-white/20'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">
                        Revision {revision.number} ·{' '}
                        {PARTY_LABEL[revision.proposedBy]}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${STATUS_CLASS[revision.status]}`}
                      >
                        {statusLabel(revision)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-neutral-200/50">
                      {new Date(revision.createdAt).toLocaleString()}
                      {revisionChanges.length > 0 &&
                        ` · ${revisionChanges
                          .map(
                            (change) =>
                              `${change.label}: ${formatTermValue(change.key, change.before)} → ${formatTermValue(change.key, change.after)}`,
                          )
                          .join('; ')}`}
                      {!before && ' · Original proposal'}
                    </p>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
