import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialAiSessions1796342400000 implements MigrationInterface {
  name = 'InitialAiSessions1796342400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "ai_sessions" (
        "id" uuid PRIMARY KEY,
        "workspaceId" uuid NOT NULL,
        "title" varchar(200) NOT NULL,
        "createdBy" varchar(200) NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        "lastActivityAt" timestamptz NOT NULL DEFAULT now(),
        "version" integer NOT NULL DEFAULT 1,
        CONSTRAINT "CHK_ai_sessions_title" CHECK ("title" ~ '[^[:space:]]'),
        CONSTRAINT "CHK_ai_sessions_creator" CHECK (length("createdBy") > 0),
        CONSTRAINT "CHK_ai_sessions_version" CHECK ("version" >= 1)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_ai_sessions_workspace_activity"
      ON "ai_sessions" ("workspaceId", "lastActivityAt" DESC, "id" DESC)
    `);
    await queryRunner.query(`
      CREATE TABLE "ai_runs" (
        "id" uuid PRIMARY KEY,
        "sessionId" uuid NOT NULL,
        "requestedBy" varchar(200) NOT NULL,
        "promptMessageId" varchar(200) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'running',
        "targetNoteId" uuid,
        "leaseExpiresAt" timestamptz NOT NULL,
        "revision" integer NOT NULL DEFAULT 1,
        "startedAt" timestamptz NOT NULL DEFAULT now(),
        "finishedAt" timestamptz,
        "errorCode" varchar(100),
        CONSTRAINT "FK_ai_runs_session" FOREIGN KEY ("sessionId")
          REFERENCES "ai_sessions" ("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_ai_runs_session_id" UNIQUE ("sessionId", "id"),
        CONSTRAINT "UQ_ai_runs_prompt" UNIQUE ("sessionId", "promptMessageId"),
        CONSTRAINT "CHK_ai_runs_status" CHECK ("status" IN ('running', 'awaiting-client', 'completed', 'cancelled', 'failed', 'interrupted')),
        CONSTRAINT "CHK_ai_runs_owner" CHECK (length("requestedBy") > 0),
        CONSTRAINT "CHK_ai_runs_prompt" CHECK (length("promptMessageId") > 0),
        CONSTRAINT "CHK_ai_runs_revision" CHECK ("revision" >= 1),
        CONSTRAINT "CHK_ai_runs_finished" CHECK (
          ("status" IN ('running', 'awaiting-client') AND "finishedAt" IS NULL)
          OR ("status" IN ('completed', 'cancelled', 'failed', 'interrupted') AND "finishedAt" IS NOT NULL)
        ),
        CONSTRAINT "CHK_ai_runs_times" CHECK (
          ("finishedAt" IS NULL OR "finishedAt" >= "startedAt")
          AND "leaseExpiresAt" >= "startedAt"
        )
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_ai_runs_active" ON "ai_runs" ("sessionId")
      WHERE "status" IN ('running', 'awaiting-client')
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_ai_runs_active_lease" ON "ai_runs" ("leaseExpiresAt")
      WHERE "status" IN ('running', 'awaiting-client')
    `);
    await queryRunner.query(`
      CREATE TABLE "ai_messages" (
        "id" uuid PRIMARY KEY,
        "sessionId" uuid NOT NULL,
        "messageId" varchar(200) NOT NULL,
        "sequence" bigint NOT NULL,
        "role" varchar(20) NOT NULL,
        "authorId" varchar(200),
        "parts" jsonb NOT NULL,
        "schemaVersion" integer NOT NULL DEFAULT 1,
        "runId" uuid NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_ai_messages_session" FOREIGN KEY ("sessionId")
          REFERENCES "ai_sessions" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ai_messages_run" FOREIGN KEY ("sessionId", "runId")
          REFERENCES "ai_runs" ("sessionId", "id") ON DELETE CASCADE,
        CONSTRAINT "UQ_ai_messages_sequence" UNIQUE ("sessionId", "sequence"),
        CONSTRAINT "UQ_ai_messages_message_id" UNIQUE ("sessionId", "messageId"),
        CONSTRAINT "CHK_ai_messages_message_id" CHECK (length("messageId") > 0),
        CONSTRAINT "CHK_ai_messages_sequence" CHECK ("sequence" BETWEEN 1 AND 9007199254740991),
        CONSTRAINT "CHK_ai_messages_author" CHECK (
          ("role" = 'user' AND "authorId" IS NOT NULL AND length("authorId") > 0)
          OR ("role" = 'assistant' AND "authorId" IS NULL)
        ),
        CONSTRAINT "CHK_ai_messages_parts" CHECK (jsonb_typeof("parts") = 'array'),
        CONSTRAINT "CHK_ai_messages_schema" CHECK ("schemaVersion" = 1)
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "ai_messages"');
    await queryRunner.query('DROP TABLE "ai_runs"');
    await queryRunner.query('DROP TABLE "ai_sessions"');
  }
}
