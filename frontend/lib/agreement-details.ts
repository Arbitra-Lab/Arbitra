export interface AgreementDetails {
  property: string;
  monthlyRent: string;
  dueDate: string;
  status: string;
  image: string;
}

export const AGREEMENT_PREVIEW_FALLBACK =
  'https://images.unsplash.com/photo-1494526585095-c41746248156?auto=format&fit=crop&w=1200&q=80';

const AGREEMENT_DETAILS: Record<string, AgreementDetails> = {
  'AGR-4921': {
    property: 'Sunset Apartments, Unit 4B',
    monthlyRent: '$1,200',
    dueDate: 'Oct 1, 2023',
    status: 'Active',
    image:
      'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=1200&q=80',
  },
  'AGR-4922': {
    property: 'Downtown Loft, Unit 12',
    monthlyRent: '$2,500',
    dueDate: 'Nov 1, 2023',
    status: 'Pending',
    image:
      'https://images.unsplash.com/photo-1494526585095-c41746248156?auto=format&fit=crop&w=1200&q=80',
  },
};

export function getAgreementDetails(id: string): AgreementDetails {
  return (
    AGREEMENT_DETAILS[id] ?? {
      property: 'Agreement details',
      monthlyRent: 'Unavailable',
      dueDate: 'Unavailable',
      status: 'Unknown',
      image: AGREEMENT_PREVIEW_FALLBACK,
    }
  );
}
