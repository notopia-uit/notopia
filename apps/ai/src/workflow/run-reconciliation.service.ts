import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DataSource, In, Not, IsNull, MoreThan } from 'typeorm';

import { AiRunEntity, AiRunStatus, WorkflowBindingPhase } from '../database/entities/ai-run.entity';
import { AiSessionEntity } from '../database/entities/ai-session.entity';
import { AiWorkflowCleanupEntity } from '../database/entities/ai-workflow-cleanup.entity';
import { enqueueWorkflowCleanup, workflowActiveStatuses } from './run-binding.service';
import { WorkflowExecutionService } from './workflow-execution.service';

@Injectable()
export class RunReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RunReconciliationService.name);
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private lastRun?: string;
  private lastCleanup?: string;
  private backgroundSweep?: Promise<void>;

  constructor(
    private readonly database: DataSource,
    private readonly executions: WorkflowExecutionService
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      if (process.env.NOTOPIA_AI_WORKFLOW_ENABLED !== 'true' || this.backgroundSweep) return;
      this.backgroundSweep = this.sweep()
        .catch((err) => this.logger.error({ err }, 'Workflow run reconciliation failed'))
        .finally(() => {
          this.backgroundSweep = undefined;
        });
    }, 15000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.backgroundSweep;
  }

  async reconcile(snapshot: AiRunEntity) {
    const execution = await this.executions.find(snapshot.id, snapshot.workflowRunId);
    await this.database.transaction(async (manager) => {
      const session = await manager.findOne(AiSessionEntity, {
        where: { id: snapshot.sessionId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!session) return;
      const run = await manager.findOneBy(AiRunEntity, { id: snapshot.id });
      if (
        !run?.workflowPhase ||
        run.revision !== snapshot.revision ||
        !workflowActiveStatuses.includes(run.status)
      )
        return;
      const expired = run.leaseExpiresAt.getTime() <= Date.now();
      const terminalInTime =
        execution &&
        ['completed', 'failed', 'cancelled'].includes(execution.status) &&
        execution.completedAt &&
        execution.completedAt.getTime() <= run.leaseExpiresAt.getTime();
      let terminal: AiRunStatus | undefined;
      if (expired && !terminalInTime) {
        terminal = AiRunStatus.Interrupted;
        run.errorCode = 'runExpired';
      } else if (execution?.status === 'completed') {
        terminal = AiRunStatus.Completed;
      } else if (execution?.status === 'failed') {
        terminal = AiRunStatus.Failed;
        run.errorCode = 'workflowFailed';
      } else if (execution?.status === 'cancelled') {
        terminal = AiRunStatus.Cancelled;
      } else if (!execution && run.workflowPhase === WorkflowBindingPhase.Bound) {
        terminal = AiRunStatus.Interrupted;
        run.errorCode = 'workflowMissing';
      }
      if (execution && execution.exists !== false) {
        if (run.workflowRunId && run.workflowRunId !== execution.id)
          throw new Error('Workflow execution identity changed during reconciliation');
        run.workflowRunId = execution.id;
        run.workflowPhase = WorkflowBindingPhase.Bound;
      }
      if (terminal) {
        run.status = terminal;
        run.finishedAt = terminalInTime ? execution.completedAt! : new Date();
        run.workflowPending = null;
        if (terminal !== AiRunStatus.Completed) await enqueueWorkflowCleanup(manager, run);
      }
      if (terminal || (execution && execution.exists !== false && !snapshot.workflowRunId)) {
        run.revision += 1;
        await manager.save(run);
      }
    });
  }

  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const runs = await this.database.manager.find(AiRunEntity, {
        where: {
          workflowPhase: Not(IsNull()),
          status: In(workflowActiveStatuses),
          ...(this.lastRun && { id: MoreThan(this.lastRun) }),
        },
        order: { id: 'ASC' },
        take: 100,
      });
      for (const run of runs) await this.reconcile(run);
      this.lastRun = runs.at(-1)?.id;
      const cleanup = await this.database.manager.find(AiWorkflowCleanupEntity, {
        where: this.lastCleanup ? { runId: MoreThan(this.lastCleanup) } : {},
        order: { runId: 'ASC' },
        take: 100,
      });
      for (const intent of cleanup) {
        const execution = await this.executions.find(intent.runId, intent.workflowRunId);
        if (execution && ['pending', 'running'].includes(execution.status))
          await this.executions.cancel(execution.id, intent.runId);
        // Keep tombstones through the start window and SDK hook retention.
        if (intent.deadline.getTime() + 86400000 <= Date.now())
          await this.database.manager.delete(AiWorkflowCleanupEntity, { runId: intent.runId });
      }
      this.lastCleanup = cleanup.at(-1)?.runId;
    } finally {
      this.sweeping = false;
    }
  }
}
