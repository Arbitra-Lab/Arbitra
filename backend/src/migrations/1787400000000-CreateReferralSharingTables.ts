import { MigrationInterface, QueryRunner } from 'typeorm';

/** Referral share/click tracking and leaderboard opt-in tables. */
export class CreateReferralSharingTables1787400000000 implements MigrationInterface {
  name = 'CreateReferralSharingTables1787400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "referral_share_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "referrer_id" uuid NOT NULL,
        "event_type" character varying(10) NOT NULL,
        "channel" character varying(30) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_referral_share_events_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_referral_share_events_referrer_type" ON "referral_share_events" ("referrer_id", "event_type")`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "referral_leaderboard_opt_ins" (
        "user_id" uuid NOT NULL,
        "opted_in" boolean NOT NULL DEFAULT false,
        "display_name" character varying(80),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_referral_leaderboard_opt_ins_user_id" PRIMARY KEY ("user_id")
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "referral_leaderboard_opt_ins"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_referral_share_events_referrer_type"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "referral_share_events"`);
  }
}
