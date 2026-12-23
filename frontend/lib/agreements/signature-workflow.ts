/**
 * Agreement signature workflow with counter-signature.
 *
 * The proposer (party A) signs first. The beneficiary (party B) is then
 * prompted to review and counter-sign. Once both have signed the agreement
 * is ready to send. The state is kept per agreement on this device.
 */

export type SignatureRole = 'proposer' | 'beneficiary';

export interface SignatureParty {
  role: SignatureRole;
  name: string;
  signature?: string;
  signedAt?: string;
}

export interface SignatureWorkflow {
  agreementId: string;
  proposer: SignatureParty;
  beneficiary: SignatureParty;
}

export type SignatureStage =
  | 'awaiting_proposer'
  | 'awaiting_counter_signature'
  | 'ready_to_send';

export interface SignatureStatus {
  stage: SignatureStage;
  /** Who must sign next, or null when every party has signed. */
  pendingFrom: SignatureParty | null;
  signedCount: number;
  totalParties: number;
  /** One-line summary, e.g. "Landlord signed, awaiting Tenant". */
  label: string;
}

export const SIGNATURE_ORDER: SignatureRole[] = ['proposer', 'beneficiary'];
export const MIN_SIGNATURE_LENGTH = 3;
const STORAGE_PREFIX = 'arbitra_agreement_signatures:';

export function createSignatureWorkflow(
  agreementId: string,
  proposerName: string,
  beneficiaryName: string,
): SignatureWorkflow {
  return {
    agreementId,
    proposer: { role: 'proposer', name: proposerName },
    beneficiary: { role: 'beneficiary', name: beneficiaryName },
  };
}

export function isSigned(party: SignatureParty): boolean {
  return Boolean(party.signature && party.signedAt);
}

export function getSignatureStatus(
  workflow: SignatureWorkflow,
): SignatureStatus {
  const { proposer, beneficiary } = workflow;
  const signedCount =
    Number(isSigned(proposer)) + Number(isSigned(beneficiary));

  if (!isSigned(proposer)) {
    return {
      stage: 'awaiting_proposer',
      pendingFrom: proposer,
      signedCount,
      totalParties: 2,
      label: `Awaiting ${proposer.name}, then ${beneficiary.name}`,
    };
  }
  if (!isSigned(beneficiary)) {
    return {
      stage: 'awaiting_counter_signature',
      pendingFrom: beneficiary,
      signedCount,
      totalParties: 2,
      label: `${proposer.name} signed, awaiting ${beneficiary.name}`,
    };
  }
  return {
    stage: 'ready_to_send',
    pendingFrom: null,
    signedCount,
    totalParties: 2,
    label: `${proposer.name} and ${beneficiary.name} signed, ready to send`,
  };
}

/** Can this party sign now? Only the party the workflow is waiting on can. */
export function canSign(workflow: SignatureWorkflow, role: SignatureRole) {
  return getSignatureStatus(workflow).pendingFrom?.role === role;
}

export type SignResult =
  | { ok: true; workflow: SignatureWorkflow }
  | { ok: false; error: string };

/**
 * Record a party's e-signature. Enforces the order: the beneficiary can only
 * counter-sign after the proposer has signed, and nobody signs twice.
 */
export function applySignature(
  workflow: SignatureWorkflow,
  role: SignatureRole,
  input: { signature: string; acceptedTerms: boolean },
  now: Date = new Date(),
): SignResult {
  const party = workflow[role];
  if (isSigned(party)) {
    return { ok: false, error: `${party.name} has already signed.` };
  }
  if (!canSign(workflow, role)) {
    const pending = getSignatureStatus(workflow).pendingFrom;
    return {
      ok: false,
      error: pending
        ? `${pending.name} must sign before ${party.name} can counter-sign.`
        : 'This agreement is already fully signed.',
    };
  }
  const signature = input.signature.trim().replace(/\s+/g, ' ');
  if (signature.length < MIN_SIGNATURE_LENGTH) {
    return { ok: false, error: 'Type your full name as your e-signature.' };
  }
  if (!input.acceptedTerms) {
    return { ok: false, error: 'You must accept the terms before signing.' };
  }
  return {
    ok: true,
    workflow: {
      ...workflow,
      [role]: { ...party, signature, signedAt: now.toISOString() },
    },
  };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readParty(value: unknown, fallback: SignatureParty): SignatureParty {
  if (!value || typeof value !== 'object') return fallback;
  const v = value as Record<string, unknown>;
  return {
    ...fallback,
    signature: typeof v.signature === 'string' ? v.signature : undefined,
    signedAt: typeof v.signedAt === 'string' ? v.signedAt : undefined,
  };
}

/** Load the saved workflow for an agreement, or start a new one. */
export function loadSignatureWorkflow(
  agreementId: string,
  proposerName: string,
  beneficiaryName: string,
  storage: StorageLike | null = defaultStorage(),
): SignatureWorkflow {
  const fresh = createSignatureWorkflow(
    agreementId,
    proposerName,
    beneficiaryName,
  );
  if (!storage) return fresh;
  try {
    const raw: unknown = JSON.parse(
      storage.getItem(`${STORAGE_PREFIX}${agreementId}`) ?? 'null',
    );
    if (!raw || typeof raw !== 'object') return fresh;
    const v = raw as Record<string, unknown>;
    const proposer = readParty(v.proposer, fresh.proposer);
    // A counter-signature without the proposer's signature is not valid.
    const beneficiary = isSigned(proposer)
      ? readParty(v.beneficiary, fresh.beneficiary)
      : fresh.beneficiary;
    return { ...fresh, proposer, beneficiary };
  } catch {
    return fresh;
  }
}

export function saveSignatureWorkflow(
  workflow: SignatureWorkflow,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(
      `${STORAGE_PREFIX}${workflow.agreementId}`,
      JSON.stringify(workflow),
    );
    return true;
  } catch {
    return false;
  }
}
