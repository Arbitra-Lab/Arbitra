import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { RevenueType } from './revenue-recognition-entry.entity';

/**
 * One recognized revenue slice for a single accounting period (calendar month).
 * Point-in-time entries produce exactly one line; ratable entries produce one
 * line per month covered by the term. `revenueType`/`region`/`currency` are
 * denormalized from the parent entry so monthly reports can group by period
 * without joining back to the header row.
 */
@Entity('revenue_recognition_lines')
@Index('idx_revenue_recognition_lines_period_type', [
  'periodMonth',
  'revenueType',
])
@Index('idx_revenue_recognition_lines_period_region', ['periodMonth', 'region'])
@Index(
  'uq_revenue_recognition_lines_entry_period',
  ['entryId', 'periodMonth'],
  { unique: true },
)
export class RevenueRecognitionLine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'entry_id' })
  entryId: string;

  /** First day of the recognized accounting month, e.g. 2026-03-01. */
  @Column({ name: 'period_month', type: 'date' })
  periodMonth: string;

  @Column('decimal', { precision: 12, scale: 2 })
  amount: number;

  @Column({ name: 'revenue_type', type: 'varchar', length: 20 })
  revenueType: RevenueType;

  @Column({ type: 'varchar', length: 100, default: 'unknown' })
  region: string;

  @Column({ length: 3 })
  currency: string;

  @Column({ name: 'recognized_at', type: 'timestamp' })
  recognizedAt: Date;

  @Index()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
