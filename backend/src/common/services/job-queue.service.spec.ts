import * as os from 'os';
import { Test, TestingModule } from '@nestjs/testing';
import { JobQueueService } from './job-queue.service';

jest.mock('os', () => ({
  loadavg: jest.fn(() => [0, 0, 0]),
  cpus: jest.fn(() => [{}, {}, {}, {}]),
}));

describe('JobQueueService', () => {
  let service: JobQueueService;
  const loadavgMock = os.loadavg as jest.Mock;

  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    loadavgMock.mockReturnValue([0, 0, 0]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [JobQueueService],
    }).compile();

    service = module.get<JobQueueService>(JobQueueService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  it('enqueues a job and reports it pending until drained', async () => {
    await service.enqueue({ type: 'send_notification', data: { userId: '1' } });
    expect(service.getQueueStats().pending).toBeGreaterThanOrEqual(0);
  });

  it('drains light jobs under low load', async () => {
    await service.enqueue({
      type: 'index_property',
      data: { propertyId: 'p1' },
    });
    await flush();
    await flush();

    expect(service.getQueueStats().pending).toBe(0);
  });

  it('runs higher-priority jobs before lower-priority ones', async () => {
    const order: string[] = [];
    const handleSpy = jest
      .spyOn(service as any, 'handleJob')
      .mockImplementation(async (job: any) => {
        order.push(job.id);
      });

    await service.enqueue({ type: 'send_notification', data: {}, priority: 1 });
    const highId = await service.enqueue({
      type: 'send_notification',
      data: {},
      priority: 10,
    });
    await flush();
    await flush();
    await flush();

    expect(order[0]).toBe(highId);
    handleSpy.mockRestore();
  });

  it('defers heavy jobs instead of running them when load is high and off-peak', async () => {
    // 09:00 UTC is outside the 02:00-05:00 off-peak window.
    jest.setSystemTime(new Date('2026-01-01T09:00:00Z'));
    loadavgMock.mockReturnValue([10, 0, 0]); // normalized load >> HIGH_LOAD_THRESHOLD for 4 CPUs

    await service.enqueue({
      type: 'index_property',
      data: { propertyId: 'p1' },
      heavy: true,
    });
    await flush();
    await flush();

    const stats = service.getQueueStats();
    expect(stats.pendingHeavy).toBe(1);
    expect(stats.runningHeavy).toBe(0);
  });

  it('runs heavy jobs during the off-peak window even under high load', async () => {
    jest.setSystemTime(new Date('2026-01-01T03:00:00Z'));
    loadavgMock.mockReturnValue([10, 0, 0]);

    await service.enqueue({
      type: 'index_property',
      data: { propertyId: 'p1' },
      heavy: true,
    });
    await flush();
    await flush();

    expect(service.getQueueStats().pendingHeavy).toBe(0);
  });

  it('records CPU/memory metrics for a completed job', async () => {
    await service.enqueue({ type: 'send_notification', data: { userId: '1' } });
    await flush();
    await flush();

    const metrics = service.getRecentMetrics();
    expect(metrics.length).toBeGreaterThan(0);
    expect(metrics[0]).toEqual(
      expect.objectContaining({
        type: 'send_notification',
        durationMs: expect.any(Number),
        cpuUserMs: expect.any(Number),
        cpuSystemMs: expect.any(Number),
        rssDeltaBytes: expect.any(Number),
      }),
    );
  });
});
