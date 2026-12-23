'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { format } from 'date-fns';
import { Check, Copy, Link2, Loader2, Share2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  SHARE_EXPIRY_DAYS,
  createAgreementShare,
  getShareState,
  getShareUrl,
  listAgreementShares,
  revokeAgreementShare,
  type AgreementShare,
  type SharePermission,
} from '@/lib/agreement-sharing';

interface AgreementSharePanelProps {
  agreementId: string;
}

const STATE_BADGES = {
  active: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  expired: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  revoked: 'bg-red-500/10 text-red-400 border-red-500/20',
} as const;

const PERMISSION_LABELS: Record<SharePermission, string> = {
  view: 'View only',
  comment: 'View & comment',
};

/**
 * "Share" button and dialog for an agreement. Creates read-only links that
 * expire after 30 days, lists existing links and lets the owner revoke them.
 */
export function AgreementSharePanel({ agreementId }: AgreementSharePanelProps) {
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState<SharePermission>('view');
  const [recipient, setRecipient] = useState('');
  const [shares, setShares] = useState<AgreementShare[]>([]);
  const [creating, setCreating] = useState(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  useEffect(() => {
    if (open) setShares(listAgreementShares(agreementId));
  }, [agreementId, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open]);

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(getShareUrl(token));
      setCopiedToken(token);
      toast.success('Share link copied');
      setTimeout(() => setCopiedToken(null), 2000);
    } catch {
      toast.error('Could not copy the link. Copy it manually instead.');
    }
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const share = await createAgreementShare({
        agreementId,
        permission,
        recipient,
      });
      setShares(listAgreementShares(agreementId));
      setRecipient('');
      await copyLink(share.token);
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (token: string) => {
    await revokeAgreementShare(token);
    setShares(listAgreementShares(agreementId));
    toast.success('Share link revoked');
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-dark"
      >
        <Share2 size={16} />
        Share
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
          <button
            type="button"
            aria-label="Close share dialog"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/60"
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-agreement-heading"
            className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-white/10 bg-slate-900 p-6 text-white sm:rounded-3xl"
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2
                  id="share-agreement-heading"
                  className="text-lg font-bold"
                >
                  Share {agreementId}
                </h2>
                <p className="mt-1 text-sm text-neutral-200/60">
                  Anyone with the link can review this agreement. They cannot
                  sign or edit it. Links expire after {SHARE_EXPIRY_DAYS} days.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setOpen(false)}
                className="rounded-lg p-2 text-neutral-200/60 hover:bg-white/10 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <fieldset>
                <legend className="mb-2 text-xs font-bold uppercase tracking-widest text-neutral-200/60">
                  Permission
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['view', 'comment'] as const).map((option) => (
                    <label
                      key={option}
                      className={`cursor-pointer rounded-xl border p-3 text-sm ${
                        permission === option
                          ? 'border-brand-accent/50 bg-brand-accent/10'
                          : 'border-white/10 bg-white/5'
                      }`}
                    >
                      <input
                        type="radio"
                        name="share-permission"
                        value={option}
                        checked={permission === option}
                        onChange={() => setPermission(option)}
                        className="sr-only"
                      />
                      <span className="block font-semibold">
                        {PERMISSION_LABELS[option]}
                      </span>
                      <span className="text-xs text-neutral-200/50">
                        {option === 'view'
                          ? 'Can read the agreement'
                          : 'Can read and leave comments'}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <label className="block text-sm text-neutral-200/70">
                Shared with (optional)
                <input
                  type="text"
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                  maxLength={120}
                  placeholder="e.g. My accountant"
                  className="mt-1 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-white placeholder:text-neutral-500/50 focus:outline-none focus:ring-2 focus:ring-brand-accent/30"
                />
              </label>

              <button
                type="submit"
                disabled={creating}
                className="flex w-full min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-dark disabled:opacity-50"
              >
                {creating ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Link2 size={16} />
                )}
                Create & copy link
              </button>
            </form>

            <div className="mt-6">
              <h3 className="mb-2 text-xs font-bold uppercase tracking-widest text-neutral-200/60">
                Shared links
              </h3>
              {shares.length === 0 ? (
                <p className="text-sm text-neutral-200/40">
                  This agreement has not been shared yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {shares.map((share) => {
                    const state = getShareState(share);
                    return (
                      <li
                        key={share.token}
                        className="rounded-xl border border-white/10 bg-white/5 p-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">
                            {share.recipient || 'Anyone with the link'}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${STATE_BADGES[state]}`}
                          >
                            {state}
                          </span>
                          <span className="text-xs text-neutral-200/50">
                            {PERMISSION_LABELS[share.permission]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-neutral-200/40">
                          {state === 'revoked' && share.revokedAt
                            ? `Revoked ${format(new Date(share.revokedAt), 'MMM d, yyyy')}`
                            : `${state === 'expired' ? 'Expired' : 'Expires'} ${format(new Date(share.expiresAt), 'MMM d, yyyy')}`}
                          {share.comments.length > 0 &&
                            ` · ${share.comments.length} comment${share.comments.length === 1 ? '' : 's'}`}
                        </p>
                        {state === 'active' && (
                          <div className="mt-2 flex gap-2">
                            <button
                              type="button"
                              onClick={() => copyLink(share.token)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/10"
                            >
                              {copiedToken === share.token ? (
                                <Check size={14} />
                              ) : (
                                <Copy size={14} />
                              )}
                              Copy link
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevoke(share.token)}
                              className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/10"
                            >
                              Revoke
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
