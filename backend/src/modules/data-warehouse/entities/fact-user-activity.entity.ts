import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

export enum ActivityType {
  LOGIN = 'login',
  PROFILE_UPDATE = 'profile_update',
  PROPERTY_VIEW = 'property_view',
  PROPERTY_FAVORITE = 'property_favorite',
  INQUIRY_SENT = 'inquiry_sent',
  BOOKING_INITIATED = 'booking_initiated',
  PAYMENT_MADE = 'payment_made',
  REVIEW_POSTED = 'review_posted',
  DISPUTE_RAISED = 'dispute_raised',
}

/**
 * User activity fact table - tracks user behavior and engagement
 * Used for cohort analysis, retention, and user journey mapping
 */
@Entity('dw_fact_user_activity')
@Index('idx_dw_fact_activity_date', ['dateKey'])
@Index('idx_dw_fact_activity_user', ['userKey'])
@Index('idx_dw_fact_activity_type', ['activityType'])
@Index('idx_dw_fact_activity_property', ['propertyKey'])
export class FactUserActivity {
  @PrimaryGeneratedColumn()
  activityFactId: number;

  @Column({ name: 'activity_id', type: 'uuid' })
  activityId: string;

  // Foreign keys to dimensions
  @Column({ name: 'date_key', type: 'int' })
  dateKey: number;

  @Column({ name: 'user_key', type: 'varchar' })
  userKey: string;

  @Column({ name: 'property_key', type: 'varchar', nullable: true })
  propertyKey: string | null;

  @Column({ name: 'location_key', type: 'int', nullable: true })
  locationKey: number | null;

  // Degenerate dimensions
  @Column({ name: 'activity_type', type: 'enum', enum: ActivityType })
  activityType: ActivityType;

  @Column({ name: 'session_id', type: 'varchar', nullable: true })
  sessionId: string | null;

  @Column({ name: 'device_type', type: 'varchar', length: 50, nullable: true })
  deviceType: string | null;

  @Column({ name: 'user_agent', type: 'varchar', nullable: true })
  userAgent: string | null;

  @Column({ name: 'ip_address', type: 'varchar', nullable: true })
  ipAddress: string | null;

  // Measures
  @Column({ name: 'duration_seconds', type: 'int', nullable: true })
  durationSeconds: number | null;

  @Column({ name: 'is_conversion', type: 'boolean', default: false })
  isConversion: boolean;

  @Column({ name: 'conversion_value', type: 'decimal', precision: 12, scale: 2, default: 0 })
  conversionValue: number;

  // Cohort analysis
  @Column({ name: 'days_since_registration', type: 'int', nullable: true })
  daysSinceRegistration: number | null;

  @Column({ name: 'is_first_activity', type: 'boolean', default: false })
  isFirstActivity: boolean;

  // Metadata
  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any> | null;

  // Timestamps
  @Column({ name: 'activity_timestamp', type: 'timestamp' })
  activityTimestamp: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
