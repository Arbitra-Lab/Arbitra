'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { CheckCircle2, ExternalLink, X } from 'lucide-react';
import type { AgreementViewData } from '@/components/modals/types';

const AgreementPdfPages = dynamic(() => import('./AgreementPdfPages'), {
  ssr: false,
});

/** Pixels from the bottom that still count as "reached the end". */
const END_THRESHOLD_PX = 24;

interface AgreementReviewDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called once the reader has scrolled to the end of the agreement. */
  onReviewed: () => void;
  pdfUrl?: string;
  /** Used for a text version when there is no PDF or it fails to load. */
  agreement?: AgreementViewData | null;
  agreementId?: string;
}

function formatMoney(value: number): string {
  return value.toLocaleString(undefined, {
    style: 'currency',
    currency: 'USD',
  });
}

function AgreementTermsText({ agreement }: { agreement: AgreementViewData }) {
  const rows: Array<[string, string]> = [
    ['Agreement ID', agreement.agreementId],
    ['Property', agreement.propertyTitle],
    ['Address', agreement.propertyAddress],
    ['Landlord', agreement.landlordName],
    ['Tenant', agreement.tenantName],
    ['Monthly rent', formatMoney(agreement.monthlyRent)],
    ['Security deposit', formatMoney(agreement.securityDeposit)],
    ['Lease start', agreement.startDate],
    ['Lease end', agreement.endDate],
  ];
  if (agreement.moveInDate) rows.push(['Move-in date', agreement.moveInDate]);
  if (agreement.moveOutDate) {
    rows.push(['Move-out date', agreement.moveOutDate]);
  }
  if (agreement.renewalOption != null) {
    rows.push(['Renewal option', agreement.renewalOption ? 'Yes' : 'No']);
  }
  if (agreement.renewalNoticeDate) {
    rows.push(['Renewal notice by', agreement.renewalNoticeDate]);
  }
  if (agreement.utilitiesIncluded != null) {
    rows.push([
      'Utilities included',
      agreement.utilitiesIncluded ? 'Yes' : 'No',
    ]);
  }
  if (agreement.maintenanceResponsibility) {
    rows.push(['Maintenance', agreement.maintenanceResponsibility]);
  }
  if (agreement.earlyTerminationFee != null) {
    rows.push([
      'Early termination fee',
      formatMoney(agreement.earlyTerminationFee),
    ]);
  }
  if (agreement.lateFeePercentage != null) {
    rows.push(['Late fee', `${agreement.lateFeePercentage}%`]);
  }
  if (agreement.gracePeriodDays != null) {
    rows.push(['Payment grace period', `${agreement.gracePeriodDays} days`]);
  }

  return (
    <article className="mx-auto max-w-2xl rounded-lg bg-white p-6 text-neutral-900 shadow">
      <h3 className="mb-4 text-lg font-bold">Rental agreement terms</h3>
      <dl className="space-y-3">
        {rows.map(([label, value]) => (
          <div key={label} className="border-b border-neutral-100 pb-2">
            <dt className="text-xs font-semibold uppercase text-neutral-500">
              {label}
            </dt>
            <dd className="text-sm">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-xs text-neutral-500">
        The rent and deposit are held and released through Arbitra escrow
        according to these terms. Disputes are resolved through the Arbitra
        dispute process.
      </p>
    </article>
  );
}

/**
 * Full-screen drawer showing the whole agreement. The reader has to scroll
 * to the end before `onReviewed` fires and signing is unlocked.
 */
export function AgreementReviewDrawer({
  isOpen,
  onClose,
  onReviewed,
  pdfUrl,
  agreement,
  agreementId,
}: AgreementReviewDrawerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [pdfFailed, setPdfFailed] = useState(false);
  const [contentReady, setContentReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const [reachedEnd, setReachedEnd] = useState(false);

  const showPdf = Boolean(pdfUrl) && !pdfFailed;
  const showText = !showPdf && Boolean(agreement);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setPdfFailed(false);
    setContentReady(!pdfUrl);
    setProgress(0);
    setReachedEnd(false);
    scrollRef.current?.scrollTo({ top: 0 });
  }, [isOpen, pdfUrl]);

  const checkScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !contentReady || (!showPdf && !showText)) return;
    const max = el.scrollHeight - el.clientHeight;
    const atEnd =
      max <= END_THRESHOLD_PX || el.scrollTop >= max - END_THRESHOLD_PX;
    setProgress(max <= 0 ? 100 : Math.min(100, (el.scrollTop / max) * 100));
    if (atEnd) setReachedEnd(true);
  }, [contentReady, showPdf, showText]);

  // Short documents that do not scroll count as read once shown.
  useEffect(() => {
    if (!isOpen) return;
    const frame = window.requestAnimationFrame(checkScroll);
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, checkScroll, pdfFailed]);

  useEffect(() => {
    if (reachedEnd) onReviewed();
  }, [reachedEnd, onReviewed]);

  // Escape closes only the drawer, not the signing modal underneath.
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen, onClose]);

  if (!isOpen || !mounted) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex justify-end bg-slate-950/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="agreement-review-title"
    >
      <div className="flex h-full w-full max-w-4xl flex-col bg-neutral-100 shadow-2xl dark:bg-slate-900">
        <header className="flex items-start justify-between gap-4 border-b border-neutral-200 bg-white px-6 py-4 dark:border-white/10 dark:bg-slate-900">
          <div>
            <h2
              id="agreement-review-title"
              className="text-lg font-bold text-neutral-900 dark:text-white"
            >
              Review full agreement
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              {agreementId ? `${agreementId} · ` : ''}Scroll to the end to
              continue to signing.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {pdfUrl && (
              <a
                href={pdfUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-white/10"
              >
                <ExternalLink size={16} />
                Open
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close agreement review"
              className="rounded-xl p-2 text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/10"
            >
              <X size={20} />
            </button>
          </div>
        </header>

        <div
          className="h-1 w-full bg-neutral-200 dark:bg-white/10"
          role="progressbar"
          aria-label="Reading progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(reachedEnd ? 100 : progress)}
        >
          <div
            className="h-full bg-brand-blue transition-[width]"
            style={{ width: `${reachedEnd ? 100 : progress}%` }}
          />
        </div>

        <div
          ref={scrollRef}
          onScroll={checkScroll}
          tabIndex={0}
          data-testid="agreement-review-scroll"
          className="flex-1 overflow-y-auto p-4 sm:p-6"
        >
          {showPdf && pdfUrl ? (
            <AgreementPdfPages
              url={pdfUrl}
              onLoaded={() => setContentReady(false)}
              onError={() => {
                setPdfFailed(true);
                setContentReady(true);
              }}
              onAllPagesRendered={() => {
                setContentReady(true);
                window.requestAnimationFrame(checkScroll);
              }}
            />
          ) : showText && agreement ? (
            <AgreementTermsText agreement={agreement} />
          ) : (
            <div className="mx-auto max-w-md py-16 text-center text-sm text-neutral-600 dark:text-neutral-300">
              {pdfFailed
                ? 'The agreement document could not be loaded. Try again or open it in a new tab.'
                : 'The full agreement document is not available yet. You can sign once it has been published.'}
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-neutral-200 bg-white px-6 py-4 dark:border-white/10 dark:bg-slate-900">
          <p
            className="text-sm text-neutral-600 dark:text-neutral-300"
            aria-live="polite"
          >
            {reachedEnd ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
                <CheckCircle2 size={16} />
                You have reviewed the full agreement.
              </span>
            ) : (
              'Keep scrolling to the end of the agreement.'
            )}
          </p>
          <button
            type="button"
            onClick={onClose}
            disabled={!reachedEnd}
            className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            Continue to sign
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
