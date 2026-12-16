import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AwaitingApproval1797292800000 implements MigrationInterface {
  name = 'AwaitingApproval1797292800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ai_runs" DROP CONSTRAINT "CHK_ai_runs_status",
        DROP CONSTRAINT "CHK_ai_runs_finished";
      ALTER TABLE "ai_runs" ADD CONSTRAINT "CHK_ai_runs_status"
        CHECK ("status" IN ('running', 'awaiting-client', 'awaiting-approval', 'completed', 'cancelled', 'failed', 'interrupted')),
        ADD CONSTRAINT "CHK_ai_runs_finished" CHECK (
          ("status" IN ('running', 'awaiting-client', 'awaiting-approval') AND "finishedAt" IS NULL)
          OR ("status" IN ('completed', 'cancelled', 'failed', 'interrupted') AND "finishedAt" IS NOT NULL));
      DROP INDEX "UQ_ai_runs_active";
      DROP INDEX "IDX_ai_runs_active_lease";
      CREATE UNIQUE INDEX "UQ_ai_runs_active" ON "ai_runs" ("sessionId")
        WHERE "status" IN ('running', 'awaiting-client', 'awaiting-approval');
      CREATE INDEX "IDX_ai_runs_active_lease" ON "ai_runs" ("leaseExpiresAt")
        WHERE "status" IN ('running', 'awaiting-client', 'awaiting-approval');
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Rollback must refuse live approval waits rather than silently terminating them.
    await queryRunner.query(`
      ALTER TABLE "ai_runs" DROP CONSTRAINT "CHK_ai_runs_status",
        DROP CONSTRAINT "CHK_ai_runs_finished";
      ALTER TABLE "ai_runs" ADD CONSTRAINT "CHK_ai_runs_status"
        CHECK ("status" IN ('running', 'awaiting-client', 'completed', 'cancelled', 'failed', 'interrupted')),
        ADD CONSTRAINT "CHK_ai_runs_finished" CHECK (
          ("status" IN ('running', 'awaiting-client') AND "finishedAt" IS NULL)
          OR ("status" IN ('completed', 'cancelled', 'failed', 'interrupted') AND "finishedAt" IS NOT NULL));
      DROP INDEX "UQ_ai_runs_active";
      DROP INDEX "IDX_ai_runs_active_lease";
      CREATE UNIQUE INDEX "UQ_ai_runs_active" ON "ai_runs" ("sessionId")
        WHERE "status" IN ('running', 'awaiting-client');
      CREATE INDEX "IDX_ai_runs_active_lease" ON "ai_runs" ("leaseExpiresAt")
        WHERE "status" IN ('running', 'awaiting-client');
    `);
  }
}
