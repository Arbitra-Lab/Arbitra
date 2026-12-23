'use client';

import React, { useState } from 'react';
import {
  Calendar,
  FileText,
  MessageCircle,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
} from 'lucide-react';
import {
  useTenantDispute,
  useAddDisputeComment,
} from '@/lib/query/hooks/use-tenant-dispute';
import { useOfflineStatus } from '@/lib/offline/hooks';
import { format, formatDistanceToNow } from 'date-fns';
import { useAuthStore } from '@/store/authStore';
import { EvidenceGallery } from '@/components/common/EvidenceGallery';
import { DisputeEscalationStatus } from '@/components/user/DisputeEscalationStatus';
import { resolveDisputeEscalation } from '@/lib/dispute-escalation';

interface DisputeDetailProps {
  disputeId: string;
  className?: string;
}

const statusConfig = {
  OPEN: {
    badge: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    icon: Clock,
  },
  UNDER_REVIEW: {
    badge: 'bg-brand-accent/10 text-brand-accent border-brand-accent/20',
    icon: Clock,
  },
  RESOLVED: {
    badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    icon: CheckCircle2,
  },
  REJECTED: {
    badge: 'bg-red-500/10 text-red-400 border-red-500/20',
    icon: XCircle,
  },
  WITHDRAWN: {
    badge: 'bg-white/5 text-neutral-500/40 border-white/10',
    icon: XCircle,
  },
} as const;

export function DisputeDetail({
  disputeId,
  className = '',
}: DisputeDetailProps) {
  const { user } = useAuthStore();
  const draftKey = `dispute-comment-draft:${disputeId}`;
  const [newComment, setNewComment] = useState('');
  const { isOnline } = useOfflineStatus();
  const { data: disputeData, isLoading, error } = useTenantDispute(disputeId);
  const addCommentMutation = useAddDisputeComment();
  const cacheKey = `offline-dispute:${disputeId}`;
  const [cachedDispute, setCachedDispute] = React.useState<any | null>(null);

  React.useEffect(() => {
    if (disputeData && typeof window !== 'undefined') {
      localStorage.setItem(cacheKey, JSON.stringify(disputeData));
      setCachedDispute(disputeData);
    }
  }, [cacheKey, disputeData]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const raw = localStorage.getItem(cacheKey);
    if (raw) {
      try { setCachedDispute(JSON.parse(raw)); } catch {}
    }
  }, [cacheKey]);

  const dispute = disputeData ?? cachedDispute;

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem(draftKey);
    if (saved) setNewComment(saved);
  }, [draftKey]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    if (newComment) localStorage.setItem(draftKey, newComment);
    else localStorage.removeItem(draftKey);
  }, [draftKey, newComment]);

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !dispute || addCommentMutation.isPending) return;
    if (!isOnline && typeof window !== 'undefined') {
      const queueKey = `offline-dispute-comments:${dispute.id}`;
      const existing = JSON.parse(localStorage.getItem(queueKey) || '[]');
      existing.push({ content: newComment.trim(), createdAt: new Date().toISOString() });
      localStorage.setItem(queueKey, JSON.stringify(existing));
      setNewComment('');
      return;
    }
    addCommentMutation.mutate(
      { disputeId: dispute.id, content: newComment.trim() },
      { onSuccess: () => setNewComment('') },
    );
  };

  if (isLoading) {
    return (
      <div
        className={`bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-10 flex items-center justify-center gap-3 ${className}`}
      >
        <Loader2 className="w-6 h-6 animate-spin text-brand-accent" />
        <span className="text-neutral-200/50">Loading dispute details...</span>
      </div>
    );
  }

  if (error || !dispute) {
    return (
      <div
        className={`bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-12 text-center ${className}`}
      >
        <FileText className="w-12 h-12 text-neutral-500/20 mx-auto mb-4" />
        <h3 className="text-base font-bold text-white mb-1">
          Dispute not found
        </h3>
        <p className="text-neutral-200/40 text-sm">
          The dispute details could not be loaded.
        </p>
      </div>
    );
  }

  const cfg = statusConfig[dispute.status] ?? statusConfig.OPEN;
  const StatusIcon = cfg.icon;

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Header */}
      <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-6 lg:p-8">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
          <div className="flex-1">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
                <StatusIcon size={20} className="text-brand-accent" />
              </div>
              <div>
                <span
                  className={`inline-flex px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${cfg.badge}`}
                >
                  {dispute.status.replace('_', ' ')}
                </span>
                <div className="flex items-center gap-1.5 text-xs text-neutral-200/40 mt-1">
                  <Calendar size={12} />
                  Started{' '}
                  {formatDistanceToNow(new Date(dispute.createdAt), {
                    addSuffix: true,
                  })}
                </div>
              </div>
            </div>
            <h1 className="text-2xl font-black text-white tracking-tight mb-2">
              {dispute.disputeId} — {dispute.disputeType.replace('_', ' ')}
            </h1>
            <p className="text-neutral-200/60 leading-relaxed max-w-3xl">
              {dispute.description}
            </p>
            {dispute.requestedAmount && (
              <div className="mt-5 inline-flex items-baseline gap-2 px-5 py-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl">
                <span className="text-2xl font-black text-emerald-400">
                  ${dispute.requestedAmount.toLocaleString()} USDC
                </span>
                <span className="text-sm font-semibold text-emerald-400/70">
                  claimed
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3 text-sm shrink-0">
            <div>
              <p className="text-neutral-200/40 text-xs uppercase tracking-wider mb-0.5">
                Agreement
              </p>
              <p className="font-semibold text-white">{dispute.agreementId}</p>
            </div>
            <div>
              <p className="text-neutral-200/40 text-xs uppercase tracking-wider mb-0.5">
                Property
              </p>
              <p className="font-semibold text-white">{dispute.propertyName}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Escalation tier, countdown and next steps */}
      <DisputeEscalationStatus escalation={resolveDisputeEscalation(dispute)} />

      {/* Timeline */}
      <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-6">
        <h2 className="text-base font-bold text-white mb-4 flex items-center gap-2">
          <Clock size={18} className="text-brand-accent" /> Timeline
        </h2>
        <div className="space-y-3">
          <div className="flex items-start gap-4 p-4 bg-brand-accent/5 border border-brand-accent/10 rounded-2xl">
            <div className="w-2 h-2 bg-brand-accent rounded-full mt-2 shrink-0" />
            <div>
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-xs font-bold text-brand-accent bg-brand-accent/10 px-2 py-0.5 rounded-full">
                  Filed Dispute
                </span>
                <span className="text-xs text-neutral-200/40">
                  {format(new Date(dispute.createdAt), 'MMM d, yyyy · h:mm a')}
                </span>
              </div>
              <p className="text-sm text-white">
                Dispute opened by {dispute.raisedBy.name}
              </p>
            </div>
          </div>
          {dispute.status !== 'OPEN' && (
            <div className="flex items-start gap-4 p-4 bg-emerald-500/5 border border-emerald-500/10 rounded-2xl">
              <div className="w-2 h-2 bg-emerald-500 rounded-full mt-2 shrink-0" />
              <div>
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">
                    Status Updated
                  </span>
                  <span className="text-xs text-neutral-200/40">
                    {format(
                      new Date(dispute.updatedAt),
                      'MMM d, yyyy · h:mm a',
                    )}
                  </span>
                </div>
                <p className="text-sm text-white">
                  Status changed to{' '}
                  <span className="font-bold">{dispute.status}</span>
                  {dispute.resolution && <span>. {dispute.resolution}</span>}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Evidence */}
      {dispute.evidence.length > 0 && (
        <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-6">
          <h2 className="text-base font-bold text-white mb-4">
            Evidence ({dispute.evidence.length})
          </h2>
          <EvidenceGallery
            items={dispute.evidence.map((ev) => ({
              id: ev.id,
              label: ev.filename,
              type: ev.type,
              url: ev.url,
              uploadedAt: ev.uploadedAt,
            }))}
          />
        </div>
      )}

      {/* Comments */}
      <div className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-3xl p-6">
        <h2 className="text-base font-bold text-white mb-4 flex items-center gap-2">
          <MessageCircle size={18} className="text-brand-accent" /> Comments (
          {dispute.comments.length})
        </h2>

        <div className="space-y-3 mb-5">
          {dispute.comments.map((comment) => (
            <div
              key={comment.id}
              className="flex gap-3 p-4 bg-white/5 border border-white/5 rounded-xl"
            >
              <div className="w-9 h-9 bg-gradient-to-br from-brand-blue to-brand-blue-dark rounded-xl flex items-center justify-center shrink-0">
                <span className="font-bold text-white text-xs">
                  {(comment.author?.role || 'U').charAt(0)}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-semibold text-white text-sm">
                    {comment.author?.name || 'Anonymous'}
                  </span>
                  <span className="text-xs text-neutral-200/30">
                    {formatDistanceToNow(new Date(comment.createdAt), {
                      addSuffix: true,
                    })}
                  </span>
                </div>
                <p className="text-neutral-200/70 text-sm leading-relaxed whitespace-pre-wrap">
                  {comment.content}
                </p>
              </div>
            </div>
          ))}
          {dispute.comments.length === 0 && (
            <p className="text-center text-neutral-200/30 text-sm py-4">
              No comments yet. Be the first to comment.
            </p>
          )}
        </div>

        {dispute.status !== 'RESOLVED' && dispute.status !== 'WITHDRAWN' && (
          <form
            onSubmit={handleSubmitComment}
            className="border border-white/10 rounded-2xl p-4 bg-white/5"
          >
            <div className="flex gap-3">
              <div className="w-9 h-9 bg-gradient-to-br from-brand-blue to-brand-blue-dark rounded-xl flex items-center justify-center shrink-0">
                <span className="font-bold text-white text-xs">
                  {user?.firstName?.[0] || 'U'}
                </span>
              </div>
              <div className="flex-1 space-y-3">
                <textarea
                  placeholder="Add a comment or update..."
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  rows={3}
                  disabled={addCommentMutation.isPending}
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder:text-neutral-500/30 focus:outline-none focus:ring-2 focus:ring-brand-accent/30 resize-none transition-all"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setNewComment('')}
                    disabled={addCommentMutation.isPending}
                    className="px-4 py-2 text-neutral-200/50 hover:text-white text-sm font-medium transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      !newComment.trim() || addCommentMutation.isPending
                    }
                    className="min-h-11 px-4 py-2 bg-brand-blue hover:bg-brand-blue-dark text-white rounded-xl text-sm font-semibold disabled:opacity-50 transition-colors flex items-center gap-2 touch-manipulation"
                  >
                    {addCommentMutation.isPending && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    )}
                    {addCommentMutation.isPending ? 'Adding...' : 'Add Comment'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
