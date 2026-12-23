import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReferralService } from './referral.service';
import { ReferralController } from './referral.controller';
import { ReferralSharingService } from './referral-sharing.service';
import { ReferralSharingController } from './referral-sharing.controller';
import { Referral } from './entities/referral.entity';
import { ReferralShareEvent } from './entities/referral-share-event.entity';
import { ReferralLeaderboardOptIn } from './entities/referral-leaderboard-opt-in.entity';
import { User } from '../users/entities/user.entity';
import { StellarModule } from '../stellar/stellar.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Referral,
      ReferralShareEvent,
      ReferralLeaderboardOptIn,
      User,
    ]),
    StellarModule,
  ],
  providers: [ReferralService, ReferralSharingService],
  controllers: [ReferralController, ReferralSharingController],
  exports: [ReferralService],
})
export class ReferralModule {}
