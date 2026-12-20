import { Entity, PrimaryColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

export enum ETLStatus {
  IDLE = 'idle',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

/**
 * ETL watermark table - tracks the last successful ETL run for each process
 * Used for incremental loading
 */
@Entity('dw_etl_watermark')
export class ETLWatermark {
  @PrimaryColumn({ name: 'process_name', type: 'varchar', length: 100 })
  processName: string;

  @Column({ name: 'last_run_at', type: 'timestamp', nullable: true })
  lastRunAt: Date | null;

  @Column({ name: 'last_success_at', type: 'timestamp', nullable: true })
  lastSuccessAt: Date | null;

  @Column({ name: 'last_watermark', type: 'timestamp', nullable: true })
  lastWatermark: Date | null;

  @Column({ name: 'next_watermark', type: 'timestamp', nullable: true })
  nextWatermark: Date | null;

  @Column({ name: 'status', type: 'enum', enum: ETLStatus, default: ETLStatus.IDLE })
  status: ETLStatus;

  @Column({ name: 'rows_processed', type: 'int', default: 0 })
  rowsProcessed: number;

  @Column({ name: 'rows_failed', type: 'int', default: 0 })
  rowsFailed: number;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ name: 'execution_time_ms', type: 'int', nullable: true })
  executionTimeMs: number | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
