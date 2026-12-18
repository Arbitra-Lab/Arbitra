import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { UserRole } from '../../users/entities/user.entity';
import { RealtimeAnalyticsService } from './realtime-analytics.service';
import { RealtimeValidationService } from './realtime-validation.service';

/**
 * Admin-facing REST surface for the real-time pipeline. The live dashboard uses
 * the Socket.IO `/analytics` namespace for push updates; these endpoints exist
 * for polling fallbacks, health checks, and the batch-vs-realtime audit.
 */
@ApiTags('Analytics')
@Controller('analytics/realtime')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
@ApiBearerAuth('JWT-auth')
export class RealtimeAnalyticsController {
  constructor(
    private readonly realtimeService: RealtimeAnalyticsService,
    private readonly validationService: RealtimeValidationService,
  ) {}

  @Get('metrics')
  @ApiOperation({
    summary: '[Admin] Current real-time analytics snapshot',
    description:
      'Returns the live rolling-window view of signups, payments and disputes. ' +
      'Prefer the /analytics Socket.IO namespace for continuous updates; this is ' +
      'a point-in-time poll of the same data.',
  })
  getMetrics() {
    return this.realtimeService.getSnapshot();
  }

  @Get('validation')
  @ApiOperation({
    summary: '[Admin] Compare real-time metrics against the batch source of truth',
    description:
      'Reconciles in-memory real-time counters against authoritative database ' +
      'counts over the live window. A non-empty drift indicates dropped or ' +
      'double-counted stream events.',
  })
  @ApiQuery({
    name: 'tolerance',
    required: false,
    type: Number,
    description:
      'Allowed absolute difference per metric before it is flagged (default 0)',
  })
  getValidation(
    @Query('tolerance', new DefaultValuePipe(0), ParseIntPipe)
    tolerance: number,
  ) {
    return this.validationService.compare(tolerance);
  }
}
