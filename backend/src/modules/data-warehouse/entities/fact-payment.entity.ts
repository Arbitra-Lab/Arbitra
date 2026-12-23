import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';
import { PaymentStatus } from '../../payments/entities/payment.entity';

/**
 * Payment fact table - immutable record of payment transactions
 * Links to dimension tables for analysis
 */
@Entity('dw_fact_payment')
@Index('idx_dw_fact_payment_date', ['dateKey'])
@Index('idx_dw_fact_payment_user', ['userKey'])
@Index('idx_dw_fact_payment_property', ['propertyKey'])
@Index('idx_dw_fact_payment_status', ['status'])
@Index('idx_dw_fact_payment_processed', ['processedDateKey'])
@Index('idx_dw_fact_payment_agreement', ['agreementId'])
export class FactPayment {
  @PrimaryGeneratedColumn()
  paymentFactId: number;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId: string;

  // Foreign keys to dimensions
  @Column({ name: 'date_key', type: 'int' })
  dateKey: number;

  @Column({ name: 'processed_date_key', type: 'int', nullable: true })
  processedDateKey: number | null;

  @Column({ name: 'user_key', type: 'varchar' })
  userKey: string;

  @Column({ name: 'property_key', type: 'varchar', nullable: true })
  propertyKey: string | null;

  @Column({ name: 'location_key', type: 'int', nullable: true })
  locationKey: number | null;

  // Degenerate dimensions (attributes that don't warrant their own dimension table)
  @Column({ name: 'agreement_id', type: 'varchar', nullable: true })
  agreementId: string | null;

  @Column({ name: 'payment_method', type: 'varchar', length: 50, nullable: true })
  paymentMethod: string | null;

  @Column({ type: 'enum', enum: PaymentStatus })
  status: PaymentStatus;

  @Column({ type: 'varchar', length: 3 })
  currency: string;

  // Measures (additive)
  @Column({ type: 'decimal', precision: 12, scale: 2 })
  amount: number;

  @Column({ name: 'transaction_fee', type: 'decimal', precision: 12, scale: 2, default: 0 })
  transactionFee: number;

  @Column({ name: 'net_amount', type: 'decimal', precision: 12, scale: 2 })
  netAmount: number;

  @Column({ name: 'refund_amount', type: 'decimal', precision: 12, scale: 2, default: 0 })
  refundAmount: number;

  // Semi-additive measures
  @Column({ name: 'is_refunded', type: 'boolean', default: false })
  isRefunded: boolean;

  @Column({ name: 'is_first_payment', type: 'boolean', default: false })
  isFirstPayment: boolean;

  @Column({ name: 'days_to_process', type: 'int', nullable: true })
  daysToProcess: number | null;

  // Timestamps
  @Column({ name: 'payment_timestamp', type: 'timestamp' })
  paymentTimestamp: Date;

  @Column({ name: 'processed_timestamp', type: 'timestamp', nullable: true })
  processedTimestamp: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
