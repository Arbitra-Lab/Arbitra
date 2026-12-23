'use client';

import { FiCloudOff, FiCheck, FiWifi } from 'react-icons/fi';
import { useOnline } from '@/lib/offline/hooks';

interface OfflineFormStatusProps {
  lastSavedAt: number | null;
  restored?: boolean;
  onDiscardDraft?: () => void;
  /** Dark styling for forms on dark backgrounds. */
  tone?: 'light' | 'dark';
}

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Connection and auto-save status for a critical form. Tells the user their
 * input is kept on this device and will be sent when they are back online.
 */
export function OfflineFormStatus({
  lastSavedAt,
  restored = false,
  onDiscardDraft,
  tone = 'light',
}: OfflineFormStatusProps) {
  const isOnline = useOnline();
  const muted = tone === 'dark' ? 'text-neutral-200/70' : 'text-neutral-500';

  return (
    <div className="space-y-2" aria-live="polite">
      {!isOnline && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-amber-300/40 bg-amber-50 px-3 py-2 text-sm text-amber-800"
        >
          <FiCloudOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            You are offline. Your changes are saved on this device and will be
            submitted automatically when the connection returns.
          </span>
        </div>
      )}

      {restored && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm ${
            tone === 'dark'
              ? 'border-white/10 bg-white/5 text-white'
              : 'border-neutral-200 bg-neutral-50 text-neutral-700'
          }`}
        >
          <span>We restored the draft you were working on.</span>
          {onDiscardDraft && (
            <button
              type="button"
              onClick={onDiscardDraft}
              className="text-xs font-semibold underline"
            >
              Start over
            </button>
          )}
        </div>
      )}

      <p className={`flex items-center gap-1.5 text-xs ${muted}`}>
        {isOnline ? (
          <FiWifi className="h-3.5 w-3.5" />
        ) : (
          <FiCloudOff className="h-3.5 w-3.5" />
        )}
        {isOnline ? 'Online' : 'Offline'}
        {lastSavedAt !== null && (
          <>
            <span aria-hidden="true">·</span>
            <FiCheck className="h-3.5 w-3.5" />
            Draft saved {formatTime(lastSavedAt)}
          </>
        )}
      </p>
    </div>
  );
}
