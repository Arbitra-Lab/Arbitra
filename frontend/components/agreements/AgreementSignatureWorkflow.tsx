'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, PenLine, Send } from 'lucide-react';
import { notify } from '@/components/ui/toast';
import {
  applySignature,
  canSign,
  createSignatureWorkflow,
  getSignatureStatus,
  isSigned,
  loadSignatureWorkflow,
  saveSignatureWorkflow,
  SIGNATURE_ORDER,
  type SignatureParty,
  type SignatureRole,
  type SignatureWorkflow,
} from '@/lib/agreements/signature-workflow';

interface AgreementSignatureWorkflowProps {
  agreementId: string;
  proposerName: string;
  beneficiaryName: string;
  /** Called after each signature, e.g. to sync it to the API. */
  onSigned?: (workflow: SignatureWorkflow, role: SignatureRole) => void;
}

const ROLE_LABELS: Record<SignatureRole, string> = {
  proposer: 'Proposer',
  beneficiary: 'Counter-signer',
};

/** Status bar: party A signed, awaiting party B. */
export function SignatureStatusBar({
  workflow,
}: {
  workflow: SignatureWorkflow;
}) {
  const status = getSignatureStatus(workflow);
  const percent = Math.round((status.signedCount / status.totalParties) * 100);

  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          role="status"
          aria-live="polite"
          className="text-sm font-semibold text-white"
        >
          {status.label}
        </p>
        <span className="text-xs font-bold uppercase tracking-widest text-neutral-200/60">
          {status.signedCount}/{status.totalParties} signed
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Signature progress"
        aria-valuemin={0}
        aria-valuemax={status.totalParties}
        aria-valuenow={status.signedCount}
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="h-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2">
        {SIGNATURE_ORDER.map((role, index) => {
          const party = workflow[role];
          const signed = isSigned(party);
          const pending = status.pendingFrom?.role === role;
          return (
            <li
              key={role}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                signed
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : pending
                    ? 'border-brand-accent/40 bg-brand-accent/10 text-white'
                    : 'border-white/10 text-neutral-200/60'
              }`}
            >
              {signed ? (
                <CheckCircle2 size={16} aria-hidden="true" />
              ) : (
                <Clock size={16} aria-hidden="true" />
              )}
              <span>
                {index + 1}. {party.name} —{' '}
                {signed
                  ? 'signed'
                  : pending
                    ? 'needs to sign'
                    : 'waiting for previous signer'}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PartySignatureForm({
  workflow,
  party,
  onSign,
}: {
  workflow: SignatureWorkflow;
  party: SignatureParty;
  onSign: (
    role: SignatureRole,
    input: { signature: string; acceptedTerms: boolean },
  ) => string | null;
}) {
  const [signature, setSignature] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const signed = isSigned(party);
  const active = canSign(workflow, party.role);
  const isCounterSigner = party.role === 'beneficiary';
  const inputId = `signature-${party.role}`;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const failure = onSign(party.role, { signature, acceptedTerms });
    setError(failure ?? '');
    if (!failure) {
      setSignature('');
      setAcceptedTerms(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      aria-label={`${party.name} signature`}
      className={`rounded-2xl border p-4 ${
        active ? 'border-brand-accent/40 bg-white/5' : 'border-white/10'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-200/60">
            {ROLE_LABELS[party.role]}
          </p>
          <p className="text-base font-semibold text-white">{party.name}</p>
        </div>
        {signed && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            <CheckCircle2 size={12} aria-hidden="true" /> Signed
          </span>
        )}
      </div>

      {signed ? (
        <div className="mt-3">
          <p className="font-serif text-xl italic text-white">
            {party.signature}
          </p>
          <p className="mt-1 text-xs text-neutral-200/50">
            Signed {new Date(party.signedAt as string).toLocaleString()}
          </p>
        </div>
      ) : (
        <>
          {active && isCounterSigner && (
            <p className="mt-3 rounded-xl border border-brand-accent/30 bg-brand-accent/10 px-3 py-2 text-sm text-white">
              {workflow.proposer.name} has signed. {party.name}, please review
              the agreement and counter-sign below.
            </p>
          )}
          {!active && (
            <p className="mt-3 text-sm text-neutral-200/60">
              {party.name} can counter-sign after {workflow.proposer.name} has
              signed.
            </p>
          )}
          <label
            htmlFor={inputId}
            className="mt-3 block text-sm font-semibold text-neutral-200/80"
          >
            E-signature
          </label>
          <input
            id={inputId}
            value={signature}
            onChange={(event) => setSignature(event.target.value)}
            disabled={!active}
            placeholder="Type your full legal name"
            className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/40 px-4 py-2.5 text-sm text-white placeholder:text-neutral-200/30 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <label className="mt-3 flex items-start gap-2 text-sm text-neutral-200/80">
            <input
              type="checkbox"
              checked={acceptedTerms}
              disabled={!active}
              onChange={(event) => setAcceptedTerms(event.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            I have read and accept the agreement terms.
          </label>
          {error && (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!active}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-accent px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PenLine size={16} aria-hidden="true" />
            {isCounterSigner ? 'Counter-sign' : 'Sign agreement'}
          </button>
        </>
      )}
    </form>
  );
}

/** Proposer signs, then the beneficiary reviews and counter-signs. */
export function AgreementSignatureWorkflow({
  agreementId,
  proposerName,
  beneficiaryName,
  onSigned,
}: AgreementSignatureWorkflowProps) {
  const [workflow, setWorkflow] = useState<SignatureWorkflow>(() =>
    createSignatureWorkflow(agreementId, proposerName, beneficiaryName),
  );

  useEffect(() => {
    setWorkflow(
      loadSignatureWorkflow(agreementId, proposerName, beneficiaryName),
    );
  }, [agreementId, proposerName, beneficiaryName]);

  const sign = (
    role: SignatureRole,
    input: { signature: string; acceptedTerms: boolean },
  ): string | null => {
    const result = applySignature(workflow, role, input);
    if (!result.ok) return result.error;

    setWorkflow(result.workflow);
    saveSignatureWorkflow(result.workflow);
    onSigned?.(result.workflow, role);

    const status = getSignatureStatus(result.workflow);
    if (status.pendingFrom) {
      notify.success(
        `Signed. ${status.pendingFrom.name} has been asked to counter-sign.`,
      );
    } else {
      notify.success(
        'All parties have signed. The agreement is ready to send.',
      );
    }
    return null;
  };

  const status = getSignatureStatus(workflow);

  return (
    <section
      aria-labelledby="signature-workflow-heading"
      className="space-y-4 rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl sm:p-8"
    >
      <div>
        <h2
          id="signature-workflow-heading"
          className="text-lg font-bold tracking-tight text-white"
        >
          Signatures
        </h2>
        <p className="mt-1 text-sm text-neutral-200/60">
          {status.pendingFrom
            ? `Pending from ${status.pendingFrom.name}.`
            : 'Every party has signed.'}
        </p>
      </div>

      <SignatureStatusBar workflow={workflow} />

      <div className="grid gap-4 lg:grid-cols-2">
        {SIGNATURE_ORDER.map((role) => (
          <PartySignatureForm
            key={role}
            workflow={workflow}
            party={workflow[role]}
            onSign={sign}
          />
        ))}
      </div>

      {status.stage === 'ready_to_send' && (
        <p className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-300">
          <Send size={16} aria-hidden="true" />
          Ready to send
        </p>
      )}
    </section>
  );
}
