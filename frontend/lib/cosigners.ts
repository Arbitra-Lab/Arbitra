/**
 * Tenant co-signer (guarantor) flow (#573). Backed by
 * backend/src/modules/agreements/agreement-cosigner.controller.ts.
 */

import { apiClient } from '@/lib/api-client';
import { queryKeys } from '@/lib/query/keys';

export type CosignerStatus =
  | 'pending'
  | 'viewed'
  | 'signed'
  | 'declined'
  | 'revoked';

export interface Cosigner {
  id: string;
  agreementId: string;
  email: string;
  name: string | null;
  status: CosignerStatus;
  invitedAt: string;
  lastInvitedAt: string | null;
  viewedAt: string | null;
  signedAt: string | null;
  signerName: string | null;
  inviteExpiresAt: string;
}

export interface CosignerInvite {
  cosigner: Pick<
    Cosigner,
    'email' | 'name' | 'status' | 'signedAt' | 'signerName' | 'inviteExpiresAt'
  >;
  agreement: {
    id: string;
    agreementNumber: string | null;
    monthlyRent: number;
    securityDeposit: number;
    startDate: string | null;
    endDate: string | null;
    termsAndConditions: string | null;
    status: string;
  };
}

export const COSIGNER_STATUS_LABELS: Record<CosignerStatus, string> = {
  pending: 'Pending',
  viewed: 'Viewed',
  signed: 'Signed',
  declined: 'Declined',
  revoked: 'Withdrawn',
};

export const COSIGNER_STATUS_STYLES: Record<CosignerStatus, string> = {
  pending: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  viewed: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
  signed: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  declined: 'bg-red-500/10 text-red-400 border-red-500/20',
  revoked: 'bg-white/5 text-neutral-200/40 border-white/10',
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Co-signers only exist for agreements stored in the backend (UUID ids). */
export function supportsCosigners(agreementId: string): boolean {
  return UUID_PATTERN.test(agreementId);
}

export const cosignerKeys = {
  list: (agreementId: string) =>
    [...queryKeys.agreements.detail(agreementId), 'cosigners'] as const,
  invite: (token: string) => ['cosigner-invite', token] as const,
};

/**
 * One status for an agreement: signed once every co-signer has signed,
 * declined if any declined, pending while any invite is open, null if none.
 */
export function summarizeCosigners(
  cosigners: Cosigner[],
): CosignerStatus | null {
  const active = cosigners.filter((cosigner) => cosigner.status !== 'revoked');
  if (active.length === 0) return null;
  if (active.some((cosigner) => cosigner.status === 'declined')) {
    return 'declined';
  }
  if (active.every((cosigner) => cosigner.status === 'signed')) {
    return 'signed';
  }
  return 'pending';
}

export const cosignersApi = {
  list: async (agreementId: string): Promise<Cosigner[]> => {
    const { data } = await apiClient.get<Cosigner[]>(
      `/agreements/${encodeURIComponent(agreementId)}/cosigners`,
    );
    return Array.isArray(data) ? data : [];
  },

  invite: async (
    agreementId: string,
    email: string,
    name?: string,
  ): Promise<Cosigner> => {
    const { data } = await apiClient.post<Cosigner>(
      `/agreements/${encodeURIComponent(agreementId)}/cosigners`,
      { email, name: name || undefined },
    );
    return data;
  },

  resend: async (agreementId: string, cosignerId: string) => {
    const { data } = await apiClient.post<Cosigner>(
      `/agreements/${encodeURIComponent(agreementId)}/cosigners/${encodeURIComponent(cosignerId)}/resend`,
    );
    return data;
  },

  revoke: async (agreementId: string, cosignerId: string) => {
    const { data } = await apiClient.delete<Cosigner>(
      `/agreements/${encodeURIComponent(agreementId)}/cosigners/${encodeURIComponent(cosignerId)}`,
    );
    return data;
  },

  getInvite: async (token: string): Promise<CosignerInvite> => {
    const { data } = await apiClient.get<CosignerInvite>(
      `/cosigner-invites/${encodeURIComponent(token)}`,
    );
    return data;
  },

  sign: async (
    token: string,
    payload: { signerName: string; signature: string; acceptedTerms: boolean },
  ): Promise<CosignerInvite> => {
    const { data } = await apiClient.post<CosignerInvite>(
      `/cosigner-invites/${encodeURIComponent(token)}/sign`,
      payload,
    );
    return data;
  },

  decline: async (token: string): Promise<CosignerInvite> => {
    const { data } = await apiClient.post<CosignerInvite>(
      `/cosigner-invites/${encodeURIComponent(token)}/decline`,
    );
    return data;
  },
};
