import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { JwtModule } from '@nestjs/jwt';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AnalyticsRollupService } from './analytics-rollup.service';
import { Property } from '../properties/entities/property.entity';
import { PropertyInquiry } from '../inquiries/entities/property-inquiry.entity';
import { AnalyticsInquiryRollupDaily } from './entities/analytics-inquiry-rollup-daily.entity';
import { AnalyticsRollupWatermark } from './entities/analytics-rollup-watermark.entity';
import { User } from '../users/entities/user.entity';
import { Payment } from '../payments/entities/payment.entity';
import { Dispute } from '../disputes/entities/dispute.entity';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { AnalyticsEventPublisher } from './realtime/analytics-event.publisher';
import { RealtimeAnalyticsService } from './realtime/realtime-analytics.service';
import { RealtimeAnalyticsGateway } from './realtime/realtime-analytics.gateway';
import { AnomalyDetectorService } from './realtime/anomaly-detector.service';
import { RealtimeValidationService } from './realtime/realtime-validation.service';
import { RealtimeAnalyticsController } from './realtime/realtime-analytics.controller';
import { Arbiter } from '../disputes/entities/arbiter.entity';
import { Dispute } from '../disputes/entities/dispute.entity';
import { DisputeVote } from '../disputes/entities/dispute-vote.entity';
import { Payment } from '../payments/entities/payment.entity';
import { RentAgreement } from '../rent/entities/rent-contract.entity';
import { User } from '../users/entities/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Property,
      PropertyInquiry,
      AnalyticsInquiryRollupDaily,
      AnalyticsRollupWatermark,
      User,
      Payment,
      Dispute,
      Dispute,
      DisputeVote,
      RentAgreement,
      Payment,
      User,
      Arbiter,
    ]),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    ConfigModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET'),
      }),
      inject: [ConfigService],
    }),
    MonitoringModule,
  ],
  controllers: [AnalyticsController, RealtimeAnalyticsController],
  providers: [
    AnalyticsService,
    AnalyticsRollupService,
    AnalyticsEventPublisher,
    RealtimeAnalyticsService,
    RealtimeAnalyticsGateway,
    AnomalyDetectorService,
    RealtimeValidationService,
  ],
  exports: [
    AnalyticsService,
    AnalyticsRollupService,
    AnalyticsEventPublisher,
    RealtimeAnalyticsService,
  ],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, AdminAnalyticsService, AnalyticsRollupService],
  exports: [AnalyticsService, AdminAnalyticsService, AnalyticsRollupService],
})
export class AnalyticsModule {}
