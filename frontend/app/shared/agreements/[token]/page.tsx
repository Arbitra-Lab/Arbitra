'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { format, formatDistanceToNow } from 'date-fns';
import {
  Calendar,
  Eye,
  FileText,
  Home,
  Loader2,
  Lock,
  MessageCircle,
} from 'lucide-react';
import {
  MAX_SHARE_COMMENT_LENGTH,
  addShareComment,
  canComment,
  getAgreementShare,
  getShareState,
  type AgreementShare,
} from '@/lib/agreement-sharing';
import { getAgreementDetails } from '@/lib/agreement-details';

/**
 * Restricted view of a shared agreement for advisors and accountants. Shows
 * the agreement read-only; comments are allowed only when the link grants
 * comment permission. Signing and editing are never available here.
 */
export default function SharedAgreementPage() {
  const params = useParams();
  const token = String(params.token ?? '');
  const [share, setShare] = useState<AgreementShare | null>(null);
  const [loading, setLoading] = useState(true);
  const [author, setAuthor] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    getAgreementShare(token)
      .then((result) => {
        if (!cancelled) setShare(result);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!share || submitting || !comment.trim()) return;
    setSubmitting(true);
    setError('');
    try {
      const updated = await addShareComment(token, {
        author,
        content: comment,
      });
      setShare(updated);
      setComment('');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not add the comment.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const shell = (children: ReactNode) => (
    <main className="min-h-screen bg-gradient-to-br from-slate-900 via-brand-blue-dark to-slate-900 px-4 py-10 text-white"
    >
      <div className="mx-auto max-w-4xl space-y-6">{children}</div>
    </main>
  );

  if (loading) {
    return shell(
      <div
        role="status"
        className="flex items-center justify-center gap-3 rounded-3xl border border-white/10 bg-white/5 p-10"
      >
        <Loader2 className="h-6 w-6 animate-spin text-brand-accent" />
        <span className="text-neutral-200/60">Loading shared agreement…</span>
      </div>,
    );
  }

  const state = share ? getShareState(share) : null;

  if (!share || state !== 'active') {
    return shell(
      <div className="rounded-3xl border border-white/10 bg-white/5 p-12 text-center">
        <Lock className="mx-auto mb-4 h-12 w-12 text-brand-accent/60" />
        <h1 className="text-xl font-bold">
          {state === 'revoked'
            ? 'This link has been revoked'
            : state === 'expired'
              ? 'This link has expired'
              : 'Shared link not found'}
        </h1>
        <p className="mt-2 text-sm text-neutral-200/60">
          Ask the person who shared this agreement to send you a new link.
        </p>
      </div>,
    );
  }

  const agreement = getAgreementDetails(share.agreementId);
  const commentsAllowed = canComment(share);

  return shell(
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-accent/30 bg-brand-accent/10 px-4 py-3 text-sm">
        <Eye size={16} className="text-brand-accent" />
        <span>
          You are viewing a shared copy
          {commentsAllowed ? ' and can leave comments' : ' (view only)'}.
          Signing and editing are disabled.
        </span>
        <span className="ml-auto text-xs text-neutral-200/60">
          Link expires {format(new Date(share.expiresAt), 'MMM d, yyyy')}
        </span>
      </div>

      <section className="rounded-3xl border border-white/10 bg-white/5 p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-widest text-neutral-200/60">
          Shared Agreement
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">
          {share.agreementId}
        </h1>
        <p className="mt-1 text-sm text-neutral-200/70">{agreement.property}</p>
        <dl className="mt-6 grid gap-4 sm:grid-cols-3">
          {[
            { icon: FileText, label: 'Rent', value: agreement.monthlyRent },
            { icon: Calendar, label: 'Next Due', value: agreement.dueDate },
            { icon: Home, label: 'Status', value: agreement.status },
          ].map(({ icon: Icon, label, value }) => (
            <div
              key={label}
              className="rounded-2xl border border-white/10 bg-slate-950/40 p-4"
            >
              <dt className="mb-2 flex items-center gap-2 text-neutral-200/60">
                <Icon size={16} />
                <span className="text-[10px] font-bold uppercase tracking-widest">
                  {label}
                </span>
              </dt>
              <dd className="text-xl font-bold">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-3xl border border-white/10 bg-white/5 p-6">
        <h2 className="mb-4 flex items-center gap-2 text-base font-bold">
          <MessageCircle size={18} className="text-brand-accent" /> Review
          comments ({share.comments.length})
        </h2>
        <ul className="mb-5 space-y-3">
          {share.comments.map((item) => (
            <li
              key={item.id}
              className="rounded-xl border border-white/5 bg-white/5 p-4"
            >
              <div className="mb-1 flex items-center gap-2">
                <span className="text-sm font-semibold">{item.author}</span>
                <span className="text-xs text-neutral-200/40">
                  {formatDistanceToNow(new Date(item.createdAt), {
                    addSuffix: true,
                  })}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm text-neutral-200/70">
                {item.content}
              </p>
            </li>
          ))}
          {share.comments.length === 0 && (
            <li className="py-4 text-center text-sm text-neutral-200/40">
              No comments yet.
            </li>
          )}
        </ul>

        {commentsAllowed ? (
          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="text"
              aria-label="Your name"
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              maxLength={80}
              placeholder="Your name (e.g. Legal advisor)"
              className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white placeholder:text-neutral-500/50 focus:outline-none focus:ring-2 focus:ring-brand-accent/30"
            />
            <textarea
              aria-label="Comment"
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              maxLength={MAX_SHARE_COMMENT_LENGTH}
              rows={3}
              placeholder="Add a review comment…"
              className="w-full resize-none rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white placeholder:text-neutral-500/50 focus:outline-none focus:ring-2 focus:ring-brand-accent/30"
            />
            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || !comment.trim()}
                className="flex min-h-11 items-center gap-2 rounded-xl bg-brand-blue px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-dark disabled:opacity-50"
              >
                {submitting && <Loader2 size={14} className="animate-spin" />}
                Add comment
              </button>
            </div>
          </form>
        ) : (
          <p className="flex items-center gap-2 text-sm text-neutral-200/50">
            <Lock size={14} /> This link is view-only. Comments are disabled.
          </p>
        )}
      </section>
    </>,
  );
}
