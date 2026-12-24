import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CacheService } from '../../common/cache/cache.service';
import {
  QUERY_PLAN_CACHE_TAG,
  QueryPlanCacheService,
} from './query-plan-cache.service';

describe('QueryPlanCacheService', () => {
  let service: QueryPlanCacheService;
  let mockDataSource: Partial<DataSource>;
  let mockCacheService: Partial<CacheService>;

  beforeEach(async () => {
    mockDataSource = {
      query: jest.fn(),
    };
    mockCacheService = {
      get: jest.fn(),
      set: jest.fn(),
      invalidateDependencies: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        QueryPlanCacheService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: CacheService, useValue: mockCacheService },
      ],
    }).compile();

    service = module.get<QueryPlanCacheService>(QueryPlanCacheService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('runs EXPLAIN and caches the plan on a cache miss', async () => {
    (mockCacheService.get as jest.Mock).mockResolvedValue(null);
    const plan = [{ 'QUERY PLAN': [{ Plan: { 'Node Type': 'Seq Scan' } }] }];
    (mockDataSource.query as jest.Mock).mockResolvedValue(plan);

    const result = await service.getPlan('SELECT * FROM users WHERE id = $1', [
      '1',
    ]);

    expect(result).toEqual(plan);
    expect(mockDataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('EXPLAIN (FORMAT JSON) SELECT'),
      ['1'],
    );
    expect(mockCacheService.set).toHaveBeenCalledWith(
      expect.stringContaining('db:query-plan:'),
      plan,
      expect.any(Number),
      [QUERY_PLAN_CACHE_TAG],
    );
    expect(service.getStats()).toEqual({ hits: 0, misses: 1, hitRate: 0 });
  });

  it('returns the cached plan without querying the database on a cache hit', async () => {
    const cachedPlan = [{ 'QUERY PLAN': 'cached' }];
    (mockCacheService.get as jest.Mock).mockResolvedValue(cachedPlan);

    const result = await service.getPlan('SELECT * FROM users WHERE id = $1', [
      '1',
    ]);

    expect(result).toEqual(cachedPlan);
    expect(mockDataSource.query).not.toHaveBeenCalled();
    expect(service.getStats()).toEqual({ hits: 1, misses: 0, hitRate: 1 });
  });

  it('hashes identical queries with different params to different cache keys', async () => {
    (mockCacheService.get as jest.Mock).mockResolvedValue(null);
    (mockDataSource.query as jest.Mock).mockResolvedValue([]);

    await service.getPlan('SELECT * FROM users WHERE id = $1', ['1']);
    await service.getPlan('SELECT * FROM users WHERE id = $1', ['2']);

    const [[keyA], [keyB]] = (mockCacheService.set as jest.Mock).mock.calls;
    expect(keyA).not.toEqual(keyB);
  });

  it('normalizes whitespace so equivalent queries share a cache key', async () => {
    (mockCacheService.get as jest.Mock).mockResolvedValue(null);
    (mockDataSource.query as jest.Mock).mockResolvedValue([]);

    await service.getPlan('SELECT *   FROM users WHERE id = $1', ['1']);
    await service.getPlan('SELECT * FROM users   WHERE id = $1', ['1']);

    const [[keyA], [keyB]] = (mockCacheService.set as jest.Mock).mock.calls;
    expect(keyA).toEqual(keyB);
  });

  it('invalidateOnSchemaChange clears all plans tagged with the schema dependency', async () => {
    await service.invalidateOnSchemaChange();

    expect(mockCacheService.invalidateDependencies).toHaveBeenCalledWith([
      QUERY_PLAN_CACHE_TAG,
    ]);
  });

  it('resetStats zeroes hit/miss counters', async () => {
    (mockCacheService.get as jest.Mock).mockResolvedValue({ plan: true });
    await service.getPlan('SELECT 1');

    service.resetStats();

    expect(service.getStats()).toEqual({ hits: 0, misses: 0, hitRate: 0 });
  });
});
