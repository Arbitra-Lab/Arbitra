import { scval } from '../scval.js';
import type { InvokeOptions, InvokeResult, ReadOptions } from '../types.js';
import { BaseContract } from './base.js';
import type {
  EscalationType,
  FeeQuote,
  FeeSchedule,
  FeeSplitConfig,
  FeeSplitRecipient,
  FeeTier,
  LateFeeConfig,
  LateFeeRecord,
  PaymentExecution,
  PaymentFrequency,
  PaymentRecord,
  PaymentSplit,
  RecurringPayment,
  RentEscalationConfig,
} from './payment.types.js';

function encodeFeeTier(tier: FeeTier) {
  return scval.struct({
    threshold: scval.i128(tier.threshold),
    bps: scval.u32(tier.bps),
  });
}

function encodeFeeSchedule(schedule: FeeSchedule) {
  return scval.struct({
    tiers: scval.vec(schedule.tiers.map(encodeFeeTier)),
  });
}

function encodeFeeSplitRecipient(recipient: FeeSplitRecipient) {
  return scval.struct({
    address: scval.address(recipient.address),
    basis_points: scval.u32(recipient.basis_points),
  });
}

/**
 * Typed wrapper around Arbitra's `payment` Soroban contract: rent payments
 * with automatic commission splitting, recurring payment schedules, late
 * fees, a tiered platform fee engine, and multi-recipient fee splits.
 *
 * All amounts are in the relevant agreement's `payment_token` base units.
 * Methods that require on-chain authorization (noted per-method) need a
 * signer matching the authorizing address, passed either to the
 * `ArbitraClient` constructor or via `opts.signer` on the call itself.
 */
export class PaymentContract extends BaseContract {
  // ─── Platform configuration ─────────────────────────────────────────────

  /** Sets the platform fee collector address. Requires `collector.require_auth()`. */
  setPlatformFeeCollector(collector: string, opts?: InvokeOptions): Promise<InvokeResult<void>> {
    return this.call('set_platform_fee_collector', [scval.address(collector)], opts);
  }

  // ─── Rent payments ───────────────────────────────────────────────────────

  /**
   * Pays rent with an automatic 90/10 landlord/platform split, following
   * checks-effects-interactions on-chain. Requires `from.require_auth()`.
   */
  payRent(
    from: string,
    agreementId: string,
    paymentAmount: bigint | number | string,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'pay_rent',
      [scval.address(from), scval.string(agreementId), scval.i128(paymentAmount)],
      opts,
    );
  }

  getPayment(paymentId: string, opts?: ReadOptions): Promise<PaymentRecord> {
    return this.read('get_payment', [scval.string(paymentId)], opts);
  }

  getPaymentCount(opts?: ReadOptions): Promise<number> {
    return this.read('get_payment_count', [], opts);
  }

  getTotalPaid(agreementId: string, opts?: ReadOptions): Promise<bigint> {
    return this.read('get_total_paid', [scval.string(agreementId)], opts);
  }

  getPaymentSplit(agreementId: string, month: number, opts?: ReadOptions): Promise<PaymentSplit> {
    return this.read('get_payment_split', [scval.string(agreementId), scval.u32(month)], opts);
  }

  // ─── Recurring payments ──────────────────────────────────────────────────

  /** Creates a recurring payment schedule. Requires `agreement.tenant.require_auth()`. */
  createRecurringPayment(
    agreementId: string,
    amount: bigint | number | string,
    frequency: PaymentFrequency,
    startDate: bigint | number,
    endDate: bigint | number,
    autoRenew: boolean,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<string>> {
    return this.call(
      'create_recurring_payment',
      [
        scval.string(agreementId),
        scval.i128(amount),
        scval.unitEnum(frequency),
        scval.u64(startDate),
        scval.u64(endDate),
        scval.bool(autoRenew),
      ],
      opts,
    );
  }

  /** Executes a due recurring payment. Requires `payer.require_auth()`. */
  executeRecurringPayment(
    recurringId: string,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call('execute_recurring_payment', [scval.string(recurringId)], opts);
  }

  /** Pauses an active recurring payment schedule. Requires `payer.require_auth()`. */
  pauseRecurringPayment(recurringId: string, opts?: InvokeOptions): Promise<InvokeResult<void>> {
    return this.call('pause_recurring_payment', [scval.string(recurringId)], opts);
  }

  /** Resumes a paused recurring payment schedule. Requires `payer.require_auth()`. */
  resumeRecurringPayment(recurringId: string, opts?: InvokeOptions): Promise<InvokeResult<void>> {
    return this.call('resume_recurring_payment', [scval.string(recurringId)], opts);
  }

  /** Permanently cancels a recurring payment schedule. Requires `payer.require_auth()`. */
  cancelRecurringPayment(recurringId: string, opts?: InvokeOptions): Promise<InvokeResult<void>> {
    return this.call('cancel_recurring_payment', [scval.string(recurringId)], opts);
  }

  getRecurringPayment(recurringId: string, opts?: ReadOptions): Promise<RecurringPayment> {
    return this.read('get_recurring_payment', [scval.string(recurringId)], opts);
  }

  getPaymentExecutions(recurringId: string, opts?: ReadOptions): Promise<PaymentExecution[]> {
    return this.read('get_payment_executions', [scval.string(recurringId)], opts);
  }

  /**
   * Keeper/oracle-style call: executes every currently due recurring
   * payment and returns the IDs that were successfully processed.
   */
  processDuePayments(opts?: InvokeOptions): Promise<InvokeResult<string[]>> {
    return this.call('process_due_payments', [], opts);
  }

  getDuePayments(opts?: ReadOptions): Promise<string[]> {
    return this.read('get_due_payments', [], opts);
  }

  /** Retries a previously failed recurring payment. Requires `payer.require_auth()`. */
  retryFailedPayment(recurringId: string, opts?: InvokeOptions): Promise<InvokeResult<void>> {
    return this.call('retry_failed_payment', [scval.string(recurringId)], opts);
  }

  getFailedPayments(opts?: ReadOptions): Promise<string[]> {
    return this.read('get_failed_payments', [], opts);
  }

  // ─── Tiered platform fee engine ─────────────────────────────────────────

  /**
   * Sets (or replaces) the global tiered platform fee schedule. Rejected
   * on-chain if tiers aren't strictly increasing from 0 or any bps exceeds
   * 10,000. Gated to the current fee collector once one is set.
   */
  setFeeSchedule(
    admin: string,
    schedule: FeeSchedule,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'set_fee_schedule',
      [scval.address(admin), encodeFeeSchedule(schedule)],
      opts,
    );
  }

  getFeeSchedule(opts?: ReadOptions): Promise<FeeSchedule> {
    return this.read('get_fee_schedule', [], opts);
  }

  /**
   * Sets (or replaces) a per-payer fee discount, in basis points. Gated to
   * the current fee collector once one is set.
   */
  setPayerDiscount(
    admin: string,
    payer: string,
    discountBps: number,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'set_payer_discount',
      [scval.address(admin), scval.address(payer), scval.u32(discountBps)],
      opts,
    );
  }

  /** Returns the discount (in basis points) configured for a payer, or 0 if none. */
  getPayerDiscount(payer: string, opts?: ReadOptions): Promise<number> {
    return this.read('get_payer_discount', [scval.address(payer)], opts);
  }

  /** Quotes the fee for `amount` charged to `payer`, without charging it. */
  quoteFee(
    amount: bigint | number | string,
    payer: string,
    opts?: ReadOptions,
  ): Promise<FeeQuote> {
    return this.read('quote_fee', [scval.i128(amount), scval.address(payer)], opts);
  }

  // ─── Late fees ───────────────────────────────────────────────────────────

  /** Sets the late fee configuration for an agreement. Requires `agreement.landlord.require_auth()`. */
  setLateFeeConfig(
    agreementId: string,
    lateFeePercentage: number,
    gracePeriodDays: number,
    maxLateFee: bigint | number | string,
    compounding: boolean,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'set_late_fee_config',
      [
        scval.string(agreementId),
        scval.u32(lateFeePercentage),
        scval.u32(gracePeriodDays),
        scval.i128(maxLateFee),
        scval.bool(compounding),
      ],
      opts,
    );
  }

  getLateFeeConfig(agreementId: string, opts?: ReadOptions): Promise<LateFeeConfig> {
    return this.read('get_late_fee_config', [scval.string(agreementId)], opts);
  }

  /** Calculates (without persisting) the late fee for a payment given days late. */
  calculateLateFee(
    agreementId: string,
    paymentId: string,
    daysLate: number,
    opts?: ReadOptions,
  ): Promise<bigint> {
    return this.read(
      'calculate_late_fee',
      [scval.string(agreementId), scval.string(paymentId), scval.u32(daysLate)],
      opts,
    );
  }

  /**
   * Applies and persists a late fee for a payment, deriving days late from
   * the current ledger timestamp versus the agreement's due date.
   */
  applyLateFee(
    agreementId: string,
    paymentId: string,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<LateFeeRecord>> {
    return this.call(
      'apply_late_fee',
      [scval.string(agreementId), scval.string(paymentId)],
      opts,
    );
  }

  getLateFeeRecord(paymentId: string, opts?: ReadOptions): Promise<LateFeeRecord> {
    return this.read('get_late_fee_record', [scval.string(paymentId)], opts);
  }

  /** Waives a previously applied late fee. Requires `agreement.landlord.require_auth()`. */
  waiveLateFee(
    agreementId: string,
    paymentId: string,
    reason: string,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'waive_late_fee',
      [scval.string(agreementId), scval.string(paymentId), scval.string(reason)],
      opts,
    );
  }

  // ─── Rent escalation ─────────────────────────────────────────────────────

  /** Sets rent escalation config for an agreement. Requires `agreement.landlord.require_auth()`. */
  setRentEscalationConfig(
    agreementId: string,
    annualRateBps: number,
    paymentsPerYear: number,
    escalationType: EscalationType,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'set_rent_escalation_config',
      [
        scval.string(agreementId),
        scval.u32(annualRateBps),
        scval.u32(paymentsPerYear),
        scval.unitEnum(escalationType),
      ],
      opts,
    );
  }

  getRentEscalationConfig(
    agreementId: string,
    opts?: ReadOptions,
  ): Promise<RentEscalationConfig> {
    return this.read('get_rent_escalation_config', [scval.string(agreementId)], opts);
  }

  /** Calculates the escalated rent due for a 0-indexed payment period. */
  calculateRentForPeriod(
    agreementId: string,
    periodNumber: number,
    opts?: ReadOptions,
  ): Promise<bigint> {
    return this.read(
      'calculate_rent_for_period',
      [scval.string(agreementId), scval.u32(periodNumber)],
      opts,
    );
  }

  // ─── Multi-recipient fee splits ─────────────────────────────────────────

  /**
   * Sets a fee split configuration for an agreement; recipients must total
   * exactly 10,000 basis points. Requires `agreement.landlord.require_auth()`.
   */
  setFeeSplitConfig(
    agreementId: string,
    recipients: FeeSplitRecipient[],
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'set_fee_split_config',
      [scval.string(agreementId), scval.vec(recipients.map(encodeFeeSplitRecipient))],
      opts,
    );
  }

  getFeeSplitConfig(agreementId: string, opts?: ReadOptions): Promise<FeeSplitConfig> {
    return this.read('get_fee_split_config', [scval.string(agreementId)], opts);
  }

  /**
   * Pays `totalAmount` of `token`, distributed atomically across the
   * agreement's configured fee split recipients. Requires
   * `agreement.tenant.require_auth()`.
   */
  payWithFeeSplit(
    agreementId: string,
    token: string,
    totalAmount: bigint | number | string,
    opts?: InvokeOptions,
  ): Promise<InvokeResult<void>> {
    return this.call(
      'pay_with_fee_split',
      [scval.string(agreementId), scval.address(token), scval.i128(totalAmount)],
      opts,
    );
  }
}
