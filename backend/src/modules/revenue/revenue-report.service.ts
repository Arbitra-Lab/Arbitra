import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RevenueRecognitionLine } from './entities/revenue-recognition-line.entity';
import { normalizeMonthInput } from './revenue.helpers';

export interface RevenueBreakdownRow {
  key: string;
  currency: string;
  amount: number;
}

export interface RevenueMonthlyReport {
  month: string;
  totals: RevenueBreakdownRow[];
  byType: RevenueBreakdownRow[];
  byRegion: RevenueBreakdownRow[];
}

interface GroupSumRow {
  key: string;
  currency: string;
  amount: string;
}

@Injectable()
export class RevenueReportService {
  constructor(
    @InjectRepository(RevenueRecognitionLine)
    private readonly lineRepository: Repository<RevenueRecognitionLine>,
  ) {}

  /** Monthly recognized-revenue report broken down by type and by region. */
  async getMonthlyReport(month: string): Promise<RevenueMonthlyReport> {
    const periodMonth = normalizeMonthInput(month);

    const [totals, byType, byRegion] = await Promise.all([
      this.groupBy(periodMonth, "'all'"),
      this.groupBy(periodMonth, 'line.revenueType'),
      this.groupBy(periodMonth, 'line.region'),
    ]);

    return {
      month: periodMonth,
      totals: this.toAmounts(totals),
      byType: this.toAmounts(byType),
      byRegion: this.toAmounts(byRegion),
    };
  }

  /** Total recognized revenue for a month, across all types/regions/currencies. */
  async getActualTotal(month: string): Promise<number> {
    const report = await this.getMonthlyReport(month);
    return report.totals.reduce((sum, row) => sum + row.amount, 0);
  }

  /** Actual recognized monthly totals (all types/regions) for the last `count` months ending at `beforeMonth` (exclusive). */
  async getTrailingMonthlyTotals(
    beforeMonth: string,
    count: number,
  ): Promise<Array<{ month: string; amount: number }>> {
    const periodMonth = normalizeMonthInput(beforeMonth);
    const rows = await this.lineRepository
      .createQueryBuilder('line')
      .select('line.periodMonth', 'month')
      .addSelect('SUM(line.amount)', 'amount')
      .where('line.periodMonth < :periodMonth', { periodMonth })
      .groupBy('line.periodMonth')
      .orderBy('line.periodMonth', 'DESC')
      .limit(count)
      .getRawMany<{ month: string; amount: string }>();

    return rows
      .map((row) => ({ month: row.month, amount: Number(row.amount) }))
      .reverse();
  }

  private async groupBy(
    periodMonth: string,
    groupExpression: string,
  ): Promise<GroupSumRow[]> {
    return this.lineRepository
      .createQueryBuilder('line')
      .select(groupExpression, 'key')
      .addSelect('line.currency', 'currency')
      .addSelect('SUM(line.amount)', 'amount')
      .where('line.periodMonth = :periodMonth', { periodMonth })
      .groupBy(groupExpression)
      .addGroupBy('line.currency')
      .getRawMany<GroupSumRow>();
  }

  private toAmounts(rows: GroupSumRow[]): RevenueBreakdownRow[] {
    return rows.map((row) => ({
      key: row.key,
      currency: row.currency,
      amount: Number(row.amount),
    }));
  }
}
