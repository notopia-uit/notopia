import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import type { TaskOwner } from '../ai/assistant-task.types';
import { AiError } from '../common/ai-error';
import {
  AiRunEntity,
  AiRunStatus,
  WorkflowBindingPhase,
  type WorkflowPendingReference,
} from '../database/entities/ai-run.entity';
import { AiWorkflowCleanupEntity } from '../database/entities/ai-workflow-cleanup.entity';
import { lockSessionForAppend } from '../database/lock-session-for-append';
import { validateSessionIds } from '../sessions/session-request';
import type { RunBinding } from '../sessions/session-runs.service';
import { WorkflowExecutionService } from './workflow-execution.service';

export const workflowActiveStatuses = [
  AiRunStatus.Running,
  AiRunStatus.AwaitingClient,
  AiRunStatus.AwaitingApproval,
];

export async function enqueueWorkflowCleanup(manager: EntityManager, run: AiRunEntity) {
  if (!run.workflowPhase) return;
  await manager
    .createQueryBuilder()
    .insert()
    .into(AiWorkflowCleanupEntity)
    .values({
      runId: run.id,
      deadline: run.leaseExpiresAt,
      workflowRunId: run.workflowRunId,
    })
    .orIgnore()
    .execute();
}

@Injectable()
export class RunBindingService {
  constructor(
    private readonly database: DataSource,
    private readonly executions: WorkflowExecutionService
  ) {}

  private async locked(manager: EntityManager, owner: TaskOwner) {
    if (!owner.sessionId || !owner.runId || !owner.userId?.trim())
      throw new AiError(400, 'invalidAiRequest', 'A bound run owner is required.');
    validateSessionIds(owner.workspaceId, owner.sessionId);
    validateSessionIds(owner.workspaceId, owner.runId);
    const session = await lockSessionForAppend(manager, owner.workspaceId, owner.sessionId!);
    if (!session) throw new AiError(404, 'notFound', 'Conversation not found.');
    const run = await manager.findOneBy(AiRunEntity, {
      id: owner.runId!,
      sessionId: owner.sessionId!,
    });
    if (!run) throw new AiError(404, 'notFound', 'Run not found.');
    if (run.requestedBy !== owner.userId)
      throw new AiError(403, 'forbidden', 'Only the initiating user can control this run.');
    return run;
  }

  private requireActive(run: AiRunEntity) {
    if (!workflowActiveStatuses.includes(run.status) || run.leaseExpiresAt.getTime() <= Date.now())
      throw new AiError(409, 'invalidTaskState', 'This run is no longer active.');
  }

  async markWorkflowManaged(binding: RunBinding) {
    return this.database.transaction(async (manager) => {
      const run = await this.locked(manager, binding.owner);
      this.requireActive(run);
      if (run.workflowPhase) return run;
      if (run.revision !== binding.revision)
        throw new AiError(409, 'invalidTaskState', 'The run changed before Workflow preparation.');
      run.workflowPhase = WorkflowBindingPhase.Admitted;
      run.revision += 1;
      await manager.save(run);
      binding.revision = run.revision;
      return run;
    });
  }

  markReservationStarted(owner: TaskOwner, revision: number) {
    return this.updateReservationPhase(
      owner,
      revision,
      WorkflowBindingPhase.Admitted,
      WorkflowBindingPhase.Reserving
    );
  }

  markReservationConfirmed(owner: TaskOwner, revision: number) {
    return this.updateReservationPhase(
      owner,
      revision,
      WorkflowBindingPhase.Reserving,
      WorkflowBindingPhase.Reserved
    );
  }

  private async updateReservationPhase(
    owner: TaskOwner,
    revision: number,
    from: WorkflowBindingPhase,
    to: WorkflowBindingPhase.Reserving | WorkflowBindingPhase.Reserved
  ) {
    if (
      !(
        (from === WorkflowBindingPhase.Admitted && to === WorkflowBindingPhase.Reserving) ||
        (from === WorkflowBindingPhase.Reserving && to === WorkflowBindingPhase.Reserved)
      )
    )
      throw new AiError(409, 'invalidTaskState', 'Invalid reservation transition.');
    return this.database.transaction(async (manager) => {
      const run = await this.locked(manager, owner);
      this.requireActive(run);
      if (run.revision !== revision || run.workflowPhase !== from)
        throw new AiError(409, 'invalidTaskState', 'The run changed before reservation.');
      run.workflowPhase = to;
      run.revision += 1;
      return manager.save(run);
    });
  }

  async ensureStarted<T extends unknown[], R>(
    owner: TaskOwner,
    workflow: (...args: T) => Promise<R>,
    args: T
  ) {
    const intent = await this.database.transaction(async (manager) => {
      const run = await this.locked(manager, owner);
      this.requireActive(run);
      if (run.workflowPhase === WorkflowBindingPhase.Bound) return run;
      if (
        run.workflowPhase !== WorkflowBindingPhase.Reserved &&
        run.workflowPhase !== WorkflowBindingPhase.Starting
      )
        throw new AiError(409, 'invalidTaskState', 'A confirmed reservation is required.');
      if (run.workflowPhase !== WorkflowBindingPhase.Starting) {
        run.workflowPhase = WorkflowBindingPhase.Starting;
        run.revision += 1;
        await manager.save(run);
      }
      return run;
    });
    if (intent.workflowRunId) return intent.workflowRunId;
    const id = await this.executions.startOnce(
      intent.id,
      intent.leaseExpiresAt.getTime(),
      workflow,
      args
    );
    try {
      await this.database.transaction(async (manager) => {
        const run = await this.locked(manager, owner);
        this.requireActive(run);
        if (run.workflowRunId && run.workflowRunId !== id)
          throw new AiError(409, 'invalidTaskState', 'The execution binding changed.');
        if (run.workflowPhase !== WorkflowBindingPhase.Bound) {
          run.workflowRunId = id;
          run.workflowPhase = WorkflowBindingPhase.Bound;
          run.revision += 1;
          await manager.save(run);
        }
      });
    } catch (error) {
      if (error instanceof AiError && [404, 409].includes(error.getStatus())) {
        await this.database.manager
          .createQueryBuilder()
          .insert()
          .into(AiWorkflowCleanupEntity)
          .values({ runId: intent.id, deadline: intent.leaseExpiresAt, workflowRunId: id })
          .orIgnore()
          .execute();
      }
      throw error;
    }
    return id;
  }

  async pending(
    owner: TaskOwner,
    revision: number,
    workflowRunId: string,
    pending: WorkflowPendingReference | null
  ) {
    if (
      pending &&
      (!['approval', 'browser'].includes(pending.kind) ||
        typeof pending.toolCallId !== 'string' ||
        !pending.toolCallId.trim() ||
        pending.toolCallId.length > 200 ||
        (pending.kind === 'approval' &&
          (typeof pending.approvalId !== 'string' || !pending.approvalId.trim())) ||
        (pending.approvalId !== undefined &&
          (typeof pending.approvalId !== 'string' || pending.approvalId.length > 200)) ||
        Object.keys(pending).some((key) => !['kind', 'toolCallId', 'approvalId'].includes(key)))
    )
      throw new AiError(400, 'invalidAiRequest', 'Invalid pending reference.');
    return this.database.transaction(async (manager) => {
      const run = await this.locked(manager, owner);
      this.requireActive(run);
      if (
        run.revision !== revision ||
        run.workflowPhase !== WorkflowBindingPhase.Bound ||
        run.workflowRunId !== workflowRunId
      )
        throw new AiError(409, 'invalidTaskState', 'The execution binding changed.');
      run.workflowPending = pending;
      run.status = !pending
        ? AiRunStatus.Running
        : pending.kind === 'approval'
          ? AiRunStatus.AwaitingApproval
          : AiRunStatus.AwaitingClient;
      run.revision += 1;
      return manager.save(run);
    });
  }

  async requireExecution(owner: TaskOwner, workflowRunId: string): Promise<RunBinding> {
    return this.database.transaction(async (manager) => {
      const run = await this.locked(manager, owner);
      this.requireActive(run);
      if (run.workflowPhase !== WorkflowBindingPhase.Bound || run.workflowRunId !== workflowRunId)
        throw new AiError(409, 'invalidTaskState', 'The execution binding changed.');
      return { owner, revision: run.revision, deadline: run.leaseExpiresAt.getTime() };
    });
  }
}
