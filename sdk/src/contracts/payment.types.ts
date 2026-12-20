import type { Optional } from '../scval.js';

/** Mirrors `PaymentFrequency` in `contract/contracts/payment/src/types.rs`. */
export enum PaymentFrequency {
  Daily = 'Daily',
  Weekly = 'Weekly',
  BiWeekly = 'BiWeekly',
  Monthly = 'Monthly',
  Quarterly = 'Quarterly',
  Annually = 'Annually',
}

/** Mirrors `RecurringStatus` in `contract/contracts/payment/src/types.rs`. */
export enum RecurringStatus {
  Active = 'Active',
  Paused = 'Paused',
  Completed = 'Completed',
  Cancelled = 'Cancelled',
  Failed = 'Failed',
}

/** Mirrors `ExecutionStatus` in `contract/contracts/payment/src/types.rs`. */
export enum ExecutionStatus {
  Success = 'Success',
  Failed = 'Failed',
  Pending = 'Pending',
}

/** Mirrors `EscalationType` in `contract/contracts/payment/src/types.rs`. */
export enum EscalationType {
  FixedAnnual = 'FixedAnnual',
  None = 'None',
}

/**
 * Mirrors `PaymentError` in `contract/contracts/payment/src/errors.rs`. The
 * SDK surfaces on-chain failures as `ArbitraSdkError` with the simulation's
 * error string, so this enum is provided for reference when matching on
 * that string rather than for programmatic decoding.
 */
export enum PaymentErrorCode {
  AgreementNotActive = 10,
  PaymentNotFound = 11,
  PaymentFailed = 12,
  AgreementNotFound = 13,
  NotTenant = 14,
  InvalidAmount = 5,
  InvalidPaymentAmount = 17,
  PaymentNotDue = 18,
  RecurringPaymentNotFound = 19,
  InvalidRecurringDates = 20,
  RecurringPaymentNotActive = 21,
  RecurringPaymentNotPaused = 22,
  RecurringPaymentAlreadyCancelled = 23,
  RecurringPaymentAlreadyCompleted = 24,
  RecurringPaymentExecutionFailed = 25,
  RecurringPaymentNotFailed = 26,
  RateLimitExceeded = 27,
  CooldownNotMet = 28,
  LateFeeConfigNotFound = 29,
  LateFeeRecordNotFound = 30,
  LateFeeAlreadyApplied = 31,
  LateFeeAlreadyWaived = 32,
  InvalidLateFeePercentage = 33,
  PaymentNotLate = 34,
  NotLandlord = 35,
  FeeScheduleNotFound = 36,
  InvalidFeeSchedule = 37,
  InvalidDiscount = 38,
  NotAuthorized = 39,
  FeeSplitConfigNotFound = 40,
  InvalidFeeSplitTotal = 41,
  EmptyFeeSplitRecipients = 42,
  TooManyFeeSplitRecipients = 43,
  InvalidRecipientBasisPoints = 44,
  DuplicateFeeSplitRecipient = 45,
}

/** A single rent payment's landlord/platform split, recorded on the agreement. */
export interface PaymentSplit {
  landlord_amount: bigint;
  platform_amount: bigint;
  token: string;
  payment_date: bigint;
}

/** An individual payment record, keyed by payment ID. */
export interface PaymentRecord {
  agreement_id: string;
  payment_number: number;
  amount: bigint;
  landlord_amount: bigint;
  agent_amount: bigint;
  timestamp: bigint;
  tenant: string;
}

/** A recurring payment schedule linked to a rental agreement. */
export interface RecurringPayment {
  id: string;
  agreement_id: string;
  payer: string;
  payee: string;
  amount: bigint;
  frequency: PaymentFrequency;
  start_date: bigint;
  end_date: bigint;
  next_payment_date: bigint;
  status: RecurringStatus;
  auto_renew: boolean;
}

/** One execution (successful or otherwise) of a recurring payment schedule. */
export interface PaymentExecution {
  recurring_id: string;
  executed_at: bigint;
  /** Gross amount for this execution, prior to fee deduction. */
  amount: bigint;
  /** Platform fee quoted by the fee engine for this execution. */
  fee: bigint;
  /** Net amount (`amount - fee`) quoted by the fee engine for this execution. */
  net: bigint;
  status: ExecutionStatus;
  transaction_hash: Optional<string>;
}

/** A single breakpoint in a tiered fee schedule. */
export interface FeeTier {
  /** Inclusive lower bound of gross amount for this tier; the first tier must be 0. */
  threshold: bigint;
  /** Fee rate for this tier, in basis points (1 bps = 0.01%), 0-10000. */
  bps: number;
}

/** The admin-configurable tiered platform fee schedule. */
export interface FeeSchedule {
  tiers: FeeTier[];
}

/** The deterministic result of quoting a fee for a gross amount and payer. */
export interface FeeQuote {
  /** Index of the resolved tier within the fee schedule. */
  tier_index: number;
  /** The original amount the fee was quoted against. */
  gross: bigint;
  /** The fee charged, after any per-payer discount and rounding. */
  fee: bigint;
  /** The amount the discount saved versus the undiscounted tier rate. */
  discount: bigint;
  /** `gross - fee`. Always exact: `fee + net == gross`. */
  net: bigint;
}

/** Late fee configuration for a rental agreement. */
export interface LateFeeConfig {
  agreement_id: string;
  /** Percentage of rent charged as a late fee (e.g. 5 = 5%). */
  late_fee_percentage: number;
  /** Days after the due date before a late fee applies. */
  grace_period_days: number;
  /** Maximum late fee cap, in token units (0 = no cap). */
  max_late_fee: bigint;
  /** Whether the fee compounds daily. */
  compounding: boolean;
}

/** A late fee applied to a specific payment. */
export interface LateFeeRecord {
  payment_id: string;
  days_late: number;
  base_amount: bigint;
  late_fee: bigint;
  total_due: bigint;
  calculated_at: bigint;
  waived: boolean;
  waive_reason: Optional<string>;
}

/** Programmable rent escalation configuration for an agreement. */
export interface RentEscalationConfig {
  agreement_id: string;
  /** Annual increase rate in basis points (1 bps = 0.01%, so 500 = 5%). */
  annual_rate_bps: number;
  /** Number of rent payments per year (e.g. 12 for monthly, 52 for weekly). */
  payments_per_year: number;
  escalation_type: EscalationType;
}

/** A single recipient in a fee split configuration. */
export interface FeeSplitRecipient {
  address: string;
  /** This recipient's allocation in basis points (e.g. 5000 = 50%). */
  basis_points: number;
}

/** Multi-recipient fee split configuration for an agreement. */
export interface FeeSplitConfig {
  config_id: string;
  agreement_id: string;
  recipients: FeeSplitRecipient[];
  created_at: bigint;
  active: boolean;
}
