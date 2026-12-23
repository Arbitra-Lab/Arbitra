'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailPlus, RefreshCw, UserCheck, X } from 'lucide-react';
import { notify } from '@/components/ui';
import {
  cosignerKeys,
  cosignersApi,
  supportsCosigners,
  type Cosigner,
} from '@/lib/cosigners';
import { CosignerStatusPill } from './CosignerStatusBadge';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString();
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function statusDetail(cosigner: Cosigner): string {
  switch (cosigner.status) {
    case 'signed':
      return `Signed by ${cosigner.signerName ?? cosigner.email} on ${formatDate(cosigner.signedAt) ?? '—'}`;
    case 'viewed':
      return `Opened the invite on ${formatDate(cosigner.viewedAt) ?? '—'}; waiting for signature`;
    case 'declined':
      return 'Declined the invitation';
    default:
      return `Invited ${formatDate(cosigner.lastInvitedAt ?? cosigner.invitedAt) ?? ''}; link valid until ${formatDate(cosigner.inviteExpiresAt) ?? '—'}`;
  }
}

/**
 * Co-signers of an agreement (#573). The tenant invites a guarantor by email
 * and can re-send or withdraw the invite; every party sees each co-signer's
 * status (pending, viewed, signed, declined).
 */
export function CosignerPanel({ agreementId }: { agreementId: string }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [formError, setFormError] = useState('');
  const enabled = supportsCosigners(agreementId);

  const {
    data: cosigners = [],
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: cosignerKeys.list(agreementId),
    queryFn: () => cosignersApi.list(agreementId),
    enabled,
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: cosignerKeys.list(agreementId) });

  const invite = useMutation({
    mutationFn: () =>
      cosignersApi.invite(agreementId, email.trim(), name.trim() || undefined),
    onSuccess: (cosigner) => {
      notify.success(`Invitation sent to ${cosigner.email}`);
      setEmail('');
      setName('');
      void refresh();
    },
    onError: (cause) =>
      setFormError(errorMessage(cause, 'The invitation could not be sent.')),
  });

  const resend = useMutation({
    mutationFn: (cosignerId: string) =>
      cosignersApi.resend(agreementId, cosignerId),
    onSuccess: (cosigner) => {
      notify.success(`A new link was sent to ${cosigner.email}`);
      void refresh();
    },
    onError: (cause) =>
      notify.error(errorMessage(cause, 'The invitation could not be re-sent.')),
  });

  const revoke = useMutation({
    mutationFn: (cosignerId: string) =>
      cosignersApi.revoke(agreementId, cosignerId),
    onSuccess: () => {
      notify.success('Invitation withdrawn');
      void refresh();
    },
    onError: (cause) =>
      notify.error(
        errorMessage(cause, 'The invitation could not be withdrawn.'),
      ),
  });

  const handleInvite = (event: React.FormEvent) => {
    event.preventDefault();
    if (!EMAIL_PATTERN.test(email.trim())) {
      setFormError('Enter a valid email address.');
      return;
    }
    setFormError('');
    invite.mutate();
  };

  return (
    <section
      aria-labelledby="cosigners-heading"
      className="rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl sm:p-8"
    >
      <div className="mb-4 flex items-center gap-2">
        <UserCheck size={18} className="text-brand-accent" aria-hidden="true" />
        <h2 id="cosigners-heading" className="text-lg font-bold text-white">
          Co-signer
        </h2>
      </div>
      <p className="mb-5 text-sm text-neutral-200/70">
        If the landlord requires a guarantor, invite your co-signer by email.
        They’ll review this agreement and sign it with the same e-signature.
      </p>

      {!enabled ? (
        <p className="text-sm text-neutral-200/50">
          Co-signers can be added once this agreement has been created on
          Arbitra.
        </p>
      ) : (
        <>
          {isLoading ? (
            <p role="status" className="text-sm text-neutral-200/60">
              Loading co-signers…
            </p>
          ) : isError ? (
            <p role="alert" className="text-sm text-red-300">
              {errorMessage(error, 'Co-signers could not be loaded.')}
            </p>
          ) : cosigners.length === 0 ? (
            <p className="text-sm text-neutral-200/60">
              No co-signer has been invited yet.
            </p>
          ) : (
            <ul className="space-y-3" aria-label="Co-signers">
              {cosigners.map((cosigner) => (
                <li
                  key={cosigner.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/40 p-4"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">
                      {cosigner.name || cosigner.email}
                    </p>
                    {cosigner.name && (
                      <p className="truncate text-xs text-neutral-200/60">
                        {cosigner.email}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-neutral-200/50">
                      {statusDetail(cosigner)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <CosignerStatusPill status={cosigner.status} />
                    {cosigner.status !== 'signed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => resend.mutate(cosigner.id)}
                          disabled={resend.isPending}
                          aria-label={`Re-send invitation to ${cosigner.email}`}
                          className="rounded-lg p-1.5 text-neutral-200/70 hover:bg-white/10 disabled:opacity-50"
                        >
                          <RefreshCw size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => revoke.mutate(cosigner.id)}
                          disabled={revoke.isPending}
                          aria-label={`Withdraw invitation to ${cosigner.email}`}
                          className="rounded-lg p-1.5 text-neutral-200/70 hover:bg-white/10 disabled:opacity-50"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={handleInvite}
            noValidate
            className="mt-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          >
            <label className="text-xs font-semibold text-neutral-200/70">
              Co-signer email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="guarantor@example.com"
                className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30"
              />
            </label>
            <label className="text-xs font-semibold text-neutral-200/70">
              Name (optional)
              <input
                type="text"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white"
              />
            </label>
            <button
              type="submit"
              disabled={invite.isPending}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              <MailPlus size={16} aria-hidden="true" />
              {invite.isPending ? 'Sending…' : 'Send invite'}
            </button>
          </form>
          {formError && (
            <p role="alert" className="mt-2 text-sm text-red-300">
              {formError}
            </p>
          )}
        </>
      )}
    </section>
  );
}
