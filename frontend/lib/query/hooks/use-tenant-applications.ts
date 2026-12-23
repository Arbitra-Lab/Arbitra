'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api-client';
import { mockApplications } from '@/data/mock-applications';
import {
  normalizeApplicationStatus,
  type TenantApplication,
} from '@/lib/applications/application-tracker';

interface ApiApplication {
  id: string;
  status?: string;
  createdAt?: string;
  appliedAt?: string;
  updatedAt?: string;
  firstResponseAt?: string | null;
  respondedAt?: string | null;
  agreementId?: string | null;
  property?: {
    id?: string;
    title?: string;
    address?: string;
    city?: string;
  };
  landlord?: { name?: string; firstName?: string; lastName?: string };
}

function toTenantApplication(item: ApiApplication): TenantApplication {
  const landlordName =
    item.landlord?.name ??
    ([item.landlord?.firstName, item.landlord?.lastName]
      .filter(Boolean)
      .join(' ') ||
      undefined);
  return {
    id: item.id,
    propertyId: item.property?.id,
    propertyTitle: item.property?.title ?? 'Rental property',
    propertyAddress: item.property?.address ?? item.property?.city,
    landlordName,
    status: normalizeApplicationStatus(item.status),
    appliedAt: item.appliedAt ?? item.createdAt ?? new Date().toISOString(),
    firstResponseAt: item.firstResponseAt ?? item.respondedAt ?? null,
    updatedAt: item.updatedAt,
    agreementId: item.agreementId ?? null,
  };
}

/** The signed-in tenant's rental applications, refreshed every minute. */
export function useTenantApplications() {
  return useQuery({
    queryKey: ['applications', 'mine'],
    queryFn: async (): Promise<TenantApplication[]> => {
      try {
        const { data } = await apiClient.get<
          { data?: ApiApplication[] } | ApiApplication[]
        >('/applications/me');
        const list = Array.isArray(data) ? data : (data.data ?? []);
        if (list.length > 0 || process.env.NODE_ENV === 'production') {
          return list.map(toTenantApplication);
        }
      } catch (error) {
        if (process.env.NODE_ENV === 'production') throw error;
      }
      return mockApplications;
    },
    refetchInterval: 60_000,
  });
}
