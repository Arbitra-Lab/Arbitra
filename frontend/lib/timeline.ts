import type { Contract } from '@/types/contracts';

// ─── Types ───────────────────────────────────────────────────────────────────

export type TimelineEventType =
  | 'agreement'
  | 'payment'
  | 'dispute'
  | 'escalation'
  | 'decision';

export const TIMELINE_EVENT_TYPES: TimelineEventType[] = [
  'agreement',
  'payment',
  'dispute',
  'escalation',
  'decision',
];

export interface TimelineEvent {
  id: string;
  type: TimelineEventType;
  title: string;
  description?: string;
  /** ISO date or date-time. */
  timestamp: string;
  /** Names or addresses of the people involved. */
  participants: string[];
  /** Agreement, dispute or transaction id the event belongs to. */
  reference?: string;
  amount?: string;
  status?: string;
}

export interface TimelineFilters {
  /** Event types to show; empty shows every type. */
  types: TimelineEventType[];
  /** Inclusive `YYYY-MM-DD` bounds. */
  from?: string;
  to?: string;
  participant?: string;
}

export const EMPTY_TIMELINE_FILTERS: TimelineFilters = { types: [] };

// ─── Building events ─────────────────────────────────────────────────────────

/**
 * Agreement-history events for each contract: its creation and, once the
 * security deposit is locked, the escrow payment.
 */
export function buildTimelineFromContracts(
  contracts: Contract[],
): TimelineEvent[] {
  return contracts.flatMap((contract) => {
    const participants = [
      contract.landlord.name,
      contract.tenant.name,
      contract.agent.name,
    ];
    const events: TimelineEvent[] = [
      {
        id: `${contract.id}-created`,
        type: 'agreement',
        title: 'Agreement created',
        description: `${contract.propertyName}, ${contract.propertyAddress}`,
        timestamp: contract.createdAt,
        participants,
        reference: contract.id,
        amount: contract.rentAmount,
        status: contract.status.toLowerCase(),
      },
    ];

    if (contract.stage === 'DEPOSIT_LOCKED') {
      events.push({
        id: `${contract.id}-deposit`,
        type: 'payment',
        title: 'Security deposit locked in escrow',
        description: contract.propertyName,
        timestamp: contract.startDate,
        participants: [contract.tenant.name, contract.landlord.name],
        reference: contract.id,
        amount: contract.securityDeposit,
        status: 'completed',
      });
    }

    return events;
  });
}

// ─── Sorting & filtering ─────────────────────────────────────────────────────

function timeOf(event: TimelineEvent): number {
  return Date.parse(event.timestamp) || 0;
}

function dayOf(event: TimelineEvent): string {
  const time = Date.parse(event.timestamp);
  return Number.isNaN(time)
    ? event.timestamp.slice(0, 10)
    : new Date(time).toISOString().slice(0, 10);
}

/** Oldest first. */
export function sortTimelineEvents(events: TimelineEvent[]): TimelineEvent[] {
  return [...events].sort((a, b) => timeOf(a) - timeOf(b));
}

export function filterTimelineEvents(
  events: TimelineEvent[],
  filters: TimelineFilters,
): TimelineEvent[] {
  const participant = filters.participant?.trim().toLowerCase();
  return events.filter((event) => {
    if (filters.types.length && !filters.types.includes(event.type)) {
      return false;
    }
    const day = dayOf(event);
    if (filters.from && day < filters.from) return false;
    if (filters.to && day > filters.to) return false;
    if (
      participant &&
      !event.participants.some((name) => name.toLowerCase() === participant)
    ) {
      return false;
    }
    return true;
  });
}

/** Every distinct participant, alphabetically, for the participant filter. */
export function getTimelineParticipants(events: TimelineEvent[]): string[] {
  return Array.from(
    new Set(events.flatMap((event) => event.participants)),
  ).sort((a, b) => a.localeCompare(b));
}

/** `YYYY-MM` key used to group events under month headings. */
export function timelineMonthKey(event: TimelineEvent): string {
  return dayOf(event).slice(0, 7);
}
