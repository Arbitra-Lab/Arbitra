import { Entity, PrimaryColumn, Column, UpdateDateColumn } from 'typeorm';

/** Whether a user agreed to appear on the public referral leaderboard. */
@Entity('referral_leaderboard_opt_ins')
export class ReferralLeaderboardOptIn {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'opted_in', type: 'boolean', default: false })
  optedIn: boolean;

  @Column({
    name: 'display_name',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  displayName: string | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
