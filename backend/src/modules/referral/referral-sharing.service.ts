import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Referral, ReferralStatus } from './entities/referral.entity';
import {
  ReferralShareChannel,
  ReferralShareEvent,
  ReferralShareEventType,
} from './entities/referral-share-event.entity';
import { ReferralLeaderboardOptIn } from './entities/referral-leaderboard-opt-in.entity';
import { User } from '../users/entities/user.entity';

export interface ReferralChannelAnalytics {
  channel: ReferralShareChannel;
  shares: number;
  clicks: number;
  clickThroughRate: number;
}

export interface ReferralShareAnalytics {
  shares: number;
  clicks: number;
  signups: number;
  clickThroughRate: number;
  conversionRate: number;
  byChannel: ReferralChannelAnalytics[];
}

export interface ReferralLeaderboardEntry {
  rank: number;
  displayName: string;
  completedReferrals: number;
  totalEarnings: number;
  isCurrentUser: boolean;
}

export interface ReferralLeaderboard {
  optedIn: boolean;
  displayName: string | null;
  entries: ReferralLeaderboardEntry[];
}

/** Rate as a percentage with one decimal; 0 when there is no base. */
function rate(part: number, whole: number): number {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

/** Share tracking, click-through analytics and the opt-in leaderboard. */
@Injectable()
export class ReferralSharingService {
  private readonly logger = new Logger(ReferralSharingService.name);

  constructor(
    @InjectRepository(ReferralShareEvent)
    private readonly shareEventRepository: Repository<ReferralShareEvent>,
    @InjectRepository(ReferralLeaderboardOptIn)
    private readonly optInRepository: Repository<ReferralLeaderboardOptIn>,
    @InjectRepository(Referral)
    private readonly referralRepository: Repository<Referral>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /** Records that the referrer shared their link through a channel. */
  async recordShare(
    referrerId: string,
    channel: ReferralShareChannel,
  ): Promise<void> {
    await this.shareEventRepository.save(
      this.shareEventRepository.create({
        referrerId,
        channel,
        eventType: ReferralShareEventType.SHARE,
      }),
    );
  }

  /**
   * Records that someone opened a referral link. Unknown codes are ignored
   * so the public endpoint does not reveal which codes exist.
   */
  async recordClick(
    code: string,
    channel: ReferralShareChannel = ReferralShareChannel.LINK,
  ): Promise<void> {
    const referrer = await this.userRepository.findOne({
      where: { referralCode: code.toUpperCase() },
      select: ['id'],
    });
    if (!referrer) {
      this.logger.debug(`Click for unknown referral code ${code}`);
      return;
    }

    await this.shareEventRepository.save(
      this.shareEventRepository.create({
        referrerId: referrer.id,
        channel,
        eventType: ReferralShareEventType.CLICK,
      }),
    );
  }

  /** Shares, clicks and signups for a referrer, overall and per channel. */
  async getAnalytics(referrerId: string): Promise<ReferralShareAnalytics> {
    const rows = await this.shareEventRepository
      .createQueryBuilder('event')
      .select('event.channel', 'channel')
      .addSelect('event.eventType', 'eventType')
      .addSelect('COUNT(*)', 'count')
      .where('event.referrerId = :referrerId', { referrerId })
      .groupBy('event.channel')
      .addGroupBy('event.eventType')
      .getRawMany<{ channel: string; eventType: string; count: string }>();

    const perChannel = new Map<string, { shares: number; clicks: number }>();
    for (const row of rows) {
      const entry = perChannel.get(row.channel) ?? { shares: 0, clicks: 0 };
      if (row.eventType === ReferralShareEventType.SHARE) {
        entry.shares += Number(row.count) || 0;
      } else if (row.eventType === ReferralShareEventType.CLICK) {
        entry.clicks += Number(row.count) || 0;
      }
      perChannel.set(row.channel, entry);
    }

    let shares = 0;
    let clicks = 0;
    const byChannel: ReferralChannelAnalytics[] = [];
    for (const [channel, counts] of perChannel) {
      shares += counts.shares;
      clicks += counts.clicks;
      byChannel.push({
        channel: channel as ReferralShareChannel,
        shares: counts.shares,
        clicks: counts.clicks,
        clickThroughRate: rate(counts.clicks, counts.shares),
      });
    }
    byChannel.sort((a, b) => b.clicks - a.clicks || b.shares - a.shares);

    const signups = await this.referralRepository.count({
      where: { referrerId },
    });

    return {
      shares,
      clicks,
      signups,
      clickThroughRate: rate(clicks, shares),
      conversionRate: rate(signups, clicks),
      byChannel,
    };
  }

  /** Top referrers who opted in, ranked by earnings then completions. */
  async getLeaderboard(
    currentUserId: string,
    limit = 10,
  ): Promise<ReferralLeaderboard> {
    const own = await this.optInRepository.findOne({
      where: { userId: currentUserId },
    });

    const optIns = await this.optInRepository.find({
      where: { optedIn: true },
    });
    if (optIns.length === 0) {
      return {
        optedIn: own?.optedIn ?? false,
        displayName: own?.displayName ?? null,
        entries: [],
      };
    }

    const userIds = optIns.map((o) => o.userId);
    const totals = await this.referralRepository
      .createQueryBuilder('referral')
      .select('referral.referrerId', 'referrerId')
      .addSelect('COUNT(*)', 'completed')
      .addSelect('COALESCE(SUM(referral.rewardAmount), 0)', 'earnings')
      .where('referral.referrerId IN (:...userIds)', { userIds })
      .andWhere('referral.status IN (:...statuses)', {
        statuses: [ReferralStatus.COMPLETED, ReferralStatus.REWARDED],
      })
      .groupBy('referral.referrerId')
      .getRawMany<{
        referrerId: string;
        completed: string;
        earnings: string;
      }>();

    const ranked = totals
      .map((row) => ({
        referrerId: row.referrerId,
        completed: Number(row.completed) || 0,
        earnings: Number(row.earnings) || 0,
      }))
      .filter((row) => row.completed > 0)
      .sort((a, b) => b.earnings - a.earnings || b.completed - a.completed)
      .slice(0, limit);

    const users = ranked.length
      ? await this.userRepository.find({
          where: { id: In(ranked.map((r) => r.referrerId)) },
          select: ['id', 'firstName', 'lastName'],
        })
      : [];
    const usersById = new Map(users.map((u) => [u.id, u]));
    const optInsById = new Map(optIns.map((o) => [o.userId, o]));

    return {
      optedIn: own?.optedIn ?? false,
      displayName: own?.displayName ?? null,
      entries: ranked.map((row, index) => ({
        rank: index + 1,
        displayName: this.publicName(
          optInsById.get(row.referrerId)?.displayName ?? null,
          usersById.get(row.referrerId),
        ),
        completedReferrals: row.completed,
        totalEarnings: row.earnings,
        isCurrentUser: row.referrerId === currentUserId,
      })),
    };
  }

  /** Joins or leaves the leaderboard. */
  async setLeaderboardOptIn(
    userId: string,
    optedIn: boolean,
    displayName?: string,
  ): Promise<{ optedIn: boolean; displayName: string | null }> {
    const existing = await this.optInRepository.findOne({ where: { userId } });
    const trimmed = displayName?.trim();
    const record = this.optInRepository.create({
      userId,
      optedIn,
      displayName:
        trimmed !== undefined
          ? trimmed || null
          : (existing?.displayName ?? null),
    });
    const saved = await this.optInRepository.save(record);
    return { optedIn: saved.optedIn, displayName: saved.displayName };
  }

  /** A chosen display name, or first name plus last initial. */
  private publicName(chosen: string | null, user?: User): string {
    if (chosen) return chosen;
    if (!user) return 'Anonymous';
    const initial = user.lastName ? ` ${user.lastName.charAt(0)}.` : '';
    return `${user.firstName ?? 'Member'}${initial}`;
  }
}
