import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

/**
 * Date dimension table for time-based analysis
 * Pre-populated with dates for efficient time-series queries
 */
@Entity('dw_dim_date')
@Index('idx_dw_dim_date_full_date', ['fullDate'], { unique: true })
@Index('idx_dw_dim_date_year_month', ['year', 'month'])
@Index('idx_dw_dim_date_year_quarter', ['year', 'quarter'])
export class DimDate {
  @PrimaryGeneratedColumn()
  dateKey: number;

  @Column({ name: 'full_date', type: 'date' })
  fullDate: Date;

  @Column({ name: 'day_of_week', type: 'smallint' })
  dayOfWeek: number;

  @Column({ name: 'day_of_month', type: 'smallint' })
  dayOfMonth: number;

  @Column({ name: 'day_of_year', type: 'smallint' })
  dayOfYear: number;

  @Column({ name: 'week_of_year', type: 'smallint' })
  weekOfYear: number;

  @Column({ type: 'smallint' })
  month: number;

  @Column({ name: 'month_name', type: 'varchar', length: 20 })
  monthName: string;

  @Column({ type: 'smallint' })
  quarter: number;

  @Column({ type: 'int' })
  year: number;

  @Column({ name: 'is_weekend', type: 'boolean' })
  isWeekend: boolean;

  @Column({ name: 'is_holiday', type: 'boolean', default: false })
  isHoliday: boolean;

  @Column({ name: 'fiscal_year', type: 'int', nullable: true })
  fiscalYear: number | null;

  @Column({ name: 'fiscal_quarter', type: 'smallint', nullable: true })
  fiscalQuarter: number | null;
}
