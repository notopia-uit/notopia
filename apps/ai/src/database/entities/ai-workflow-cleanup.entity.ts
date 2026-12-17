import { Column, Entity, PrimaryColumn } from 'typeorm';

// Deliberately survives session cascades so deletion cannot lose runtime cleanup.
@Entity('ai_workflow_cleanup')
export class AiWorkflowCleanupEntity {
  @PrimaryColumn('uuid')
  runId!: string;

  @Column('timestamptz')
  deadline!: Date;

  @Column({ type: 'varchar', length: 200, nullable: true })
  workflowRunId!: string | null;
}
