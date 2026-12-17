import { Check, Column, Entity, ForeignKey, Index, PrimaryColumn, Unique } from 'typeorm';

import { AiSessionEntity } from './ai-session.entity';

export enum AiRunStatus {
  Running = 'running',
  AwaitingClient = 'awaiting-client',
  AwaitingApproval = 'awaiting-approval',
  Completed = 'completed',
  Cancelled = 'cancelled',
  Failed = 'failed',
  Interrupted = 'interrupted',
}

export enum WorkflowBindingPhase {
  Admitted = 'admitted',
  Reserving = 'reserving',
  Reserved = 'reserved',
  Starting = 'starting',
  Bound = 'bound',
}

export interface WorkflowPendingReference {
  kind: 'approval' | 'browser';
  toolCallId: string;
  approvalId?: string;
}

@Entity('ai_runs')
@ForeignKey(() => AiSessionEntity, ['sessionId'], ['id'], {
  name: 'FK_ai_runs_session',
  onDelete: 'CASCADE',
})
@Unique('UQ_ai_runs_session_id', ['sessionId', 'id'])
@Unique('UQ_ai_runs_prompt', ['sessionId', 'promptMessageId'])
@Index('UQ_ai_runs_workflow', ['workflowRunId'], { unique: true })
@Index('UQ_ai_runs_active', ['sessionId'], {
  unique: true,
  where: `"status" IN ('running', 'awaiting-client', 'awaiting-approval')`,
})
@Index('IDX_ai_runs_active_lease', ['leaseExpiresAt'], {
  where: `"status" IN ('running', 'awaiting-client', 'awaiting-approval')`,
})
@Check(
  'CHK_ai_runs_status',
  `"status" IN ('running', 'awaiting-client', 'awaiting-approval', 'completed', 'cancelled', 'failed', 'interrupted')`
)
@Check('CHK_ai_runs_owner', `length("requestedBy") > 0`)
@Check('CHK_ai_runs_prompt', `length("promptMessageId") > 0`)
@Check('CHK_ai_runs_revision', `"revision" >= 1`)
@Check(
  'CHK_ai_runs_workflow',
  `("workflowPhase" IS NULL AND "workflowRunId" IS NULL AND "workflowPending" IS NULL)
    OR ("workflowPhase" IS NOT NULL
      AND "workflowPhase" IN ('admitted', 'reserving', 'reserved', 'starting', 'bound')
      AND (("workflowPhase" = 'bound' AND "workflowRunId" IS NOT NULL)
        OR ("workflowPhase" <> 'bound' AND "workflowRunId" IS NULL AND "workflowPending" IS NULL)))`
)
@Check(
  'CHK_ai_runs_finished',
  `("status" IN ('running', 'awaiting-client', 'awaiting-approval') AND "finishedAt" IS NULL) OR ("status" IN ('completed', 'cancelled', 'failed', 'interrupted') AND "finishedAt" IS NOT NULL)`
)
@Check(
  'CHK_ai_runs_times',
  `("finishedAt" IS NULL OR "finishedAt" >= "startedAt") AND "leaseExpiresAt" >= "startedAt"`
)
export class AiRunEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  sessionId!: string;

  @Column({ type: 'varchar', length: 200 })
  requestedBy!: string;

  @Column({ type: 'varchar', length: 200 })
  promptMessageId!: string;

  @Column({ type: 'varchar', length: 20, default: AiRunStatus.Running })
  status!: AiRunStatus;

  @Column({ type: 'uuid', nullable: true })
  targetNoteId!: string | null;

  @Column('timestamptz')
  leaseExpiresAt!: Date;

  @Column({ type: 'integer', default: 1 })
  revision!: number;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  startedAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  errorCode!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  workflowPhase!: WorkflowBindingPhase | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  workflowRunId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  workflowPending!: WorkflowPendingReference | null;
}
