'use client';

import { useQuery } from '@tanstack/react-query';
import {
  COSIGNER_STATUS_LABELS,
  COSIGNER_STATUS_STYLES,
  cosignerKeys,
  cosignersApi,
  summarizeCosigners,
  supportsCosigners,
  type CosignerStatus,
} from '@/lib/cosigners';

export function CosignerStatusPill({ status }: { status: CosignerStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${COSIGNER_STATUS_STYLES[status]}`}
    >
      {COSIGNER_STATUS_LABELS[status]}
    </span>
  );
}

/** Dashboard cell: overall co-signer status of one agreement (#573). */
export function CosignerStatusBadge({ agreementId }: { agreementId: string }) {
  const enabled = supportsCosigners(agreementId);
  const { data, isLoading, isError } = useQuery({
    queryKey: cosignerKeys.list(agreementId),
    queryFn: () => cosignersApi.list(agreementId),
    enabled,
    staleTime: 60_000,
  });

  if (!enabled || isError) {
    return <span className="text-neutral-200/40">—</span>;
  }
  if (isLoading) {
    return <span className="text-neutral-200/40">…</span>;
  }

  const status = summarizeCosigners(data ?? []);
  return status ? (
    <CosignerStatusPill status={status} />
  ) : (
    <span className="text-neutral-200/40">None</span>
  );
}
