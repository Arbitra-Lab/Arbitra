import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

/**
 * Pre-aggregated daily metrics for fast dashboard queries
 * Updated by ETL process
 */
@Entity('dw_aggregate_daily_metrics')
@Index('idx_dw_agg_daily_date', ['metricDate'], { unique: true })
@Index('idx_dw_agg_daily_year_month', ['year', 'month'])
export class AggregateDailyMetrics {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'metric_date', type: 'date' })
  metricDate: Date;

  @Column({ type: 'int' })
  year: number;

  @Column({ type: 'int' })
  month: number;

  @Column({ name: 'day_of_week', type: 'int' })
  dayOfWeek: number;

  // User metrics
  @Column({ name: 'new_users', type: 'int', default: 0 })
  newUsers: number;

  @Column({ name: 'active_users', type: 'int', default: 0 })
  activeUsers: number;

  @Column({ name: 'returning_users', type: 'int', default: 0 })
  returningUsers: number;

  // Property metrics
  @Column({ name: 'new_listings', type: 'int', default: 0 })
  newListings: number;

  @Column({ name: 'active_listings', type: 'int', default: 0 })
  activeListings: number;

  @Column({ name: 'rented_properties', type: 'int', default: 0 })
  rentedProperties: number;

  // Booking metrics
  @Column({ name: 'new_bookings', type: 'int', default: 0 })
  newBookings: number;

  @Column({ name: 'confirmed_bookings', type: 'int', default: 0 })
  confirmedBookings: number;

  @Column({ name: 'cancelled_bookings', type: 'int', default: 0 })
  cancelledBookings: number;

  @Column({ name: 'completed_bookings', type: 'int', default: 0 })
  completedBookings: number;

  // Payment metrics
  @Column({ name: 'total_payments', type: 'int', default: 0 })
  totalPayments: number;

  @Column({ name: 'successful_payments', type: 'int', default: 0 })
  successfulPayments: number;

  @Column({ name: 'failed_payments', type: 'int', default: 0 })
  failedPayments: number;

  @Column({ name: 'payment_volume', type: 'decimal', precision: 15, scale: 2, default: 0 })
  paymentVolume: number;

  @Column({ name: 'transaction_fees', type: 'decimal', precision: 12, scale: 2, default: 0 })
  transactionFees: number;

  @Column({ name: 'refund_volume', type: 'decimal', precision: 12, scale: 2, default: 0 })
  refundVolume: number;

  // Dispute metrics
  @Column({ name: 'new_disputes', type: 'int', default: 0 })
  newDisputes: number;

  @Column({ name: 'resolved_disputes', type: 'int', default: 0 })
  resolvedDisputes: number;

  @Column({ name: 'open_disputes', type: 'int', default: 0 })
  openDisputes: number;

  @Column({ name: 'avg_resolution_time_hours', type: 'decimal', precision: 10, scale: 2, nullable: true })
  avgResolutionTimeHours: number | null;

  // Revenue metrics
  @Column({ name: 'total_revenue', type: 'decimal', precision: 15, scale: 2, default: 0 })
  totalRevenue: number;

  @Column({ name: 'platform_revenue', type: 'decimal', precision: 12, scale: 2, default: 0 })
  platformRevenue: number;

  @Column({ name: 'agent_commission_total', type: 'decimal', precision: 12, scale: 2, default: 0 })
  agentCommissionTotal: number;

  // Engagement metrics
  @Column({ name: 'property_views', type: 'int', default: 0 })
  propertyViews: number;

  @Column({ name: 'property_favorites', type: 'int', default: 0 })
  propertyFavorites: number;

  @Column({ name: 'inquiries_sent', type: 'int', default: 0 })
  inquiriesSent: number;

  @Column({ name: 'reviews_posted', type: 'int', default: 0 })
  reviewsPosted: number;

  // Conversion metrics
  @Column({ name: 'inquiry_to_booking_rate', type: 'decimal', precision: 5, scale: 2, nullable: true })
  inquiryToBookingRate: number | null;

  @Column({ name: 'view_to_inquiry_rate', type: 'decimal', precision: 5, scale: 2, nullable: true })
  viewToInquiryRate: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
