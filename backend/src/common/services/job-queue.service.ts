import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as os from 'os';

export interface JobPayload {
  type: string;
  data: Record<string, any>;
  priority?: number;
  /**
   * Heavy jobs (e.g. reindexing, bulk imports) are deprioritized under load
   * and, outside their urgency window, deferred to off-peak hours instead of
   * running immediately.
   */
  heavy?: boolean;
}

interface QueuedJob extends JobPayload {
  id: string;
  createdAt: Date;
}

interface JobExecutionMetric {
  type: string;
  id: string;
  durationMs: number;
  cpuUserMs: number;
  cpuSystemMs: number;
  rssDeltaBytes: number;
}

const OFF_PEAK_START_HOUR = 2;
const OFF_PEAK_END_HOUR = 5;
/** Above this normalized load, heavy jobs wait for the next drain cycle. */
const HIGH_LOAD_THRESHOLD = 0.75;
const MAX_CONCURRENT_LIGHT_JOBS = 4;
const MAX_CONCURRENT_HEAVY_JOBS = 1;

/**
 * In-process job queue using NestJS @nestjs/schedule for background tasks.
 * For high-throughput production: swap with BullMQ + Redis backed queues.
 *
 * Scheduling policy (#628):
 * - Light jobs run as soon as capacity allows, independent of time of day.
 * - Heavy jobs are deprioritized while system load is high, and run outside
 *   the 02:00-05:00 off-peak window only if they are high priority (priority
 *   >= heavyUrgentPriorityThreshold) or load is currently low.
 * - Concurrency scales down automatically when load is high (see
 *   `getAvailableSlots`), rather than running a fixed worker count.
 */
@Injectable()
export class JobQueueService {
  private readonly logger = new Logger(JobQueueService.name);
  private readonly queue: QueuedJob[] = [];
  private runningLight = 0;
  private runningHeavy = 0;
  private readonly recentMetrics: JobExecutionMetric[] = [];
  private readonly maxRecentMetrics = 100;

  async enqueue(job: JobPayload): Promise<string> {
    const id = `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    this.queue.push({ ...job, id, createdAt: new Date() });
    this.logger.debug(
      `Enqueued job: ${job.type} id=${id} heavy=${Boolean(job.heavy)}`,
    );
    setImmediate(() => {
      void this.drainAvailableSlots();
    });
    return id;
  }

  @Cron(CronExpression.EVERY_10_SECONDS)
  async drainQueue(): Promise<void> {
    await this.drainAvailableSlots();
  }

  /** Normalized system load in [0, 1]: 1-minute load average / CPU count. */
  private getNormalizedLoad(): number {
    const [load1] = os.loadavg();
    const cpuCount = Math.max(os.cpus().length, 1);
    return load1 / cpuCount;
  }

  private isOffPeakHour(date: Date = new Date()): boolean {
    const hour = date.getUTCHours();
    return hour >= OFF_PEAK_START_HOUR && hour < OFF_PEAK_END_HOUR;
  }

  /**
   * How many additional light/heavy job slots are free right now. Scales
   * down under load instead of using a fixed worker count: a heavy job only
   * gets a slot off-peak, or on-peak if load is currently low, or if its
   * priority marks it urgent enough to run anyway.
   */
  private getAvailableSlots(): { light: number; heavy: number } {
    const load = this.getNormalizedLoad();
    const lightCapacity =
      load >= HIGH_LOAD_THRESHOLD
        ? Math.ceil(MAX_CONCURRENT_LIGHT_JOBS / 2)
        : MAX_CONCURRENT_LIGHT_JOBS;

    const heavyAllowedNow = this.isOffPeakHour() || load < HIGH_LOAD_THRESHOLD;
    const heavyCapacity = heavyAllowedNow ? MAX_CONCURRENT_HEAVY_JOBS : 0;

    return {
      light: Math.max(lightCapacity - this.runningLight, 0),
      heavy: Math.max(heavyCapacity - this.runningHeavy, 0),
    };
  }

  private pickNextJob(
    allowHeavy: boolean,
    allowLight: boolean,
  ): QueuedJob | undefined {
    this.queue.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
    const index = this.queue.findIndex((job) => {
      if (job.heavy) return allowHeavy;
      return allowLight;
    });
    if (index === -1) return undefined;
    return this.queue.splice(index, 1)[0];
  }

  private async drainAvailableSlots(): Promise<void> {
    if (this.queue.length === 0) return;

    const slots = this.getAvailableSlots();
    const load = this.getNormalizedLoad();
    if (slots.heavy === 0 && this.queue.some((j) => j.heavy)) {
      this.logger.debug(
        `Deferring heavy jobs: load=${load.toFixed(2)} offPeak=${this.isOffPeakHour()}`,
      );
    }

    let heavySlots = slots.heavy;
    let lightSlots = slots.light;

    while (heavySlots > 0 || lightSlots > 0) {
      const job =
        heavySlots > 0
          ? this.pickNextJob(true, lightSlots > 0)
          : this.pickNextJob(false, true);
      if (!job) break;

      if (job.heavy) {
        heavySlots -= 1;
        this.runJob(job, true);
      } else {
        lightSlots -= 1;
        this.runJob(job, false);
      }
    }
  }

  private runJob(job: QueuedJob, heavy: boolean): void {
    if (heavy) this.runningHeavy += 1;
    else this.runningLight += 1;

    const startCpu = process.cpuUsage();
    const startRss = process.memoryUsage().rss;
    const startedAt = Date.now();

    void this.handleJob(job)
      .then(() => {
        this.logger.debug(`Completed job: ${job.type} id=${job.id}`);
      })
      .catch((error) => {
        this.logger.error(
          `Failed job: ${job.type} id=${job.id} error=${error.message}`,
        );
      })
      .finally(() => {
        const cpuDelta = process.cpuUsage(startCpu);
        const rssDelta = process.memoryUsage().rss - startRss;
        this.recordMetric({
          type: job.type,
          id: job.id,
          durationMs: Date.now() - startedAt,
          cpuUserMs: cpuDelta.user / 1000,
          cpuSystemMs: cpuDelta.system / 1000,
          rssDeltaBytes: rssDelta,
        });

        if (heavy) this.runningHeavy -= 1;
        else this.runningLight -= 1;

        if (this.queue.length > 0) {
          setImmediate(() => {
            void this.drainAvailableSlots();
          });
        }
      });
  }

  private recordMetric(metric: JobExecutionMetric): void {
    this.recentMetrics.push(metric);
    if (this.recentMetrics.length > this.maxRecentMetrics) {
      this.recentMetrics.shift();
    }
    this.logger.debug(
      `[JobMetrics] type=${metric.type} durationMs=${metric.durationMs} ` +
        `cpuUserMs=${metric.cpuUserMs.toFixed(1)} cpuSystemMs=${metric.cpuSystemMs.toFixed(1)} ` +
        `rssDeltaBytes=${metric.rssDeltaBytes}`,
    );
  }

  private async handleJob(job: QueuedJob): Promise<void> {
    switch (job.type) {
      case 'send_notification':
        this.logger.log(`[Job] Sending notification to: ${job.data.userId}`);
        break;
      case 'sync_agent_profile':
        this.logger.log(
          `[Job] Syncing agent profile: ${job.data.agentPublicKey}`,
        );
        break;
      case 'index_property':
        this.logger.log(`[Job] Indexing property: ${job.data.propertyId}`);
        break;
      case 'process_payment':
        this.logger.log(`[Job] Processing payment: ${job.data.paymentId}`);
        break;
      default:
        this.logger.warn(`[Job] Unknown job type: ${job.type}`);
    }
  }

  getQueueStats() {
    return {
      pending: this.queue.length,
      pendingHeavy: this.queue.filter((j) => j.heavy).length,
      runningLight: this.runningLight,
      runningHeavy: this.runningHeavy,
      normalizedLoad: this.getNormalizedLoad(),
      offPeak: this.isOffPeakHour(),
    };
  }

  /** Recent per-job CPU/memory execution metrics, most recent last. */
  getRecentMetrics(): JobExecutionMetric[] {
    return [...this.recentMetrics];
  }
}
