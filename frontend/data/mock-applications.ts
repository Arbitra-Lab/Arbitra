import type { TenantApplication } from '@/lib/applications/application-tracker';

/** Sample applications shown outside production when the API has none. */
export const mockApplications: TenantApplication[] = [
  {
    id: 'APP-1042',
    propertyTitle: 'Sunset Apartments, Unit 4B',
    propertyAddress: '12 Victoria Island Rd, Lagos',
    landlordName: 'Chief Emeka Okonkwo',
    status: 'agreement_signed',
    appliedAt: '2026-11-02T09:15:00.000Z',
    firstResponseAt: '2026-11-02T15:40:00.000Z',
    agreementId: 'AGR-4921',
  },
  {
    id: 'APP-1057',
    propertyTitle: 'Downtown Loft, Unit 12',
    propertyAddress: '45 Marina St, Lagos',
    landlordName: 'Funke Adeyemi',
    status: 'approved',
    appliedAt: '2026-11-28T11:00:00.000Z',
    firstResponseAt: '2026-11-30T08:30:00.000Z',
  },
  {
    id: 'APP-1063',
    propertyTitle: 'Lekki Garden Duplex',
    propertyAddress: '7 Admiralty Way, Lekki',
    landlordName: 'Tunde Bakare',
    status: 'under_review',
    appliedAt: '2026-12-10T14:20:00.000Z',
    firstResponseAt: '2026-12-11T10:05:00.000Z',
  },
  {
    id: 'APP-1071',
    propertyTitle: 'Suburban Home',
    propertyAddress: '3 Allen Ave, Ikeja',
    landlordName: 'Grace Okafor',
    status: 'rejected',
    appliedAt: '2026-12-05T16:45:00.000Z',
    firstResponseAt: '2026-12-09T12:00:00.000Z',
  },
  {
    id: 'APP-1080',
    propertyTitle: 'Harbour View Studio',
    propertyAddress: '21 Ozumba Mbadiwe Ave, VI',
    landlordName: 'Ibrahim Musa',
    status: 'applied',
    appliedAt: '2026-12-20T08:00:00.000Z',
    firstResponseAt: null,
  },
];
