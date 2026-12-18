import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import {
  ANALYTICS_EVENT_CHANNEL,
  ANALYTICS_SNAPSHOT_CHANNEL,
  AnalyticsEvent,
  AnalyticsEventType,
  DisputePhase,
  PaymentOutcome,
} from './analytics-event.types';
import {
  CumulativeCounters,
  RealtimeMetricsSnapshot,
  TrendPoint,
} from './realtime-metrics.types';

interface BucketCounts {
  signups: number;
  paymentsCompleted: number;
  paymentsFailed: number;
  paymentsPending: number;
  paymentsRefunded: number;
  paymentVolumeMinor: number;
  disputesOpened: number;
  disputesResolved: number;
  disputesRejected: number;
  disputesWithdrawn: number;
}

function emptyBucket(): BucketCounts {
  return {
    signups: 0,
    paymentsCompleted: 0,
    paymentsFailed: 0,
    paymentsPending: 0,
    paymentsRefunded: 0,
    paymentVolumeMinor: 0,
    disputesOpened: 0,
    disputesResolved: 0,
    disputesRejected: 0,
    disputesWithdrawn: 0,
  };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** Rolling window the live metrics cover. */
const WINDOW_SECONDS = parsePositiveInt(
  process.env.ANALYTICS_REALTIME_WINDOW_SECONDS,
  15 * 60,
);

/** Number of points in the streamed trend sparkline. */
const TREND_BUCKETS = parsePositiveInt(
  process.env.ANALYTICS_REALTIME_TREND_BUCKETS,
  60,
);

/**
 * How often a snapshot is force-published even when no events arrive. Keeps the
 * dashboard "live" and bounds end-to-end latency well under the 5s target.
 */
const FLUSH_INTERVAL_MS = parsePositiveInt(
  process.env.ANALYTICS_REALTIME_FLUSH_MS,
  2000,
);

/** Minimum gap between event-triggered publishes, to coalesce bursts. */
const PUBLISH_THROTTLE_MS = 400;

/**
 * In-memory real-time analytics platform.
 *
 * Ingests domain events off the bus, folds them into per-second buckets over a
 * rolling window, and publishes refreshed snapshots that the gateway streams to
 * dashboards. State is process-local by design: it is a live view, not a system
 * of record — the batch rollup remains the source of truth, and
 * {@link RealtimeValidationService} reconciles the two.
 */
@Injectable()
export class RealtimeAnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeAnalyticsService.name);

  /** epochSecond -> counts. Pruned to the rolling window on access. */
  private readonly buckets = new Map<number, BucketCounts>();

  private readonly cumulative: CumulativeCounters = {
    signups: 0,
    paymentsCompleted: 0,
    paymentsFailed: 0,
    paymentsPending: 0,
    paymentsRefunded: 0,
    disputesOpened: 0,
    disputesResolved: 0,
    disputesRejected: 0,
    disputesWithdrawn: 0,
    since: null,
  };

  private eventsIngested = 0;
  private flushTimer: NodeJS.Timeout | null = null;
  private lastPublishedAt = 0;
  private pendingPublish = false;

  constructor(private readonly eventEmitter: EventEmitter2) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    this.flushTimer = setInterval(() => {
      this.prune();
      this.publishSnapshot();
    }, FLUSH_INTERVAL_MS);
    // Don't keep the event loop alive solely for metrics flushing.
    this.flushTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  @OnEvent(ANALYTICS_EVENT_CHANNEL, { async: false })
  ingest(event: AnalyticsEvent): void {
    try {
      this.applyEvent(event);
      this.eventsIngested += 1;
      this.throttledPublish();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Dropped malformed analytics event: ${message}`);
    }
  }

  /** Current live view. Safe to call from controllers at any time. */
  getSnapshot(now: number = Date.now()): RealtimeMetricsSnapshot {
    this.prune(now);

    const windowStartSec = Math.floor(now / 1000) - WINDOW_SECONDS + 1;
    const windowTotals = emptyBucket();

    for (const [second, counts] of this.buckets) {
      if (second < windowStartSec) {
        continue;
      }
      this.addInto(windowTotals, counts);
    }

    const windowMinutes = WINDOW_SECONDS / 60;
    const paymentsInWindow =
      windowTotals.paymentsCompleted +
      windowTotals.paymentsFailed +
      windowTotals.paymentsPending +
      windowTotals.paymentsRefunded;
    const disputesInWindow =
      windowTotals.disputesOpened +
      windowTotals.disputesResolved +
      windowTotals.disputesRejected +
      windowTotals.disputesWithdrawn;

    const settledAttempts =
      windowTotals.paymentsCompleted + windowTotals.paymentsFailed;

    return {
      generatedAt: new Date(now).toISOString(),
      windowSeconds: WINDOW_SECONDS,
      eventsIngested: this.eventsIngested,
      signups: {
        total: this.cumulative.signups,
        inWindow: windowTotals.signups,
        perMinute: this.round(windowTotals.signups / windowMinutes),
      },
      payments: {
        total:
          this.cumulative.paymentsCompleted +
          this.cumulative.paymentsFailed +
          this.cumulative.paymentsPending +
          this.cumulative.paymentsRefunded,
        inWindow: paymentsInWindow,
        completed: windowTotals.paymentsCompleted,
        failed: windowTotals.paymentsFailed,
        pending: windowTotals.paymentsPending,
        refunded: windowTotals.paymentsRefunded,
        successRate: this.toPercent(
          windowTotals.paymentsCompleted,
          settledAttempts,
        ),
        perMinute: this.round(paymentsInWindow / windowMinutes),
        volumeMinor: windowTotals.paymentVolumeMinor,
      },
      disputes: {
        total:
          this.cumulative.disputesOpened +
          this.cumulative.disputesResolved +
          this.cumulative.disputesRejected +
          this.cumulative.disputesWithdrawn,
        inWindow: disputesInWindow,
        opened: windowTotals.disputesOpened,
        resolved: windowTotals.disputesResolved,
        rejected: windowTotals.disputesRejected,
        withdrawn: windowTotals.disputesWithdrawn,
        perMinute: this.round(disputesInWindow / windowMinutes),
      },
      trend: this.buildTrend(now),
    };
  }

  /** Lifetime counters used by the batch-vs-realtime reconciliation. */
  getCumulativeCounters(): CumulativeCounters {
    return { ...this.cumulative };
  }

  private applyEvent(event: AnalyticsEvent): void {
    const occurredAt = Number.isFinite(event.occurredAt)
      ? event.occurredAt
      : Date.now();
    const bucket = this.bucketFor(Math.floor(occurredAt / 1000));

    if (!this.cumulative.since || occurredAt < Date.parse(this.cumulative.since)) {
      this.cumulative.since = new Date(occurredAt).toISOString();
    }

    switch (event.type) {
      case AnalyticsEventType.USER_SIGNUP:
        bucket.signups += 1;
        this.cumulative.signups += 1;
        break;

      case AnalyticsEventType.PAYMENT:
        this.applyPayment(bucket, event.outcome, event.amountMinor);
        break;

      case AnalyticsEventType.DISPUTE:
        this.applyDispute(bucket, event.phase);
        break;

      default: {
        // Exhaustiveness guard: unknown event types are ignored, not fatal.
        const unknown = event as { type?: string };
        throw new Error(`unknown event type "${unknown.type}"`);
      }
    }
  }

  private applyPayment(
    bucket: BucketCounts,
    outcome: PaymentOutcome,
    amountMinor?: number,
  ): void {
    switch (outcome) {
      case PaymentOutcome.COMPLETED:
        bucket.paymentsCompleted += 1;
        this.cumulative.paymentsCompleted += 1;
        if (Number.isFinite(amountMinor)) {
          bucket.paymentVolumeMinor += Number(amountMinor);
        }
        break;
      case PaymentOutcome.FAILED:
        bucket.paymentsFailed += 1;
        this.cumulative.paymentsFailed += 1;
        break;
      case PaymentOutcome.PENDING:
        bucket.paymentsPending += 1;
        this.cumulative.paymentsPending += 1;
        break;
      case PaymentOutcome.REFUNDED:
        bucket.paymentsRefunded += 1;
        this.cumulative.paymentsRefunded += 1;
        break;
      default:
        throw new Error(`unknown payment outcome "${String(outcome)}"`);
    }
  }

  private applyDispute(bucket: BucketCounts, phase: DisputePhase): void {
    switch (phase) {
      case DisputePhase.OPENED:
        bucket.disputesOpened += 1;
        this.cumulative.disputesOpened += 1;
        break;
      case DisputePhase.RESOLVED:
        bucket.disputesResolved += 1;
        this.cumulative.disputesResolved += 1;
        break;
      case DisputePhase.REJECTED:
        bucket.disputesRejected += 1;
        this.cumulative.disputesRejected += 1;
        break;
      case DisputePhase.WITHDRAWN:
        bucket.disputesWithdrawn += 1;
        this.cumulative.disputesWithdrawn += 1;
        break;
      default:
        throw new Error(`unknown dispute phase "${String(phase)}"`);
    }
  }

  private buildTrend(now: number): TrendPoint[] {
    const bucketWidth = Math.max(1, Math.floor(WINDOW_SECONDS / TREND_BUCKETS));
    const nowSec = Math.floor(now / 1000);
    const points: TrendPoint[] = [];

    for (let i = TREND_BUCKETS - 1; i >= 0; i -= 1) {
      const slotEndSec = nowSec - i * bucketWidth;
      const slotStartSec = slotEndSec - bucketWidth + 1;
      const totals = emptyBucket();

      for (let sec = slotStartSec; sec <= slotEndSec; sec += 1) {
        const counts = this.buckets.get(sec);
        if (counts) {
          this.addInto(totals, counts);
        }
      }

      points.push({
        timestamp: new Date(slotStartSec * 1000).toISOString(),
        signups: totals.signups,
        payments:
          totals.paymentsCompleted +
          totals.paymentsFailed +
          totals.paymentsPending +
          totals.paymentsRefunded,
        disputes:
          totals.disputesOpened +
          totals.disputesResolved +
          totals.disputesRejected +
          totals.disputesWithdrawn,
      });
    }

    return points;
  }

  private bucketFor(second: number): BucketCounts {
    let bucket = this.buckets.get(second);
    if (!bucket) {
      bucket = emptyBucket();
      this.buckets.set(second, bucket);
    }
    return bucket;
  }

  private prune(now: number = Date.now()): void {
    const cutoff = Math.floor(now / 1000) - WINDOW_SECONDS;
    for (const second of this.buckets.keys()) {
      if (second < cutoff) {
        this.buckets.delete(second);
      }
    }
  }

  private throttledPublish(): void {
    const now = Date.now();
    const elapsed = now - this.lastPublishedAt;

    if (elapsed >= PUBLISH_THROTTLE_MS) {
      this.publishSnapshot(now);
      return;
    }

    // Coalesce: schedule a single trailing publish for the burst.
    if (!this.pendingPublish) {
      this.pendingPublish = true;
      const timer = setTimeout(() => {
        this.pendingPublish = false;
        this.publishSnapshot();
      }, PUBLISH_THROTTLE_MS - elapsed);
      timer.unref?.();
    }
  }

  private publishSnapshot(now: number = Date.now()): void {
    this.lastPublishedAt = now;
    const snapshot = this.getSnapshot(now);
    this.eventEmitter.emit(ANALYTICS_SNAPSHOT_CHANNEL, snapshot);
  }

  private addInto(target: BucketCounts, source: BucketCounts): void {
    target.signups += source.signups;
    target.paymentsCompleted += source.paymentsCompleted;
    target.paymentsFailed += source.paymentsFailed;
    target.paymentsPending += source.paymentsPending;
    target.paymentsRefunded += source.paymentsRefunded;
    target.paymentVolumeMinor += source.paymentVolumeMinor;
    target.disputesOpened += source.disputesOpened;
    target.disputesResolved += source.disputesResolved;
    target.disputesRejected += source.disputesRejected;
    target.disputesWithdrawn += source.disputesWithdrawn;
  }

  private round(value: number): number {
    return Number(value.toFixed(2));
  }

  private toPercent(part: number, whole: number): number {
    if (whole === 0) {
      return 0;
    }
    return Number(((part / whole) * 100).toFixed(2));
  }
}
