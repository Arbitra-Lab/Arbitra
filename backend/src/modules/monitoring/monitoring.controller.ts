import {
  Controller,
  Get,
  Post,
  Body,
  HttpCode,
  UseGuards,
  Query,
  Param,
  Request,
  BadRequestException,
} from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { AlertService } from './alert.service';
import { CacheService } from '../../common/cache/cache.service';
import { DatabaseMonitorService } from './database-monitor.service';
import { WebhookSignatureGuard } from '../webhooks/guards/webhook-signature.guard';
import { WebhookSecret } from '../webhooks/decorators/webhook-secret.decorator';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { ServiceAuthGuard } from '../auth/guards/service-auth.guard';
import { ServiceScopeGuard } from '../auth/guards/service-scope.guard';
import { RequireServiceScope } from '../auth/decorators/require-service-scope.decorator';

@ApiTags('Monitoring')
@Controller()
export class MonitoringController {
  constructor(
    private readonly metricsService: MetricsService,
    private readonly alertService: AlertService,
    private readonly cacheService: CacheService,
    private readonly databaseMonitorService: DatabaseMonitorService,
  ) {}

  @Get('metrics')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:metrics')
  async getMetrics(): Promise<string> {
    return this.metricsService.getMetrics();
  }

  @Get('cache/stats')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:cache')
  getCacheStats() {
    return this.cacheService.getStats();
  }

  @Get('api/database/health')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:database')
  @ApiOperation({ summary: 'Get database health snapshot' })
  async getDatabaseHealth() {
    return this.databaseMonitorService.getHealthSnapshot();
  }

  @Get('api/database/history')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:database')
  @ApiOperation({ summary: 'Get database health history' })
  @ApiQuery({ name: 'count', required: false, example: 10 })
  async getDatabaseHistory(@Query('count') count?: string) {
    const limit = count ? parseInt(count, 10) : 10;
    return this.databaseMonitorService.getHistory(limit);
  }

  @Get('api/database/pool')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:database')
  @ApiOperation({ summary: 'Get database connection pool metrics' })
  async getDatabasePoolMetrics() {
    return this.databaseMonitorService.getPoolMetrics();
  }

  @Get('api/database/size')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:database')
  @ApiOperation({ summary: 'Get database size metrics' })
  async getDatabaseSizeMetrics() {
    return this.databaseMonitorService.getSizeMetrics();
  }

  @Get('api/database/queries')
  @UseGuards(ServiceAuthGuard, ServiceScopeGuard)
  @RequireServiceScope('monitoring:database')
  @ApiOperation({ summary: 'Get database query performance metrics' })
  async getDatabaseQueryMetrics() {
    return this.databaseMonitorService.getQueryMetrics();
  }

  @Post('api/alerts/webhook')
  @HttpCode(200)
  @UseGuards(WebhookSignatureGuard)
  @WebhookSecret('ALERT_WEBHOOK_SECRET')
  async handleAlert(@Body() alert: any) {
    await this.alertService.handleAlert(alert);
    return { status: 'received' };
  }

  @Get('api/alerts/active')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'List currently firing alerts and their acknowledgment/escalation state',
  })
  getActiveAlerts() {
    return this.alertService.getActiveAlerts();
  }

  @Post('api/alerts/:fingerprint/acknowledge')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({
    summary:
      'Acknowledge a firing alert, deferring its next escalation tier (#653)',
  })
  acknowledgeAlert(@Param('fingerprint') fingerprint: string, @Request() req) {
    const by = req.user?.email ?? req.user?.id;
    if (!by) {
      throw new BadRequestException('Could not determine acknowledging user');
    }
    const acknowledged = this.alertService.acknowledge(fingerprint, by);
    return { acknowledged };
  }
}
