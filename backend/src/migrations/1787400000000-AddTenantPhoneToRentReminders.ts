import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phone number column for SMS rent reminders (#575). */
export class AddTenantPhoneToRentReminders1787400000000 implements MigrationInterface {
  name = 'AddTenantPhoneToRentReminders1787400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('rent_reminders'))) return;
    await queryRunner.query(
      `ALTER TABLE "rent_reminders" ADD COLUMN IF NOT EXISTS "tenant_phone" varchar(32)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasTable('rent_reminders'))) return;
    await queryRunner.query(
      `ALTER TABLE "rent_reminders" DROP COLUMN IF EXISTS "tenant_phone"`,
    );
  }
}
