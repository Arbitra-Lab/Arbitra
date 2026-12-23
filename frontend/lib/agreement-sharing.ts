/**
 * Shareable read-only links for agreements, so tenants and landlords can send
 * an agreement to a legal advisor or accountant for review.
 *
 * A share grants either view-only or view-with-comment access. Shared users can
 * never sign or edit the agreement. Links expire after 30 days or when the
 * owner revokes them.
 *
 * Shares are sent to the API and mirrored on this device so the share list and
 * shared view keep working when the API is unavailable.
 */

import { apiClient } from '@/lib/api-client';

export type SharePermission = 'view' | 'comment';

export interface ShareComment {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

export interface AgreementShare {
  token: string;
  agreementId: string;
  permission: SharePermission;
  /** Optional name or email of the person the link is for. */
  recipient?: string;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string;
  comments: ShareComment[];
}

export const AGREEMENT_SHARES_KEY = 'arbitra_agreement_shares';
export const SHARE_EXPIRY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_SHARE_COMMENT_LENGTH = 2000;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function isShare(value: unknown): value is AgreementShare {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.token === 'string' &&
    typeof v.agreementId === 'string' &&
    (v.permission === 'view' || v.permission === 'comment') &&
    typeof v.createdAt === 'string' &&
    typeof v.expiresAt === 'string' &&
    Array.isArray(v.comments)
  );
}

function readAll(storage: StorageLike | null): AgreementShare[] {
  if (!storage) return [];
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(AGREEMENT_SHARES_KEY) ?? '[]',
    );
    return Array.isArray(parsed) ? parsed.filter(isShare) : [];
  } catch {
    return [];
  }
}

function writeAll(storage: StorageLike | null, shares: AgreementShare[]) {
  if (!storage) return;
  try {
    storage.setItem(AGREEMENT_SHARES_KEY, JSON.stringify(shares));
  } catch {
    // Storage full or blocked — the API copy is still authoritative.
  }
}

function upsert(storage: StorageLike | null, share: AgreementShare) {
  const others = readAll(storage).filter((item) => item.token !== share.token);
  writeAll(storage, [...others, share]);
}

function generateToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

export type ShareState = 'active' | 'expired' | 'revoked';

export function getShareState(
  share: AgreementShare,
  now: Date = new Date(),
): ShareState {
  if (share.revokedAt) return 'revoked';
  if (new Date(share.expiresAt).getTime() <= now.getTime()) return 'expired';
  return 'active';
}

export function canComment(share: AgreementShare, now?: Date): boolean {
  return (
    share.permission === 'comment' && getShareState(share, now) === 'active'
  );
}

export function getShareUrl(token: string, origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  return `${base}/shared/agreements/${token}`;
}

export function listAgreementShares(
  agreementId: string,
  storage: StorageLike | null = defaultStorage(),
): AgreementShare[] {
  return readAll(storage)
    .filter((share) => share.agreementId === agreementId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createAgreementShare(
  input: {
    agreementId: string;
    permission: SharePermission;
    recipient?: string;
  },
  storage: StorageLike | null = defaultStorage(),
): Promise<AgreementShare> {
  const now = new Date();
  let share: AgreementShare = {
    token: generateToken(),
    agreementId: input.agreementId,
    permission: input.permission,
    recipient: input.recipient?.trim() || undefined,
    createdAt: now.toISOString(),
    expiresAt: new Date(
      now.getTime() + SHARE_EXPIRY_DAYS * DAY_MS,
    ).toISOString(),
    comments: [],
  };

  try {
    const { data } = await apiClient.post<{ data?: AgreementShare }>(
      `/agreements/${encodeURIComponent(input.agreementId)}/shares`,
      share,
    );
    const saved = (data as { data?: unknown })?.data ?? data;
    if (isShare(saved)) share = saved;
  } catch {
    // Keep the locally generated share when the API is unavailable.
  }

  upsert(storage, share);
  return share;
}

export async function revokeAgreementShare(
  token: string,
  storage: StorageLike | null = defaultStorage(),
): Promise<AgreementShare | null> {
  const existing = readAll(storage).find((share) => share.token === token);
  try {
    await apiClient.delete(`/agreement-shares/${encodeURIComponent(token)}`);
  } catch {
    // Revocation is still recorded locally.
  }
  if (!existing) return null;
  const revoked = { ...existing, revokedAt: new Date().toISOString() };
  upsert(storage, revoked);
  return revoked;
}

export async function getAgreementShare(
  token: string,
  storage: StorageLike | null = defaultStorage(),
): Promise<AgreementShare | null> {
  try {
    const { data } = await apiClient.get<{ data?: AgreementShare }>(
      `/agreement-shares/${encodeURIComponent(token)}`,
    );
    const share = (data as { data?: unknown })?.data ?? data;
    if (isShare(share)) {
      upsert(storage, share);
      return share;
    }
  } catch {
    // Fall back to the copy stored on this device.
  }
  return readAll(storage).find((share) => share.token === token) ?? null;
}

export async function addShareComment(
  token: string,
  input: { author: string; content: string },
  storage: StorageLike | null = defaultStorage(),
): Promise<AgreementShare> {
  const share = await getAgreementShare(token, storage);
  if (!share) throw new Error('This shared link does not exist.');
  if (!canComment(share)) {
    throw new Error('This link does not allow comments.');
  }

  const content = input.content.trim().slice(0, MAX_SHARE_COMMENT_LENGTH);
  if (!content) throw new Error('Comment cannot be empty.');

  const comment: ShareComment = {
    id: generateToken().slice(0, 12),
    author: input.author.trim() || 'Reviewer',
    content,
    createdAt: new Date().toISOString(),
  };

  try {
    await apiClient.post(
      `/agreement-shares/${encodeURIComponent(token)}/comments`,
      comment,
    );
  } catch {
    // Comment is kept locally when the API is unavailable.
  }

  const updated = { ...share, comments: [...share.comments, comment] };
  upsert(storage, updated);
  return updated;
}
