import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RevenueRecognitionService } from './revenue-recognition.service';
import { RevenueForecastService } from './revenue-forecast.service';

/**
 * Keeps revenue recognition from staying "ad hoc": newly captured payments are
 * recognized hourly, and the trend forecast is refreshed monthly as new
 * actuals land.
 */
@Injectable()
export class RevenueCronService {
  private readonly logger = new Logger(RevenueCronService.name);

  constructor(
    private readonly recognitionService: RevenueRecognitionService,
    private readonly forecastService: RevenueForecastService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR, { name: 'revenue-recognition-sweep' })
  async handleRecognitionSweep() {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    try {
      const result = await this.recognitionService.recognizePending();
      if (result.candidates > 0) {
        this.logger.log(
          `Revenue recognition sweep: ${result.recognized} recognized, ` +
            `${result.skipped} skipped, of ${result.candidates} candidates.`,
        );
      }
    } catch (error: any) {
      this.logger.error(`Revenue recognition sweep failed: ${error.message}`);
    }
  }

  @Cron(CronExpression.EVERY_1ST_DAY_OF_MONTH_AT_MIDNIGHT, {
    name: 'revenue-forecast-refresh',
  })
  async handleForecastRefresh() {
    if (process.env.NODE_ENV === 'test') {
      return;
    }

    try {
      const rows = await this.forecastService.generateForecast();
      this.logger.log(`Revenue forecast refreshed: ${rows.length} rows.`);
    } catch (error: any) {
      this.logger.error(`Revenue forecast refresh failed: ${error.message}`);
    }
  }
}
