import { Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { RevenueRecognitionService } from './revenue-recognition.service';
import { RevenueReportService } from './revenue-report.service';
import { RevenueForecastService } from './revenue-forecast.service';
import { RevenueMonthQueryDto } from './dto/revenue-month-query.dto';
import { RevenueForecastQueryDto } from './dto/revenue-forecast-query.dto';
import { currentMonthKey } from './revenue.helpers';

@ApiTags('Revenue')
@Controller('revenue')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@ApiBearerAuth('JWT-auth')
export class RevenueController {
  constructor(
    private readonly recognitionService: RevenueRecognitionService,
    private readonly reportService: RevenueReportService,
    private readonly forecastService: RevenueForecastService,
  ) {}

  @Post('recognize')
  @ApiOperation({
    summary: '[Admin] Recognize revenue for newly captured payments',
    description:
      'Finds fee-revenue ledger captures that have not yet been recognized and recognizes each ' +
      'one, either at the point of service delivery or ratably over its term. Safe to call repeatedly.',
  })
  async recognizePending() {
    return this.recognitionService.recognizePending();
  }

  @Get('report/monthly')
  @ApiOperation({
    summary: '[Admin] Monthly recognized-revenue report by type and region',
  })
  @ApiQuery({ name: 'month', required: false, type: String })
  async getMonthlyReport(@Query() query: RevenueMonthQueryDto) {
    return this.reportService.getMonthlyReport(
      query.month ?? currentMonthKey(),
    );
  }

  @Get('forecast')
  @ApiOperation({
    summary: '[Admin] Revenue forecast for the next N months, based on trend',
  })
  @ApiQuery({ name: 'month', required: false, type: String })
  @ApiQuery({ name: 'months', required: false, type: Number })
  async getForecast(@Query() query: RevenueForecastQueryDto) {
    return this.forecastService.getForecast(query.month, query.months ?? 12);
  }

  @Post('forecast/generate')
  @ApiOperation({
    summary: '[Admin] Regenerate the revenue forecast from trailing actuals',
  })
  @ApiQuery({ name: 'months', required: false, type: Number })
  async generateForecast(@Query() query: RevenueForecastQueryDto) {
    return this.forecastService.generateForecast(
      new Date(),
      query.months ?? 12,
    );
  }

  @Get('variance')
  @ApiOperation({
    summary:
      '[Admin] Variance analysis: actual recognized revenue vs. forecast',
  })
  @ApiQuery({ name: 'month', required: false, type: String })
  async getVariance(@Query() query: RevenueMonthQueryDto) {
    return this.forecastService.getVarianceAnalysis(
      query.month ?? currentMonthKey(),
    );
  }
}
