import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

export enum BookingStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  ACTIVE = 'active',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

/**
 * Booking/Rental agreement fact table
 * Tracks rental agreements and their lifecycle
 */
@Entity('dw_fact_booking')
@Index('idx_dw_fact_booking_date', ['dateKey'])
@Index('idx_dw_fact_booking_tenant', ['tenantKey'])
@Index('idx_dw_fact_booking_landlord', ['landlordKey'])
@Index('idx_dw_fact_booking_property', ['propertyKey'])
@Index('idx_dw_fact_booking_status', ['status'])
@Index('idx_dw_fact_booking_location', ['locationKey'])
export class FactBooking {
  @PrimaryGeneratedColumn()
  bookingFactId: number;

  @Column({ name: 'agreement_id', type: 'varchar' })
  agreementId: string;

  // Foreign keys to dimensions
  @Column({ name: 'date_key', type: 'int' })
  dateKey: number;

  @Column({ name: 'start_date_key', type: 'int' })
  startDateKey: number;

  @Column({ name: 'end_date_key', type: 'int', nullable: true })
  endDateKey: number | null;

  @Column({ name: 'tenant_key', type: 'varchar' })
  tenantKey: string;

  @Column({ name: 'landlord_key', type: 'varchar' })
  landlordKey: string;

  @Column({ name: 'property_key', type: 'varchar' })
  propertyKey: string;

  @Column({ name: 'location_key', type: 'int', nullable: true })
  locationKey: number | null;

  // Degenerate dimensions
  @Column({ type: 'enum', enum: BookingStatus })
  status: BookingStatus;

  @Column({ name: 'booking_source', type: 'varchar', length: 50, nullable: true })
  bookingSource: string | null;

  // Measures
  @Column({ name: 'rent_amount', type: 'decimal', precision: 12, scale: 2 })
  rentAmount: number;

  @Column({ name: 'security_deposit', type: 'decimal', precision: 12, scale: 2, default: 0 })
  securityDeposit: number;

  @Column({ name: 'agent_commission', type: 'decimal', precision: 12, scale: 2, default: 0 })
  agentCommission: number;

  @Column({ name: 'platform_fee', type: 'decimal', precision: 12, scale: 2, default: 0 })
  platformFee: number;

  @Column({ name: 'total_value', type: 'decimal', precision: 12, scale: 2 })
  totalValue: number;

  @Column({ name: 'duration_days', type: 'int' })
  durationDays: number;

  @Column({ name: 'duration_months', type: 'decimal', precision: 5, scale: 2 })
  durationMonths: number;

  // Flags
  @Column({ name: 'is_short_term', type: 'boolean', default: false })
  isShortTerm: boolean;

  @Column({ name: 'is_cancelled', type: 'boolean', default: false })
  isCancelled: boolean;

  @Column({ name: 'is_completed', type: 'boolean', default: false })
  isCompleted: boolean;

  @Column({ name: 'has_dispute', type: 'boolean', default: false })
  hasDispute: boolean;

  // Performance metrics
  @Column({ name: 'days_to_confirm', type: 'int', nullable: true })
  daysToConfirm: number | null;

  @Column({ name: 'occupancy_rate', type: 'decimal', precision: 5, scale: 2, nullable: true })
  occupancyRate: number | null;

  // Timestamps
  @Column({ name: 'booking_timestamp', type: 'timestamp' })
  bookingTimestamp: Date;

  @Column({ name: 'start_timestamp', type: 'timestamp' })
  startTimestamp: Date;

  @Column({ name: 'end_timestamp', type: 'timestamp', nullable: true })
  endTimestamp: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
