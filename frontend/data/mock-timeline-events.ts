import type { TimelineEvent } from '@/lib/timeline';

/**
 * Dispute lifecycle events for the mock contracts, used by the activity
 * timeline outside production until the API exposes dispute history.
 */
export const mockTimelineEvents: TimelineEvent[] = [
  {
    id: 'DSP-2024-007-filed',
    type: 'dispute',
    title: 'Dispute filed: security deposit deduction',
    description:
      'Tenant contested a deduction from the security deposit after move-out.',
    timestamp: '2024-12-05T09:30:00.000Z',
    participants: ['Grace Obi', 'Dr. Ibrahim Musa'],
    reference: 'CTR-2024-003',
    amount: '$120,000 USDC',
    status: 'open',
  },
  {
    id: 'DSP-2024-007-escalated',
    type: 'escalation',
    title: 'Dispute escalated to arbitration',
    description:
      'No settlement within the 7-day mediation window; an arbiter was assigned.',
    timestamp: '2024-12-13T14:00:00.000Z',
    participants: ['Grace Obi', 'Dr. Ibrahim Musa', 'Sarah Jenks'],
    reference: 'CTR-2024-003',
    status: 'under review',
  },
  {
    id: 'DSP-2024-007-decision',
    type: 'decision',
    title: 'Arbiter decision issued',
    description:
      'Split decision: 70% of the contested amount returned to the tenant from escrow.',
    timestamp: '2025-01-04T11:15:00.000Z',
    participants: ['Grace Obi', 'Dr. Ibrahim Musa', 'Sarah Jenks'],
    reference: 'CTR-2024-003',
    amount: '$84,000 USDC',
    status: 'resolved',
  },
  {
    id: 'DSP-2025-002-filed',
    type: 'dispute',
    title: 'Dispute filed: maintenance delay',
    description: 'Water heater repair outstanding for more than 10 days.',
    timestamp: '2025-02-18T10:00:00.000Z',
    participants: ['Adaeze Nwankwo', 'Chief Emeka Okonkwo'],
    reference: 'CTR-2024-001',
    amount: '$40,000 USDC',
    status: 'under review',
  },
];
