'use client';

import { use, useState } from 'react';
import dynamic from 'next/dynamic';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileSignature, ShieldCheck } from 'lucide-react';
import { AgreementSigningModal } from '@/components/modals/AgreementSigningModal';
import type { AgreementSigningData } from '@/components/modals/types';
import { CosignerStatusPill } from '@/components/cosigners/CosignerStatusBadge';
import {
  cosignerKeys,
  cosignersApi,
  type CosignerInvite,
} from '@/lib/cosigners';

const WalletConnectButton = dynamic(
  () => import('@/components/auth/WalletConnectButton'),
  { ssr: false },
);

interface PageProps {
  params: Promise<{ token: string }>;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

function formatAmount(value: number): string {
  return Number.isFinite(value) ? `$${value.toLocaleString()}` : '—';
}

/**
 * Landing page of the co-signer email invite (#573): review the agreement,
 * optionally create an account, then sign with the e-signature step.
 */
export default function CosignInvitePage({ params }: PageProps) {
  const { token } = use(params);
  const queryClient = useQueryClient();
  const [signing, setSigning] = useState(false);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: cosignerKeys.invite(token),
    queryFn: () => cosignersApi.getInvite(token),
    retry: false,
  });

  const setInvite = (invite: CosignerInvite) =>
    queryClient.setQueryData(cosignerKeys.invite(token), invite);

  const decline = useMutation({
    mutationFn: () => cosignersApi.decline(token),
    onSuccess: setInvite,
  });

  const handleSign = async (form: AgreementSigningData) => {
    const invite = await cosignersApi.sign(token, {
      signerName: form.signerName.trim(),
      signature: form.signature,
      acceptedTerms: form.acceptedTerms,
    });
    setInvite(invite);
  };

  if (isLoading) {
    return (
      <main className="mx-auto min-h-screen max-w-3xl px-4 py-16 text-white">
        <p role="status" className="text-neutral-200/70">
          Loading your invitation…
        </p>
      </main>
    );
  }

  if (isError || !data) {
    return (
      <main className="mx-auto min-h-screen max-w-3xl px-4 py-16 text-white">
        <h1 className="text-2xl font-bold">Invitation unavailable</h1>
        <p role="alert" className="mt-3 text-neutral-200/70">
          {error instanceof Error && error.message
            ? error.message
            : 'This invitation link is invalid or has expired.'}{' '}
          Ask the tenant to send you a new invitation.
        </p>
      </main>
    );
  }

  const { agreement, cosigner } = data;
  const canAct = cosigner.status === 'pending' || cosigner.status === 'viewed';
  const agreementLabel = agreement.agreementNumber ?? agreement.id;

  return (
    <main className="mx-auto min-h-screen max-w-3xl space-y-6 px-4 py-12 text-white">
      <header>
        <p className="text-xs font-bold uppercase tracking-widest text-brand-accent">
          Co-signer invitation
        </p>
        <h1 className="mt-2 text-3xl font-bold">
          Review and co-sign agreement {agreementLabel}
        </h1>
        <p className="mt-3 text-neutral-200/70">
          You have been asked to act as co-signer (guarantor) for this rental
          agreement. As a co-signer you agree to cover the tenant’s obligations
          if they don’t. Read the terms carefully before signing.
        </p>
        <div className="mt-4 flex items-center gap-2 text-sm">
          <span className="text-neutral-200/60">Your status:</span>
          <CosignerStatusPill status={cosigner.status} />
        </div>
      </header>

      <section
        aria-labelledby="agreement-summary-heading"
        className="rounded-3xl border border-white/10 bg-white/5 p-6"
      >
        <h2 id="agreement-summary-heading" className="text-lg font-bold">
          Agreement summary
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs uppercase tracking-widest text-neutral-200/50">
              Monthly rent
            </dt>
            <dd className="mt-1 text-xl font-bold">
              {formatAmount(agreement.monthlyRent)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-widest text-neutral-200/50">
              Security deposit
            </dt>
            <dd className="mt-1 text-xl font-bold">
              {formatAmount(agreement.securityDeposit)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-widest text-neutral-200/50">
              Start date
            </dt>
            <dd className="mt-1">{formatDate(agreement.startDate)}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-widest text-neutral-200/50">
              End date
            </dt>
            <dd className="mt-1">{formatDate(agreement.endDate)}</dd>
          </div>
        </dl>
        <h3 className="mt-6 font-semibold">Terms and conditions</h3>
        <div className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-slate-950/40 p-4 text-sm text-neutral-200/80">
          {agreement.termsAndConditions ||
            'No additional terms were provided for this agreement.'}
        </div>
      </section>

      {cosigner.status === 'signed' ? (
        <section className="flex items-start gap-3 rounded-3xl border border-emerald-500/30 bg-emerald-500/10 p-6">
          <CheckCircle2 className="mt-0.5 text-emerald-400" aria-hidden="true" />
          <div>
            <h2 className="font-bold">You have co-signed this agreement</h2>
            <p className="mt-1 text-sm text-neutral-200/70">
              Signed by {cosigner.signerName} on {formatDate(cosigner.signedAt)}
              . The tenant and landlord have been notified.
            </p>
          </div>
        </section>
      ) : cosigner.status === 'declined' ? (
        <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
          <h2 className="font-bold">You declined this invitation</h2>
          <p className="mt-1 text-sm text-neutral-200/70">
            The tenant has been told. If this was a mistake, ask them to send
            you a new invitation.
          </p>
        </section>
      ) : (
        <>
          <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-brand-accent" aria-hidden="true" />
              <h2 className="font-bold">Create your Arbitra account</h2>
            </div>
            <p className="mt-2 text-sm text-neutral-200/70">
              Connect a Stellar wallet to create your account and follow this
              agreement from your dashboard. You can also sign right away
              without an account.
            </p>
            <div className="mt-4">
              <WalletConnectButton />
            </div>
          </section>

          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => setSigning(true)}
              disabled={!canAct}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-3 font-semibold text-white disabled:opacity-60"
            >
              <FileSignature size={18} aria-hidden="true" />
              Review and sign
            </button>
            <button
              type="button"
              onClick={() => decline.mutate()}
              disabled={!canAct || decline.isPending}
              className="flex-1 rounded-xl border border-white/15 px-4 py-3 font-semibold text-neutral-200/80 disabled:opacity-60"
            >
              {decline.isPending ? 'Declining…' : 'Decline'}
            </button>
          </div>
          {decline.isError && (
            <p role="alert" className="text-sm text-red-300">
              {decline.error instanceof Error
                ? decline.error.message
                : 'The invitation could not be declined.'}
            </p>
          )}
        </>
      )}

      <AgreementSigningModal
        isOpen={signing}
        onClose={() => setSigning(false)}
        agreementId={agreement.id}
        signerName={cosigner.name ?? ''}
        onSubmit={handleSign}
      />
    </main>
  );
}
