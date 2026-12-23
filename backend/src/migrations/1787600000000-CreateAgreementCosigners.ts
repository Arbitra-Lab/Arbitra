import { MigrationInterface, QueryRunner } from 'typeorm';

/** Co-signers (guarantors) invited to rent agreements (#573). */
export class CreateAgreementCosigners1787600000000 implements MigrationInterface {
  name = 'CreateAgreementCosigners1787600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "agreement_cosigners" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "agreement_id" uuid NOT NULL,
        "invited_by_id" uuid NOT NULL,
        "email" character varying(255) NOT NULL,
        "name" character varying(120),
        "status" character varying(20) NOT NULL DEFAULT 'pending',
        "invite_token_hash" character varying(64) NOT NULL,
        "invite_expires_at" TIMESTAMP NOT NULL,
        "last_invited_at" TIMESTAMP,
        "viewed_at" TIMESTAMP,
        "signer_name" character varying(120),
        "signature" character varying(200),
        "signed_at" TIMESTAMP,
        "signer_ip" character varying(64),
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_agreement_cosigners_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_agreement_cosigners_agreement" FOREIGN KEY ("agreement_id")
          REFERENCES "rent_agreements" ("id") ON DELETE CASCADE
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_agreement_cosigners_agreement" ON "agreement_cosigners" ("agreement_id")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_agreement_cosigners_token" ON "agreement_cosigners" ("invite_token_hash")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "agreement_cosigners"`);
  }
}
