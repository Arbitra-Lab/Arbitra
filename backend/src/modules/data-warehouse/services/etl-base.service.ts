import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ETLWatermark, ETLStatus } from '../entities/etl-watermark.entity';

export interface ETLResult {
  success: boolean;
  rowsProcessed: number;
  rowsFailed: number;
  executionTimeMs: number;
  errorMessage?: string;
}

/**
 * Base class for all ETL processes
 * Provides common functionality for watermark management and error handling
 */
@Injectable()
export abstract class ETLBaseService {
  protected abstract readonly logger: Logger;
  protected abstract readonly processName: string;

  constructor(
    @InjectRepository(ETLWatermark)
    protected readonly watermarkRepository: Repository<ETLWatermark>,
  ) {}

  /**
   * Get the last successful watermark for this ETL process
   */
  protected async getLastWatermark(): Promise<Date | null> {
    const watermark = await this.watermarkRepository.findOne({
      where: { processName: this.processName },
    });

    return watermark?.lastWatermark || null;
  }

  /**
   * Update the watermark after successful ETL run
   */
  protected async updateWatermark(
    newWatermark: Date,
    result: ETLResult,
  ): Promise<void> {
    const watermark = await this.watermarkRepository.findOne({
      where: { processName: this.processName },
    });

    if (watermark) {
      watermark.lastRunAt = new Date();
      watermark.lastWatermark = newWatermark;
      watermark.nextWatermark = this.calculateNextWatermark(newWatermark);
      watermark.status = result.success ? ETLStatus.COMPLETED : ETLStatus.FAILED;
      watermark.rowsProcessed = result.rowsProcessed;
      watermark.rowsFailed = result.rowsFailed;
      watermark.executionTimeMs = result.executionTimeMs;
      watermark.errorMessage = result.errorMessage || null;

      if (result.success) {
        watermark.lastSuccessAt = new Date();
      }

      await this.watermarkRepository.save(watermark);
    } else {
      await this.watermarkRepository.save({
        processName: this.processName,
        lastRunAt: new Date(),
        lastSuccessAt: result.success ? new Date() : null,
        lastWatermark: newWatermark,
        nextWatermark: this.calculateNextWatermark(newWatermark),
        status: result.success ? ETLStatus.COMPLETED : ETLStatus.FAILED,
        rowsProcessed: result.rowsProcessed,
        rowsFailed: result.rowsFailed,
        executionTimeMs: result.executionTimeMs,
        errorMessage: result.errorMessage || null,
      });
    }
  }

  /**
   * Mark ETL process as running
   */
  protected async markAsRunning(): Promise<void> {
    const watermark = await this.watermarkRepository.findOne({
      where: { processName: this.processName },
    });

    if (watermark) {
      watermark.status = ETLStatus.RUNNING;
      watermark.lastRunAt = new Date();
      await this.watermarkRepository.save(watermark);
    } else {
      await this.watermarkRepository.save({
        processName: this.processName,
        status: ETLStatus.RUNNING,
        lastRunAt: new Date(),
      });
    }
  }

  /**
   * Check if ETL process is currently running
   */
  protected async isRunning(): Promise<boolean> {
    const watermark = await this.watermarkRepository.findOne({
      where: { processName: this.processName },
    });

    return watermark?.status === ETLStatus.RUNNING;
  }

  /**
   * Calculate next watermark based on current one
   * Override in subclasses for different intervals
   */
  protected calculateNextWatermark(current: Date): Date {
    const next = new Date(current);
    next.setHours(next.getHours() + 1); // Default: hourly
    return next;
  }

  /**
   * Execute the ETL process with watermark management
   */
  async execute(): Promise<ETLResult> {
    const startTime = Date.now();

    // Check if already running
    if (await this.isRunning()) {
      this.logger.warn(
        `ETL process ${this.processName} is already running. Skipping...`,
      );
      return {
        success: false,
        rowsProcessed: 0,
        rowsFailed: 0,
        executionTimeMs: 0,
        errorMessage: 'Process already running',
      };
    }

    try {
      await this.markAsRunning();

      const lastWatermark = await this.getLastWatermark();
      const currentWatermark = new Date();

      this.logger.log(
        `Starting ETL process ${this.processName} from ${lastWatermark?.toISOString() || 'beginning'} to ${currentWatermark.toISOString()}`,
      );

      // Execute the actual ETL logic
      const result = await this.runETL(lastWatermark, currentWatermark);

      const executionTimeMs = Date.now() - startTime;
      result.executionTimeMs = executionTimeMs;

      // Update watermark
      await this.updateWatermark(currentWatermark, result);

      this.logger.log(
        `ETL process ${this.processName} completed: ${result.rowsProcessed} rows processed, ${result.rowsFailed} failed in ${executionTimeMs}ms`,
      );

      return result;
    } catch (error) {
      const executionTimeMs = Date.now() - startTime;
      const errorMessage = error instanceof Error ? error.message : String(error);

      this.logger.error(
        `ETL process ${this.processName} failed: ${errorMessage}`,
        error instanceof Error ? error.stack : undefined,
      );

      const result: ETLResult = {
        success: false,
        rowsProcessed: 0,
        rowsFailed: 0,
        executionTimeMs,
        errorMessage,
      };

      await this.updateWatermark(new Date(), result);

      return result;
    }
  }

  /**
   * Abstract method to be implemented by subclasses
   * Contains the actual ETL logic
   */
  protected abstract runETL(
    lastWatermark: Date | null,
    currentWatermark: Date,
  ): Promise<ETLResult>;
}
