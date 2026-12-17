import type { MigrationInterface, QueryRunner } from 'typeorm';

export class WorkflowRunBinding1797465600000 implements MigrationInterface {
  name = 'WorkflowRunBinding1797465600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE ai_runs
        ADD COLUMN "workflowPhase" varchar(20),
        ADD COLUMN "workflowRunId" varchar(200),
        ADD COLUMN "workflowPending" jsonb,
        ADD CONSTRAINT "CHK_ai_runs_workflow" CHECK (
          ("workflowPhase" IS NULL AND "workflowRunId" IS NULL AND "workflowPending" IS NULL)
          OR ("workflowPhase" IS NOT NULL
            AND "workflowPhase" IN ('admitted', 'reserving', 'reserved', 'starting', 'bound')
            AND (("workflowPhase" = 'bound' AND "workflowRunId" IS NOT NULL)
              OR ("workflowPhase" <> 'bound' AND "workflowRunId" IS NULL AND "workflowPending" IS NULL))));
      CREATE UNIQUE INDEX "UQ_ai_runs_workflow" ON ai_runs ("workflowRunId");
      CREATE TABLE ai_workflow_cleanup (
        "runId" uuid NOT NULL PRIMARY KEY,
        deadline timestamptz NOT NULL,
        "workflowRunId" varchar(200));
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM ai_runs WHERE "workflowPhase" IS NOT NULL
          AND status IN ('running', 'awaiting-client', 'awaiting-approval'))
          OR EXISTS (SELECT 1 FROM ai_workflow_cleanup) THEN
          RAISE EXCEPTION 'Drain Workflow runs and cleanup before reverting binding';
        END IF;
      END $$;
      DROP TABLE ai_workflow_cleanup;
      DROP INDEX "UQ_ai_runs_workflow";
      ALTER TABLE ai_runs DROP CONSTRAINT "CHK_ai_runs_workflow",
        DROP COLUMN "workflowPhase", DROP COLUMN "workflowRunId", DROP COLUMN "workflowPending";
    `);
  }
}
