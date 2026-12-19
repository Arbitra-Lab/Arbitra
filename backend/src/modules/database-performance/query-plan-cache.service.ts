import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createHash } from 'crypto';
import { CacheService } from '../../common/cache/cache.service';

export const QUERY_PLAN_CACHE_PREFIX = 'db:query-plan';
export const QUERY_PLAN_CACHE_TAG = 'db-schema';
export const DEFAULT_QUERY_PLAN_TTL_MS = 10 * 60 * 1000;

export interface QueryPlanCacheStats {
  hits: number;
  misses: number;
  hitRate: number;
}

/**
 * Caches query plans (EXPLAIN output) by a hash of the query text + params,
 * so identical queries skip re-planning. Invalidated as a whole whenever a
 * migration changes table structure (see invalidateOnSchemaChange).
 */
@Injectable()
export class QueryPlanCacheService {
  private hits = 0;
  private misses = 0;

  constructor(
    private readonly dataSource: DataSource,
    private readonly cacheService: CacheService,
  ) {}

  async getPlan(
    query: string,
    params: unknown[] = [],
    ttlMs: number = DEFAULT_QUERY_PLAN_TTL_MS,
  ): Promise<unknown> {
    const key = this.cacheKey(query, params);
    const cached = await this.cacheService.get<unknown>(key);
    if (cached !== null) {
      this.hits++;
      return cached;
    }

    this.misses++;
    const plan = await this.dataSource.query(
      `EXPLAIN (FORMAT JSON) ${query}`,
      params,
    );
    await this.cacheService.set(key, plan, ttlMs, [QUERY_PLAN_CACHE_TAG]);
    return plan;
  }

  /** Call after any migration/DDL that could change how queries are planned. */
  async invalidateOnSchemaChange(): Promise<void> {
    await this.cacheService.invalidateDependencies([QUERY_PLAN_CACHE_TAG]);
  }

  getStats(): QueryPlanCacheStats {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : this.hits / total,
    };
  }

  resetStats(): void {
    this.hits = 0;
    this.misses = 0;
  }

  private cacheKey(query: string, params: unknown[]): string {
    const normalized = query.trim().replace(/\s+/g, ' ');
    const hash = createHash('sha256')
      .update(JSON.stringify({ normalized, params }))
      .digest('hex');
    return `${QUERY_PLAN_CACHE_PREFIX}:${hash}`;
  }
}
