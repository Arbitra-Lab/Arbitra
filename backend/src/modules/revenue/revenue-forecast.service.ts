import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import {
  FORECAST_AGGREGATE_KEY,
  RevenueForecastEntry,
} from './entities/revenue-forecast-entry.entity';
import { RevenueRecognitionLine } from './entities/revenue-recognition-line.entity';
import { RevenueType } from './entities/revenue-recognition-entry.entity';
import { RevenueReportService } from './revenue-report.service';
import {
  currentMonthKey,
  futureMonthKeys,
  linearTrendForecast,
  normalizeMonthInput,
} from './revenue.helpers';

const FORECAST_METHOD = 'linear_trend';
const DEFAULT_HORIZON_MONTHS = 12;
const DEFAULT_LOOKBACK_MONTHS = 12;

export interface VarianceRow {
  key: string;
  actual: number;
  forecast: number | null;
  variance: number | null;
  variancePercent: number | null;
}

export interface VarianceAnalysis {
  month: string;
  actual: number;
  forecast: number | null;
  variance: number | null;
  variancePercent: number | null;
  byType: VarianceRow[];
}

@Injectable()
export class RevenueForecastService {
  constructor(
    @InjectRepository(RevenueForecastEntry)
    private readonly forecastRepository: Repository<RevenueForecastEntry>,
    @InjectRepository(RevenueRecognitionLine)
    private readonly lineRepository: Repository<RevenueRecognitionLine>,
    private readonly reportService: RevenueReportService,
  ) {}

  /**
   * Generates a 12-month (by default) revenue forecast from the trailing
   * actuals, for the aggregate total and for each revenue type. Forecasts are
   * appended, not overwritten, so later variance analysis can see what was
   * forecast *before* a given month actually closed.
   */
  async generateForecast(
    asOf: Date = new Date(),
    horizonMonths = DEFAULT_HORIZON_MONTHS,
    lookbackMonths = DEFAULT_LOOKBACK_MONTHS,
  ): Promise<RevenueForecastEntry[]> {
    const currentMonth = currentMonthKey(asOf);
    const targetMonths = futureMonthKeys(currentMonth, horizonMonths);
    const rows: RevenueForecastEntry[] = [];

    const aggregateActuals = (
      await this.reportService.getTrailingMonthlyTotals(
        currentMonth,
        lookbackMonths,
      )
    ).map((row) => row.amount);
    rows.push(
      ...this.buildForecastRows({
        targetMonths,
        actuals: aggregateActuals,
        revenueType: FORECAST_AGGREGATE_KEY,
        region: FORECAST_AGGREGATE_KEY,
        horizonMonths,
        generatedAt: asOf,
      }),
    );

    for (const revenueType of Object.values(RevenueType)) {
      const typeActuals = (
        await this.getTrailingTypeTotals(
          revenueType,
          currentMonth,
          lookbackMonths,
        )
      ).map((row) => row.amount);
      if (typeActuals.length === 0) {
        continue;
      }
      rows.push(
        ...this.buildForecastRows({
          targetMonths,
          actuals: typeActuals,
          revenueType,
          region: FORECAST_AGGREGATE_KEY,
          horizonMonths,
          generatedAt: asOf,
        }),
      );
    }

    return this.forecastRepository.save(rows);
  }

  /** Latest forecast generated for each of the next `horizonMonths`, starting at `fromMonth` (defaults to the current month). */
  async getForecast(
    fromMonth?: string,
    horizonMonths = DEFAULT_HORIZON_MONTHS,
  ): Promise<RevenueForecastEntry[]> {
    const startMonth = fromMonth
      ? normalizeMonthInput(fromMonth)
      : currentMonthKey();
    const months = [
      startMonth,
      ...futureMonthKeys(startMonth, horizonMonths - 1),
    ];

    const rows = await this.forecastRepository.find({
      where: { forecastMonth: In(months) },
      order: { generatedAt: 'ASC' },
    });

    return this.latestPerGroup(rows);
  }

  /** Compares a month's actual recognized revenue against the forecast made for it before the month began. */
  async getVarianceAnalysis(month: string): Promise<VarianceAnalysis> {
    const periodMonth = normalizeMonthInput(month);
    const monthStart = new Date(`${periodMonth}T00:00:00.000Z`);

    const report = await this.reportService.getMonthlyReport(periodMonth);
    const actual = report.totals.reduce((sum, row) => sum + row.amount, 0);
    const forecastRow = await this.findPriorForecast(
      periodMonth,
      FORECAST_AGGREGATE_KEY,
      monthStart,
    );

    const byType: VarianceRow[] = [];
    for (const revenueType of Object.values(RevenueType)) {
      const typeActual = report.byType
        .filter((row) => row.key === revenueType)
        .reduce((sum, row) => sum + row.amount, 0);
      const typeForecastRow = await this.findPriorForecast(
        periodMonth,
        revenueType,
        monthStart,
      );
      byType.push(
        this.toVarianceRow(
          revenueType,
          typeActual,
          typeForecastRow?.forecastedAmount ?? null,
        ),
      );
    }

    const aggregate = this.toVarianceRow(
      'all',
      actual,
      forecastRow?.forecastedAmount ?? null,
    );

    return {
      month: periodMonth,
      actual: aggregate.actual,
      forecast: aggregate.forecast,
      variance: aggregate.variance,
      variancePercent: aggregate.variancePercent,
      byType,
    };
  }

  private toVarianceRow(
    key: string,
    actual: number,
    forecast: number | null,
  ): VarianceRow {
    if (forecast === null) {
      return {
        key,
        actual,
        forecast: null,
        variance: null,
        variancePercent: null,
      };
    }
    const variance = Math.round((actual - forecast) * 100) / 100;
    const variancePercent =
      forecast === 0 ? null : Math.round((variance / forecast) * 10000) / 100;
    return { key, actual, forecast, variance, variancePercent };
  }

  private async findPriorForecast(
    forecastMonth: string,
    revenueType: string,
    before: Date,
  ): Promise<RevenueForecastEntry | null> {
    return this.forecastRepository.findOne({
      where: {
        forecastMonth,
        revenueType,
        region: FORECAST_AGGREGATE_KEY,
        generatedAt: LessThan(before),
      },
      order: { generatedAt: 'DESC' },
    });
  }

  private buildForecastRows(params: {
    targetMonths: string[];
    actuals: number[];
    revenueType: string;
    region: string;
    horizonMonths: number;
    generatedAt: Date;
  }): RevenueForecastEntry[] {
    const {
      targetMonths,
      actuals,
      revenueType,
      region,
      horizonMonths,
      generatedAt,
    } = params;
    const forecastValues = linearTrendForecast(actuals, horizonMonths);

    return targetMonths.map((forecastMonth, index) =>
      this.forecastRepository.create({
        forecastMonth,
        revenueType,
        region,
        forecastedAmount: forecastValues[index],
        method: FORECAST_METHOD,
        basedOnMonths: actuals.length,
        generatedAt,
      }),
    );
  }

  private async getTrailingTypeTotals(
    revenueType: RevenueType,
    beforeMonth: string,
    count: number,
  ): Promise<Array<{ month: string; amount: number }>> {
    const periodMonth = normalizeMonthInput(beforeMonth);
    const rows = await this.lineRepository
      .createQueryBuilder('line')
      .select('line.periodMonth', 'month')
      .addSelect('SUM(line.amount)', 'amount')
      .where('line.periodMonth < :periodMonth', { periodMonth })
      .andWhere('line.revenueType = :revenueType', { revenueType })
      .groupBy('line.periodMonth')
      .orderBy('line.periodMonth', 'DESC')
      .limit(count)
      .getRawMany<{ month: string; amount: string }>();

    return rows
      .map((row) => ({ month: row.month, amount: Number(row.amount) }))
      .reverse();
  }

  private latestPerGroup(rows: RevenueForecastEntry[]): RevenueForecastEntry[] {
    const latest = new Map<string, RevenueForecastEntry>();
    for (const row of rows) {
      const key = `${row.forecastMonth}|${row.revenueType}|${row.region}`;
      latest.set(key, row);
    }
    return Array.from(latest.values()).sort((a, b) =>
      a.forecastMonth === b.forecastMonth
        ? a.revenueType.localeCompare(b.revenueType)
        : a.forecastMonth.localeCompare(b.forecastMonth),
    );
  }
}
