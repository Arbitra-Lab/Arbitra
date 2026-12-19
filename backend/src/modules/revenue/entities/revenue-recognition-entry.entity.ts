import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum RevenueType {
  ESCROW = 'escrow',
  SUBSCRIPTION = 'subscription',
  RENT = 'rent',
  COMMISSION = 'commission',
  OTHER = 'other',
}

export enum RevenueRecognitionMethod {
  POINT_IN_TIME = 'point_in_time',
  RATABLE = 'ratable',
}

/**
 * One header row per recognized Payment. `paymentId` is unique so recognizing
 * the same payment twice (e.g. a re-run of the recognition sweep) is a no-op
 * rather than double-counting revenue.
 */
@Entity('revenue_recognition_entries')
@Index('uq_revenue_recognition_entries_payment_id', ['paymentId'], {
  unique: true,
})
export class RevenueRecognitionEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'payment_id' })
  paymentId: string;

  /** The `fees:revenue` LedgerEntry this recognition was sourced from, for audit traceability. */
  @Column({ name: 'ledger_entry_id', type: 'varchar', nullable: true })
  ledgerEntryId: string | null;

  @Column({ name: 'revenue_type', type: 'varchar', length: 20 })
  revenueType: RevenueType;

  @Column({ name: 'recognition_method', type: 'varchar', length: 20 })
  recognitionMethod: RevenueRecognitionMethod;

  @Column('decimal', { name: 'total_amount', precision: 12, scale: 2 })
  totalAmount: number;

  @Column({ length: 3 })
  currency: string;

  @Column({ type: 'varchar', length: 100, default: 'unknown' })
  region: string;

  /** Set for POINT_IN_TIME recognition — the date the service was delivered. */
  @Column({
    name: 'service_delivery_date',
    type: 'timestamp',
    nullable: true,
  })
  serviceDeliveryDate: Date | null;

  /** Set for RATABLE recognition — the term the revenue is spread across. */
  @Column({ name: 'term_start_date', type: 'timestamp', nullable: true })
  termStartDate: Date | null;

  @Column({ name: 'term_end_date', type: 'timestamp', nullable: true })
  termEndDate: Date | null;

  @Index()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
