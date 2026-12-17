import { Injectable, Optional } from '@nestjs/common';

import { AiError } from '#/common/ai-error';
import { AiRunStatus } from '#/database/entities/ai-run.entity';
import { SessionRunsService } from '#/sessions/session-runs.service';
import { SessionCapability, SessionsService } from '#/sessions/sessions.service';
import { AssistantTaskService } from '#/usage/assistant-task.service';
import { UsageService } from '#/usage/usage.service';
import { AssistantOrchestrationService } from '#/workflow/assistant-orchestration.service';

import { AssistantRuntime, runMessages, type AssistantExecution } from '../assistant-runtime';
import type { AssistantApprovalBody } from '../chat-request.dto';
import { AiRequestContext } from '../request-context';
import { applyApprovalDecision } from './approval-response';

@Injectable()
export class AssistantApprovalService {
  constructor(
    private readonly runtime: AssistantRuntime,
    private readonly tasks: AssistantTaskService,
    private readonly usage: UsageService,
    private readonly context: AiRequestContext,
    private readonly runs: SessionRunsService,
    private readonly sessions: SessionsService,
    @Optional() private readonly orchestration?: AssistantOrchestrationService
  ) {}

  async resumeRun(
    body: AssistantApprovalBody,
    userId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    if (headerWorkspace && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    if (await this.orchestration?.handles({ ...body, userId }))
      return this.orchestration!.approvalResponse(body, userId, signal);
    const execution: AssistantExecution = { started: false };
    try {
      signal.throwIfAborted();
      await this.usage.throttle(userId);
      const workspaceId = await this.context.resolveWorkspace(body, userId, headerWorkspace);
      await this.sessions.authorize(userId, workspaceId, SessionCapability.Write);
      const owner = { userId, workspaceId, sessionId: body.sessionId, runId: body.runId };
      await this.runs.reconcile(workspaceId, body.sessionId);
      // Scope and initiator checks also apply to retries of terminal decisions.
      await this.runs.controlBinding(owner);
      const pending = await this.tasks.pendingApproval(owner, body.taskId, body);
      const { messages, assistantMessage } = applyApprovalDecision(pending, body.approved);
      execution.binding = await this.runs.resume(owner, false, AiRunStatus.AwaitingApproval);
      signal.throwIfAborted();
      execution.task = await this.tasks.claimApproval(
        owner,
        body.taskId,
        pending.revision,
        body.approvalId,
        body.approved
      );
      execution.task.messages = messages;
      const deps = this.context.createToolContext(userId, workspaceId, signal);
      await this.runs.checkpoint(
        execution.binding,
        runMessages(execution.task),
        AiRunStatus.Running,
        execution.task.targetNoteId
      );
      const lease = await this.usage.acquireContinuationLease(userId);
      execution.release = () => lease.release();
      signal.throwIfAborted();
      return await this.runtime.stream(
        {
          task: execution.task,
          binding: execution.binding,
          release: execution.release,
          assistantMessageToContinue: assistantMessage,
        },
        deps,
        true
      );
    } catch (error) {
      await this.runtime.cleanupFailedPreparation(
        execution.task ? execution : { ...execution, binding: undefined },
        signal
      );
      throw error;
    }
  }
}
