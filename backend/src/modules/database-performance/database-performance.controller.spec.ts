import { Test, TestingModule } from '@nestjs/testing';
import { DatabasePerformanceController } from './database-performance.controller';
import { DatabasePerformanceService } from './database-performance.service';
import { QueryPlanCacheService } from './query-plan-cache.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';

describe('DatabasePerformanceController', () => {
  let controller: DatabasePerformanceController;
  let service: DatabasePerformanceService;
  let queryPlanCacheService: QueryPlanCacheService;

  beforeEach(async () => {
    const mockService = {
      getPerformanceReport: jest
        .fn()
        .mockResolvedValue({ generatedAt: '2023-01-01' }),
      getSlowQueries: jest.fn().mockResolvedValue([]),
      getIndexUsage: jest.fn().mockResolvedValue([]),
      getIndexRecommendations: jest
        .fn()
        .mockResolvedValue({ recommendations: [] }),
      getUnusedIndexes: jest.fn().mockResolvedValue([]),
      getDuplicateIndexCandidates: jest.fn().mockResolvedValue([]),
      runNightlyIndexOptimization: jest
        .fn()
        .mockResolvedValue({ analyzedQueries: 0 }),
      getLastOptimizationReport: jest.fn().mockResolvedValue(null),
    };

    const mockQueryPlanCacheService = {
      getStats: jest.fn().mockReturnValue({ hits: 0, misses: 0, hitRate: 0 }),
      invalidateOnSchemaChange: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DatabasePerformanceController],
      providers: [
        {
          provide: DatabasePerformanceService,
          useValue: mockService,
        },
        {
          provide: QueryPlanCacheService,
          useValue: mockQueryPlanCacheService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<DatabasePerformanceController>(
      DatabasePerformanceController,
    );
    service = module.get<DatabasePerformanceService>(
      DatabasePerformanceService,
    );
    queryPlanCacheService = module.get<QueryPlanCacheService>(
      QueryPlanCacheService,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should return performance report', async () => {
    const result = await controller.getPerformanceReport();
    expect(result).toEqual({ generatedAt: '2023-01-01' });
    expect(service.getPerformanceReport).toHaveBeenCalled();
  });

  it('should return slow queries', async () => {
    const result = await controller.getSlowQueries();
    expect(result).toEqual([]);
    expect(service.getSlowQueries).toHaveBeenCalledWith(100);
  });

  it('should run nightly optimization', async () => {
    await controller.runNightlyOptimization();
    expect(service.runNightlyIndexOptimization).toHaveBeenCalled();
  });

  it('should return query plan cache stats', () => {
    const result = controller.getQueryPlanCacheStats();
    expect(result).toEqual({ hits: 0, misses: 0, hitRate: 0 });
    expect(queryPlanCacheService.getStats).toHaveBeenCalled();
  });

  it('should invalidate the query plan cache', async () => {
    const result = await controller.invalidateQueryPlanCache();
    expect(result).toEqual({ invalidated: true });
    expect(queryPlanCacheService.invalidateOnSchemaChange).toHaveBeenCalled();
  });
});
