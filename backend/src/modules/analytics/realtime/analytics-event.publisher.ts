import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  ANALYTICS_EVENT_CHANNEL,
  AnalyticsEvent,
  AnalyticsEventType,
  DisputePhase,
  PaymentOutcome,
} from './analytics-event.types';

/**
 * Thin integration point for domain modules. Inject this where signups,
 * payments and disputes happen and call the matching helper — the publisher
 * stamps the timestamp and fans the event onto the bus. It is fire-and-forget:
 * emitting is synchronous and never throws into the caller's critical path.
 */
@Injectable()
export class AnalyticsEventPublisher {
  constructor(private readonly eventEmitter: EventEmitter2) {}

  userSignedUp(input: {
    userId: string;
    role?: string;
    country?: string;
    occurredAt?: number;
  }): void {
    this.publish({
      type: AnalyticsEventType.USER_SIGNUP,
      occurredAt: input.occurredAt ?? Date.now(),
      userId: input.userId,
      role: input.role,
      country: input.country,
    });
  }

  paymentProcessed(input: {
    paymentId: string;
    outcome: PaymentOutcome;
    userId?: string;
    amountMinor?: number;
    currency?: string;
    occurredAt?: number;
  }): void {
    this.publish({
      type: AnalyticsEventType.PAYMENT,
      occurredAt: input.occurredAt ?? Date.now(),
      paymentId: input.paymentId,
      outcome: input.outcome,
      userId: input.userId,
      amountMinor: input.amountMinor,
      currency: input.currency,
    });
  }

  disputeChanged(input: {
    disputeId: string;
    phase: DisputePhase;
    category?: string;
    occurredAt?: number;
  }): void {
    this.publish({
      type: AnalyticsEventType.DISPUTE,
      occurredAt: input.occurredAt ?? Date.now(),
      disputeId: input.disputeId,
      phase: input.phase,
      category: input.category,
    });
  }

  /**
   * Escape hatch for emitting a fully-formed event (e.g. when replaying from a
   * durable log). Prefer the typed helpers above.
   */
  publish(event: AnalyticsEvent): void {
    this.eventEmitter.emit(ANALYTICS_EVENT_CHANNEL, event);
  }
}
