/**
 * Shapes streamed to dashboards and returned by the real-time controller.
 * Kept separate from the ingestion internals so the wire contract is stable.
 */

export interface SignupMetrics {
  /** Lifetime count since the process started (for batch validation). */
  total: number;
  /** Count within the rolling window. */
  inWindow: number;
  perMinute: number;
}

export interface PaymentMetrics {
  total: number;
  inWindow: number;
  completed: number;
  failed: number;
  pending: number;
  refunded: number;
  /** completed / (completed + failed) within the window, as a percentage. */
  successRate: number;
  perMinute: number;
  /** Settled volume in minor units within the window. */
  volumeMinor: number;
}

export interface DisputeMetrics {
  total: number;
  inWindow: number;
  opened: number;
  resolved: number;
  rejected: number;
  withdrawn: number;
  perMinute: number;
}

export interface TrendPoint {
  /** ISO timestamp of the bucket's leading edge. */
  timestamp: string;
  signups: number;
  payments: number;
  disputes: number;
}

export interface RealtimeMetricsSnapshot {
  generatedAt: string;
  windowSeconds: number;
  /** Events ingested since the process started. */
  eventsIngested: number;
  signups: SignupMetrics;
  payments: PaymentMetrics;
  disputes: DisputeMetrics;
  trend: TrendPoint[];
}

/** Lifetime cumulative counters, used by the batch-vs-realtime comparison. */
export interface CumulativeCounters {
  signups: number;
  paymentsCompleted: number;
  paymentsFailed: number;
  paymentsPending: number;
  paymentsRefunded: number;
  disputesOpened: number;
  disputesResolved: number;
  disputesRejected: number;
  disputesWithdrawn: number;
  /** Earliest event timestamp observed (ISO), or null if none yet. */
  since: string | null;
}
