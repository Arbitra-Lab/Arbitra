import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export const FORECAST_AGGREGATE_KEY = 'all';

/**
 * A forecasted revenue figure for one future month, generated at `generatedAt`.
 * Rows are append-only (never overwritten) so variance analysis can compare a
 * later month's actuals against the forecast that was made *before* that
 * month started, instead of a forecast re-computed with hindsight.
 */
@Entity('revenue_forecast_entries')
@Index('idx_revenue_forecast_entries_lookup', [
  'forecastMonth',
  'revenueType',
  'region',
  'generatedAt',
])
export class RevenueForecastEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** First day of the forecasted month. */
  @Column({ name: 'forecast_month', type: 'date' })
  forecastMonth: string;

  /** A RevenueType value, or 'all' for the aggregate across all types. */
  @Column({
    name: 'revenue_type',
    type: 'varchar',
    length: 20,
    default: FORECAST_AGGREGATE_KEY,
  })
  revenueType: string;

  /** A region value, or 'all' for the aggregate across all regions. */
  @Column({ type: 'varchar', length: 100, default: FORECAST_AGGREGATE_KEY })
  region: string;

  @Column('decimal', { name: 'forecasted_amount', precision: 12, scale: 2 })
  forecastedAmount: number;

  @Column({ type: 'varchar', length: 30 })
  method: string;

  @Column({ name: 'based_on_months', type: 'int' })
  basedOnMonths: number;

  @Column({ name: 'generated_at', type: 'timestamp' })
  generatedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
