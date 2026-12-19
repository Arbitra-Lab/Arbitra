import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';

export class RevenueMonthQueryDto {
  @ApiPropertyOptional({
    description:
      'Month to report on, as YYYY-MM. Defaults to the current month.',
    example: '2026-11',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'month must be formatted as YYYY-MM' })
  month?: string;
}
