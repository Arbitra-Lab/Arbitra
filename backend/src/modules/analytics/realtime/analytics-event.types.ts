/**
 * Real-time analytics event contracts.
 *
 * Producers across the app (auth, payments, disputes) emit these lightweight
 * events onto the in-process event bus. The real-time analytics platform
 * ingests them, folds them into rolling-window metrics, and streams the
 * resulting snapshots to dashboards — independent of the nightly batch rollup.
 */

/**
 * Domain events that feed the real-time pipeline. Keep this list intentionally
 * small and business-facing; it is the public contract dashboards depend on.
 */
export enum AnalyticsEventType {
  USER_SIGNUP = 'user.signup',
  PAYMENT = 'payment',
  DISPUTE = 'dispute',
}

/**
 * Outcome qualifier for payment events. Mirrors the terminal states that the
 * payments module records, collapsed to what the success-rate metric needs.
 */
export enum PaymentOutcome {
  COMPLETED = 'completed',
  FAILED = 'failed',
  PENDING = 'pending',
  REFUNDED = 'refunded',
}

/**
 * Lifecycle qualifier for dispute events.
 */
export enum DisputePhase {
  OPENED = 'opened',
  RESOLVED = 'resolved',
  REJECTED = 'rejected',
  WITHDRAWN = 'withdrawn',
}

interface BaseAnalyticsEvent {
  type: AnalyticsEventType;
  /** Milliseconds since epoch the event occurred. Defaults to ingest time. */
  occurredAt: number;
  /** Optional correlation id so streamed events can be de-duplicated. */
  id?: string;
}

export interface UserSignupEvent extends BaseAnalyticsEvent {
  type: AnalyticsEventType.USER_SIGNUP;
  userId: string;
  role?: string;
  country?: string;
}

export interface PaymentEvent extends BaseAnalyticsEvent {
  type: AnalyticsEventType.PAYMENT;
  paymentId: string;
  userId?: string;
  outcome: PaymentOutcome;
  /** Minor units (e.g. cents / stroops) to avoid float drift. */
  amountMinor?: number;
  currency?: string;
}

export interface DisputeEvent extends BaseAnalyticsEvent {
  type: AnalyticsEventType.DISPUTE;
  disputeId: string;
  phase: DisputePhase;
  category?: string;
}

export type AnalyticsEvent = UserSignupEvent | PaymentEvent | DisputeEvent;

/**
 * Single event-bus channel the platform listens on. Producers emit their typed
 * payloads here via {@link AnalyticsEventPublisher} rather than coupling to the
 * ingestion service directly.
 */
export const ANALYTICS_EVENT_CHANNEL = 'analytics.event';

/**
 * Internal channel the ingestion service emits refreshed snapshots on. The
 * gateway subscribes to it to push updates to connected dashboards.
 */
export const ANALYTICS_SNAPSHOT_CHANNEL = 'analytics.snapshot';
