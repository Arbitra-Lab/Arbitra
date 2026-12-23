import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export enum ReferralShareEventType {
  SHARE = 'share',
  CLICK = 'click',
}

export enum ReferralShareChannel {
  LINK = 'link',
  QR = 'qr',
  NATIVE = 'native',
  EMAIL = 'email',
  X = 'x',
  FACEBOOK = 'facebook',
  LINKEDIN = 'linkedin',
  WHATSAPP = 'whatsapp',
  TELEGRAM = 'telegram',
}

/**
 * One share or click of a referrer's link. Shares are recorded when the
 * referrer uses a share button; clicks when someone opens the shared link.
 */
@Entity('referral_share_events')
@Index('IDX_referral_share_events_referrer_type', ['referrerId', 'eventType'])
export class ReferralShareEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'referrer_id', type: 'uuid' })
  referrerId: string;

  @Column({ name: 'event_type', type: 'varchar', length: 10 })
  eventType: ReferralShareEventType;

  @Column({ type: 'varchar', length: 30 })
  channel: ReferralShareChannel;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
