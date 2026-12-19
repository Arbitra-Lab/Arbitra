import { Type } from 'class-transformer';
import { IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class RevenueForecastQueryDto {
  @ApiPropertyOptional({
    description:
      'First month of the forecast window, as YYYY-MM. Defaults to the current month.',
    example: '2026-12',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/, { message: 'month must be formatted as YYYY-MM' })
  month?: string;

  @ApiPropertyOptional({
    description: 'Number of months to forecast',
    minimum: 1,
    maximum: 36,
    default: 12,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(36)
  months?: number;
}
