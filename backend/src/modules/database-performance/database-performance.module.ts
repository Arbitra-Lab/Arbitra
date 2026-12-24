import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabasePerformanceController } from './database-performance.controller';
import { DatabasePerformanceService } from './database-performance.service';
import { QueryPlanCacheService } from './query-plan-cache.service';

@Module({
  imports: [TypeOrmModule.forFeature([])],
  controllers: [DatabasePerformanceController],
  providers: [DatabasePerformanceService, QueryPlanCacheService],
  exports: [DatabasePerformanceService, QueryPlanCacheService],
})
export class DatabasePerformanceModule {}
