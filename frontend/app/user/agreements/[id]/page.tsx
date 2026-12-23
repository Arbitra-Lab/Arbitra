import Link from 'next/link';
import { ArrowLeft, Calendar, FileText, Home } from 'lucide-react';
import { AgreementNegotiation } from '@/components/agreements/AgreementNegotiation';
import type { AgreementTerms } from '@/lib/agreements/negotiation';
import { AgreementSharePanel } from '@/components/agreements/AgreementSharePanel';
import {
  AGREEMENT_PREVIEW_FALLBACK,
  getAgreementDetails,
} from '@/lib/agreement-details';
import { CosignerPanel } from '@/components/cosigners/CosignerPanel';
import { AgreementSignatureWorkflow } from '@/components/agreements/AgreementSignatureWorkflow';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function AgreementDetailsPage({ params }: PageProps) {
  const { id } = await params;
  const agreement = getAgreementDetails(id);
const AGREEMENT_PREVIEW_FALLBACK =
  'https://images.unsplash.com/photo-1494526585095-c41746248156?auto=format&fit=crop&w=1200&q=80';

const AGREEMENT_DETAILS: Record<
  string,
  {
    property: string;
    monthlyRent: string;
    dueDate: string;
    status: string;
    image: string;
    terms: AgreementTerms;
    proposer: string;
    beneficiary: string;
  }
> = {
  'AGR-4921': {
    property: 'Sunset Apartments, Unit 4B',
    monthlyRent: '$1,200',
    dueDate: 'Oct 1, 2023',
    status: 'Active',
    image:
      'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=1200&q=80',
    terms: {
      monthlyRent: 1200,
      securityDeposit: 2400,
      leaseDurationMonths: 12,
      startDate: '2023-10-01',
      paymentDueDay: 1,
      petsAllowed: false,
      utilitiesIncluded: false,
    },
    proposer: 'Landlord',
    beneficiary: 'Tenant',
  },
  'AGR-4922': {
    property: 'Downtown Loft, Unit 12',
    monthlyRent: '$2,500',
    dueDate: 'Nov 1, 2023',
    status: 'Pending',
    image:
      'https://images.unsplash.com/photo-1494526585095-c41746248156?auto=format&fit=crop&w=1200&q=80',
    terms: {
      monthlyRent: 2500,
      securityDeposit: 5000,
      leaseDurationMonths: 12,
      startDate: '2023-11-01',
      paymentDueDay: 1,
      petsAllowed: true,
      utilitiesIncluded: true,
    },
    proposer: 'Landlord',
    beneficiary: 'Tenant',
  },
};

const DEFAULT_TERMS: AgreementTerms = {
  monthlyRent: 0,
  securityDeposit: 0,
  leaseDurationMonths: 12,
  startDate: new Date().toISOString().slice(0, 10),
  paymentDueDay: 1,
  petsAllowed: false,
  utilitiesIncluded: false,
};

export default async function AgreementDetailsPage({ params }: PageProps) {
  const { id } = await params;
  const agreement = AGREEMENT_DETAILS[id] ?? {
    property: 'Agreement details',
    monthlyRent: 'Unavailable',
    dueDate: 'Unavailable',
    status: 'Unknown',
    image: AGREEMENT_PREVIEW_FALLBACK,
    terms: DEFAULT_TERMS,
    proposer: 'Landlord',
    beneficiary: 'Tenant',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          href="/user"
          className="inline-flex items-center gap-2 text-sm font-bold text-brand-accent hover:text-white transition-colors"
        >
          <ArrowLeft size={16} />
          Back to dashboard
        </Link>
        <AgreementSharePanel agreementId={id} />
      </div>

      <section className="overflow-hidden rounded-3xl border border-white/10 bg-white/5 shadow-xl">
        <div className="relative min-h-[300px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={agreement.image}
            alt={`${agreement.property} agreement preview`}
            className="absolute inset-0 h-full w-full object-cover"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = AGREEMENT_PREVIEW_FALLBACK;
            }}
          />
          <div className="absolute inset-0 bg-slate-950/65" />
          <div className="relative z-10 flex min-h-[300px] flex-col justify-end p-6 sm:p-8">
            <p className="text-xs font-bold uppercase tracking-widest text-neutral-200/60">
              Agreement Details
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">
              {id}
            </h1>
            <p className="mt-1 text-sm text-neutral-200/70">
              {agreement.property}
            </p>
          </div>
        </div>
        <div className="grid gap-4 p-6 sm:grid-cols-3 sm:p-8">
          <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
            <div className="mb-2 flex items-center gap-2 text-neutral-200/60">
              <FileText size={16} />
              <span className="text-[10px] font-bold uppercase tracking-widest">
                Rent
              </span>
            </div>
            <p className="text-xl font-bold text-white">
              {agreement.monthlyRent}
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
            <div className="mb-2 flex items-center gap-2 text-neutral-200/60">
              <Calendar size={16} />
              <span className="text-[10px] font-bold uppercase tracking-widest">
                Next Due
              </span>
            </div>
            <p className="text-xl font-bold text-white">{agreement.dueDate}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
            <div className="mb-2 flex items-center gap-2 text-neutral-200/60">
              <Home size={16} />
              <span className="text-[10px] font-bold uppercase tracking-widest">
                Status
              </span>
            </div>
            <p className="text-xl font-bold text-white">{agreement.status}</p>
          </div>
        </div>
      </section>

      <AgreementNegotiation agreementId={id} fallbackTerms={agreement.terms} />
      <CosignerPanel agreementId={id} />
      <AgreementSignatureWorkflow
        agreementId={id}
        proposerName={agreement.proposer}
        beneficiaryName={agreement.beneficiary}
      />
    </div>
  );
}
