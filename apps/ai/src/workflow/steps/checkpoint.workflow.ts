import { setTimeout } from 'node:timers/promises';

import type { UIMessageChunk } from 'ai';
import { DataSource } from 'typeorm';
import { FatalError, getWritable } from 'workflow';

import { applyApprovalDecision } from '../../ai/approval/approval-response';
import { applyAssistantResults } from '../../ai/assistant-results';
import type { AssistantTask, TaskOutcome } from '../../ai/assistant-task.types';
import { authorizeEditingTarget } from '../../ai/tools/authorize-editing-target';
import { getDatabaseConfig } from '../../config.factory';
import { createDatasourceOptions } from '../../database/database.provider';
import { AiRunStatus, WorkflowBindingPhase } from '../../database/entities/ai-run.entity';
import { AiRunEntity } from '../../database/entities/ai-run.entity';
import { SessionRunsService } from '../../sessions/session-runs.service';
import { assistantResources } from '../assistant-resources';
import type {
  AssistantOwner,
  AssistantSignal,
  AssistantWait,
  AssistantWorkflowInput,
} from '../assistant-state';
import { assistantDecisionNamespace } from '../assistant-state';

export async function waitForBinding(
  owner: AssistantOwner,
  workflowRunId: string,
  deadline: number,
  signal: AbortSignal
) {
  'use step';
  const database = new DataSource(createDatasourceOptions({ databaseCfg: getDatabaseConfig() }));
  try {
    await database.initialize();
    while (!signal.aborted && Date.now() < deadline) {
      const run = await database.manager.findOneBy(AiRunEntity, {
        id: owner.runId,
        sessionId: owner.sessionId,
        requestedBy: owner.userId,
      });
      if (
        !run ||
        ![AiRunStatus.Running, AiRunStatus.AwaitingClient, AiRunStatus.AwaitingApproval].includes(
          run.status
        )
      )
        throw new FatalError('The application run is no longer active');
      if (run.workflowPhase === WorkflowBindingPhase.Bound && run.workflowRunId === workflowRunId)
        return;
      if (run.workflowPhase !== WorkflowBindingPhase.Starting)
        throw new FatalError('The application run cannot bind this execution');
      await setTimeout(100, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted)
      throw new FatalError(error instanceof Error ? error.message : 'Binding failed');
  } finally {
    if (database.isInitialized) await database.destroy();
  }
}
waitForBinding.maxRetries = 0;

export async function resumeAssistant(
  wait: AssistantWait,
  workflowRunId: string,
  decision: AssistantSignal
): Promise<AssistantWorkflowInput> {
  'use step';
  const resources = await assistantResources(wait.state.owner, new AbortController().signal);
  try {
    const binding = await resources.bindings.requireExecution(wait.state.owner, workflowRunId);
    const permission = await resources.context.authorization.permissions(
      wait.state.owner.userId,
      wait.state.owner.workspaceId
    );
    if (!permission.canRead || !permission.canWrite)
      throw new Error('Workspace access was revoked');
    const task: AssistantTask = {
      ...wait.state,
      id: wait.state.owner.runId,
      revision: 0,
      state: wait.approval ? 'awaiting-approval' : 'awaiting-client',
      pendingCalls: wait.calls,
      pendingApproval: wait.approval,
    };
    let messages;
    if (wait.approval) {
      if (
        decision.kind !== 'approval' ||
        decision.approvalId !== wait.approval.approvalId ||
        typeof decision.approved !== 'boolean'
      )
        throw new Error('The approval does not match');
      messages = applyApprovalDecision(task, decision.approved).messages;
      const journal = getWritable<{ approved: boolean }>({
        namespace: assistantDecisionNamespace(decision.approvalId),
      }).getWriter();
      try {
        await journal.write({ approved: decision.approved });
        await journal.close();
      } finally {
        journal.releaseLock();
      }
    } else {
      if (decision.kind !== 'browser') throw new Error('Browser results are required');
      messages = applyAssistantResults(task, decision.body);
      if (wait.state.targetNoteId)
        await authorizeEditingTarget(
          resources.context,
          wait.state.targetNoteId,
          wait.state.targetNoteId
        );
    }
    const saved = await resources.bindings.pending(
      wait.state.owner,
      binding.revision,
      workflowRunId,
      null
    );
    binding.revision = saved.revision;
    const prompt = messages.findIndex((message) => message.id === wait.state.promptId);
    await resources.runs.checkpoint(binding, messages.slice(prompt + 1), AiRunStatus.Running);
    return {
      ...wait.state,
      messages,
      consumedCalls: [
        ...(wait.state.consumedCalls ?? []),
        ...(wait.approval ? [wait.approval.toolCallId] : wait.calls.map((call) => call.toolCallId)),
      ],
      ...(decision.kind === 'browser' ? { toolDefinitions: decision.body.toolDefinitions } : {}),
    };
  } catch (error) {
    throw new FatalError(error instanceof Error ? error.message : 'Assistant continuation failed');
  } finally {
    await resources.close();
  }
}
resumeAssistant.maxRetries = 0;

export async function finishAssistant(
  owner: AssistantOwner,
  workflowRunId: string,
  outcome: TaskOutcome,
  finish?: Extract<UIMessageChunk, { type: 'finish' }>
) {
  'use step';
  const database = new DataSource(createDatasourceOptions({ databaseCfg: getDatabaseConfig() }));
  try {
    await database.initialize();
    const run = await database.manager.findOneBy(AiRunEntity, {
      id: owner.runId,
      sessionId: owner.sessionId,
      requestedBy: owner.userId,
      workflowRunId,
    });
    if (
      run &&
      [AiRunStatus.Running, AiRunStatus.AwaitingClient, AiRunStatus.AwaitingApproval].includes(
        run.status
      )
    ) {
      const status =
        Date.now() >= run.leaseExpiresAt.getTime()
          ? AiRunStatus.Interrupted
          : {
              completed: AiRunStatus.Completed,
              cancelled: AiRunStatus.Cancelled,
              interrupted: AiRunStatus.Interrupted,
              failed: AiRunStatus.Failed,
            }[outcome];
      await new SessionRunsService(database).checkpoint(
        { owner, revision: run.revision, deadline: run.leaseExpiresAt.getTime() },
        [],
        status
      );
      if (finish && status !== AiRunStatus.Interrupted) {
        const writer = getWritable<UIMessageChunk>().getWriter();
        try {
          await writer.write(finish);
        } finally {
          writer.releaseLock();
        }
      }
    }
  } finally {
    if (database.isInitialized) await database.destroy();
    await getWritable().close();
  }
}
finishAssistant.maxRetries = 0;
