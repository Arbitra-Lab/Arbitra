import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThanOrEqual, Repository } from 'typeorm';
import { Payment, PaymentStatus } from '../../payments/entities/payment.entity';
import {
  Dispute,
  DisputeStatus,
} from '../../disputes/entities/dispute.entity';
import { User } from '../../users/entities/user.entity';
import { RealtimeAnalyticsService } from './realtime-analytics.service';

export interface MetricComparison {
  metric: string;
  realtime: number;
  batch: number;
  /** realtime - batch. */
  delta: number;
  /** |delta| / batch as a percentage (0 when batch is 0 and they match). */
  driftPercent: number;
  /** Whether the two agree within tolerance. */
  match: boolean;
}

export interface ValidationReport {
  generatedAt: string;
  /** Lower bound of the comparison window (realtime boot time). */
  since: string | null;
  /** Allowed absolute drift before a metric is flagged as mismatched. */
  tolerance: number;
  /** True when every compared metric is within tolerance. */
  withinTolerance: boolean;
  metrics: MetricComparison[];
}

/**
 * Reconciles the in-memory real-time counters against authoritative database
 * counts (the "batch" source of truth). Comparison is scoped to events the
 * live pipeline has actually seen — from its boot time onward — so a cold start
 * doesn't look like permanent drift. A persistent mismatch is a signal the
 * streaming path has dropped or double-counted events.
 */
@Injectable()
export class RealtimeValidationService {
  constructor(
    private readonly realtimeService: RealtimeAnalyticsService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Payment)
    private readonly paymentRepository: Repository<Payment>,
    @InjectRepository(Dispute)
    private readonly disputeRepository: Repository<Dispute>,
  ) {}

  async compare(tolerance = 0): Promise<ValidationReport> {
    const counters = this.realtimeService.getCumulativeCounters();
    const generatedAt = new Date().toISOString();
    const since = counters.since;

    // Nothing has streamed yet — report an empty, trivially-consistent result.
    if (!since) {
      return {
        generatedAt,
        since: null,
        tolerance,
        withinTolerance: true,
        metrics: [],
      };
    }

    const sinceDate = new Date(since);

    const [
      batchSignups,
      batchPaymentsCompleted,
      batchPaymentsFailed,
      batchDisputesOpened,
      batchDisputesResolved,
    ] = await Promise.all([
      this.userRepository.count({
        where: { createdAt: MoreThanOrEqual(sinceDate) },
      }),
      this.paymentRepository.count({
        where: {
          status: PaymentStatus.COMPLETED,
          createdAt: MoreThanOrEqual(sinceDate),
        },
      }),
      this.paymentRepository.count({
        where: {
          status: PaymentStatus.FAILED,
          createdAt: MoreThanOrEqual(sinceDate),
        },
      }),
      this.disputeRepository.count({
        where: { createdAt: MoreThanOrEqual(sinceDate) },
      }),
      this.disputeRepository.count({
        where: {
          status: DisputeStatus.RESOLVED,
          createdAt: MoreThanOrEqual(sinceDate),
        },
      }),
    ]);

    const metrics: MetricComparison[] = [
      this.buildComparison('signups', counters.signups, batchSignups, tolerance),
      this.buildComparison(
        'payments.completed',
        counters.paymentsCompleted,
        batchPaymentsCompleted,
        tolerance,
      ),
      this.buildComparison(
        'payments.failed',
        counters.paymentsFailed,
        batchPaymentsFailed,
        tolerance,
      ),
      this.buildComparison(
        'disputes.opened',
        counters.disputesOpened,
        batchDisputesOpened,
        tolerance,
      ),
      this.buildComparison(
        'disputes.resolved',
        counters.disputesResolved,
        batchDisputesResolved,
        tolerance,
      ),
    ];

    return {
      generatedAt,
      since,
      tolerance,
      withinTolerance: metrics.every((metric) => metric.match),
      metrics,
    };
  }

  private buildComparison(
    metric: string,
    realtime: number,
    batch: number,
    tolerance: number,
  ): MetricComparison {
    const delta = realtime - batch;
    const driftPercent =
      batch === 0
        ? delta === 0
          ? 0
          : 100
        : Number(((Math.abs(delta) / batch) * 100).toFixed(2));

    return {
      metric,
      realtime,
      batch,
      delta,
      driftPercent,
      match: Math.abs(delta) <= tolerance,
    };
  }
}
