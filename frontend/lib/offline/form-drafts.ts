/**
 * Offline support for critical forms (agreements, payments):
 * - `useFormDraft` auto-saves form state to IndexedDB on every change and
 *   restores it after a reload or lost connection.
 * - `useOfflineSubmit` sends a submission when online, or queues it in the
 *   sync queue when offline so it is retried once the connection returns.
 */

'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { AppError } from '@/lib/errors';
import {
  addToSyncQueue,
  deleteFormDraft,
  getFormDraft,
  saveFormDraft,
  type SyncQueueItem,
} from './db';
import { useOnline } from './hooks';

const DEFAULT_DEBOUNCE_MS = 400;

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

// ─── Form drafts ─────────────────────────────────────────────────────────────

export interface UseFormDraftOptions {
  /** Delay before a change is written to IndexedDB. */
  debounceMs?: number;
  /** Server `updatedAt` of the entity being edited, for conflict checks. */
  baseVersion?: string;
}

export interface UseFormDraftResult<T> {
  values: T;
  setValues: Dispatch<SetStateAction<T>>;
  /** True once any saved draft has been read (or there was none). */
  isLoaded: boolean;
  /** True when the form was filled from a saved draft. */
  restored: boolean;
  /** When the draft was last written to IndexedDB. */
  lastSavedAt: number | null;
  /** Base version stored with the draft (from when editing started). */
  baseVersion?: string;
  /** Deletes the saved draft, e.g. after a successful submission. */
  clearDraft: () => Promise<void>;
  /** Clears the draft and resets the form to its initial values. */
  resetDraft: () => Promise<void>;
}

/**
 * Form state that is saved to IndexedDB as the user types.
 * Pass `formId = null` to disable persistence.
 */
export function useFormDraft<T>(
  formId: string | null,
  initialValues: T,
  options: UseFormDraftOptions = {},
): UseFormDraftResult<T> {
  const { debounceMs = DEFAULT_DEBOUNCE_MS } = options;
  const [values, setValues] = useState<T>(initialValues);
  const [isLoaded, setIsLoaded] = useState(false);
  const [restored, setRestored] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [baseVersion, setBaseVersion] = useState(options.baseVersion);
  const initialRef = useRef(initialValues);
  const dirtyRef = useRef(false);

  // Load any saved draft once per form id.
  useEffect(() => {
    let cancelled = false;
    dirtyRef.current = false;
    setIsLoaded(false);
    setRestored(false);

    if (!formId || !hasIndexedDb()) {
      setIsLoaded(true);
      return;
    }

    getFormDraft<T>(formId)
      .then((draft) => {
        if (cancelled) return;
        if (draft) {
          setValues(draft.values);
          setRestored(true);
          setLastSavedAt(draft.updatedAt);
          if (draft.baseVersion) setBaseVersion(draft.baseVersion);
        }
      })
      .catch(() => {
        // IndexedDB unavailable: the form still works, just without drafts.
      })
      .finally(() => {
        if (!cancelled) setIsLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [formId]);

  // Save on input, debounced.
  useEffect(() => {
    if (!formId || !isLoaded || !dirtyRef.current || !hasIndexedDb()) return;
    const timer = window.setTimeout(() => {
      saveFormDraft({ id: formId, values, baseVersion })
        .then(() => setLastSavedAt(Date.now()))
        .catch(() => {
          // Ignore storage errors (quota, private mode).
        });
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [formId, values, baseVersion, isLoaded, debounceMs]);

  const trackedSetValues = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    dirtyRef.current = true;
    setValues(next);
  }, []);

  const clearDraft = useCallback(async () => {
    dirtyRef.current = false;
    setRestored(false);
    setLastSavedAt(null);
    if (!formId || !hasIndexedDb()) return;
    try {
      await deleteFormDraft(formId);
    } catch {
      // Nothing to clear.
    }
  }, [formId]);

  const resetDraft = useCallback(async () => {
    await clearDraft();
    setValues(initialRef.current);
  }, [clearDraft]);

  return {
    values,
    setValues: trackedSetValues,
    isLoaded,
    restored,
    lastSavedAt,
    baseVersion,
    clearDraft,
    resetDraft,
  };
}

// ─── Offline-aware submission ────────────────────────────────────────────────

export type OfflineSubmitResult<TResult> =
  | { status: 'sent'; result: TResult }
  | { status: 'queued'; queueId: string };

export interface UseOfflineSubmitOptions<TPayload, TResult> {
  /** Sync-queue entity, e.g. `agreements` or `payments`. */
  entity: string;
  action: SyncQueueItem['action'];
  /** Id of the entity for update/delete; empty for create. */
  entityId?: string;
  /** Server `updatedAt` when editing started, for conflict detection. */
  baseVersion?: string;
  /** The online submission (the real API call). */
  submit: (payload: TPayload) => Promise<TResult>;
}

function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return error instanceof AppError && error.category === 'network';
}

/**
 * Submits online, or queues the submission in IndexedDB when offline (or
 * when the request fails because the connection dropped). Queued items are
 * sent by the sync manager when the connection returns.
 */
export function useOfflineSubmit<TPayload, TResult>({
  entity,
  action,
  entityId = '',
  baseVersion,
  submit,
}: UseOfflineSubmitOptions<TPayload, TResult>) {
  const isOnline = useOnline();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submitOrQueue = useCallback(
    async (payload: TPayload): Promise<OfflineSubmitResult<TResult>> => {
      const queue = async () => {
        const queueId = await addToSyncQueue({
          action,
          entity,
          entityId,
          payload,
          baseVersion,
        });
        return { status: 'queued' as const, queueId };
      };

      setIsSubmitting(true);
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return await queue();
        }
        try {
          return { status: 'sent', result: await submit(payload) };
        } catch (error) {
          if (isNetworkFailure(error)) return await queue();
          throw error;
        }
      } finally {
        setIsSubmitting(false);
      }
    },
    [action, entity, entityId, baseVersion, submit],
  );

  return { submitOrQueue, isSubmitting, isOnline };
}
