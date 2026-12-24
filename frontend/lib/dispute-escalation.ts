import type { DisputeStatus } from '@/lib/dashboard-data';

/**
 * Escalation tiers a dispute moves through, in order. A dispute starts in
 * mediation, escalates to arbitration if mediation fails, and can be appealed
 * once an arbitration ruling is issued.
 */
export type EscalationTier = 'MEDIATION' | 'ARBITRATION' | 'APPEAL';

export const ESCALATION_TIERS: EscalationTier[] = [
  'MEDIATION',
  'ARBITRATION',
  'APPEAL',
];

/** How long each tier lasts before it times out, in days. */
export const TIER_DURATION_DAYS: Record<EscalationTier, number> = {
  MEDIATION: 14,
  ARBITRATION: 21,
  APPEAL: 10,
};

export const TIER_LABELS: Record<EscalationTier, string> = {
  MEDIATION: 'Mediation',
  ARBITRATION: 'Arbitration',
  APPEAL: 'Appeal',
};

export const TIER_DESCRIPTIONS: Record<EscalationTier, string> = {
  MEDIATION: 'Both parties try to reach an agreement with a neutral mediator.',
  ARBITRATION: 'Independent arbiters review the evidence and vote on a ruling.',
  APPEAL: 'A larger arbiter panel reviews the ruling if a party appeals.',
};

/** Actions each party should take while the dispute is in a tier. */
export const TIER_NEXT_STEPS: Record<EscalationTier, string[]> = {
  MEDIATION: [
    'Upload any remaining evidence that supports your claim.',
    'Reply to the other party in the comments to try to settle.',
    'If no agreement is reached, the dispute escalates to arbitration.',
  ],
  ARBITRATION: [
    'Make sure all evidence is uploaded before arbiters vote.',
    'Answer any questions arbiters post in the comments.',
    'Once the ruling is issued you can accept it or file an appeal.',
  ],
  APPEAL: [
    'Explain clearly why the ruling should be reviewed.',
    'Add any new evidence that was not available during arbitration.',
    'The appeal panel ruling is final and settles the escrow.',
  ],
};

export interface EscalationTierEntry {
  tier: EscalationTier;
  enteredAt: string;
  /** When the tier times out. Defaults to enteredAt + TIER_DURATION_DAYS. */
  deadline?: string;
  /** When the tier ended (escalated or resolved). */
  completedAt?: string;
}

export interface DisputeEscalation {
  currentTier: EscalationTier | null;
  history: EscalationTierEntry[];
  /** Custom required actions from the API; falls back to TIER_NEXT_STEPS. */
  nextSteps?: string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSED_STATUSES: DisputeStatus[] = ['RESOLVED', 'REJECTED', 'WITHDRAWN'];

export function isEscalationTier(value: unknown): value is EscalationTier {
  return (
    typeof value === 'string' &&
    (ESCALATION_TIERS as string[]).includes(value.toUpperCase())
  );
}

export function getTierDeadline(entry: EscalationTierEntry): Date {
  if (entry.deadline) return new Date(entry.deadline);
  return new Date(
    new Date(entry.enteredAt).getTime() +
      TIER_DURATION_DAYS[entry.tier] * DAY_MS,
  );
}

/**
 * Builds the escalation state for a dispute. Uses the API's escalation data
 * when present, otherwise derives it from the dispute status and dates.
 */
export function resolveDisputeEscalation(dispute: {
  status: DisputeStatus;
  createdAt: string;
  updatedAt: string;
  escalation?: Partial<DisputeEscalation> | null;
}): DisputeEscalation {
  const closed = CLOSED_STATUSES.includes(dispute.status);
  const provided = dispute.escalation;

  if (provided && Array.isArray(provided.history) && provided.history.length) {
    const history = provided.history
      .filter((entry) => isEscalationTier(entry.tier) && entry.enteredAt)
      .map((entry) => ({
        ...entry,
        tier: entry.tier.toUpperCase() as EscalationTier,
      }))
      .sort(
        (a, b) =>
          ESCALATION_TIERS.indexOf(a.tier) - ESCALATION_TIERS.indexOf(b.tier),
      );
    const last = history[history.length - 1];
    const currentTier = closed
      ? null
      : isEscalationTier(provided.currentTier)
        ? (provided.currentTier.toUpperCase() as EscalationTier)
        : (last?.tier ?? null);
    return { currentTier, history, nextSteps: provided.nextSteps };
  }

  // Derive from status: OPEN disputes are in mediation, disputes under review
  // have escalated to arbitration.
  const history: EscalationTierEntry[] = [
    { tier: 'MEDIATION', enteredAt: dispute.createdAt },
  ];
  if (dispute.status !== 'OPEN' && dispute.status !== 'WITHDRAWN') {
    history[0].completedAt = dispute.updatedAt;
    history.push({ tier: 'ARBITRATION', enteredAt: dispute.updatedAt });
  }
  const last = history[history.length - 1];
  if (closed) last.completedAt = dispute.updatedAt;

  return { currentTier: closed ? null : last.tier, history };
}

export interface TierTimeRemaining {
  /** Milliseconds until the deadline; negative when overdue. */
  remainingMs: number;
  /** Share of the tier duration already used, 0–100. */
  percentElapsed: number;
  overdue: boolean;
  label: string;
}

export function getTierTimeRemaining(
  entry: EscalationTierEntry,
  now: Date = new Date(),
): TierTimeRemaining {
  const start = new Date(entry.enteredAt).getTime();
  const end = getTierDeadline(entry).getTime();
  const remainingMs = end - now.getTime();
  const total = Math.max(end - start, 1);
  const percentElapsed = Math.min(
    100,
    Math.max(0, ((now.getTime() - start) / total) * 100),
  );
  const overdue = remainingMs <= 0;

  return {
    remainingMs,
    percentElapsed,
    overdue,
    label: overdue ? 'Deadline passed' : formatDuration(remainingMs),
  };
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m left`;
}
