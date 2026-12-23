import { MigrationInterface, QueryRunner } from 'typeorm';

/** Support chat log and escalation tickets for the AI support widget (#570). */
export class CreateSupportChatTables1787500000000 implements MigrationInterface {
  name = 'CreateSupportChatTables1787500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "support_chat_messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "session_id" character varying(64) NOT NULL,
        "user_id" uuid,
        "role" character varying(20) NOT NULL,
        "content" text NOT NULL,
        "source" character varying(30),
        "topic" character varying(64),
        "confidence" double precision,
        "suggested_escalation" boolean NOT NULL DEFAULT false,
        "helpful" boolean,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_support_chat_messages_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_support_chat_messages_session" ON "support_chat_messages" ("session_id")`,
    );

    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "support_tickets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "session_id" character varying(64) NOT NULL,
        "user_id" uuid,
        "email" character varying(255),
        "question" text NOT NULL,
        "page_url" character varying(255),
        "status" character varying(20) NOT NULL DEFAULT 'open',
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_support_tickets_id" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_support_tickets_session" ON "support_tickets" ("session_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "support_tickets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "support_chat_messages"`);
  }
}
