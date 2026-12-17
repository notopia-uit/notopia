import { Injectable, Optional } from '@nestjs/common';

import { AiError } from '#/common/ai-error';
import { AiRunStatus } from '#/database/entities/ai-run.entity';
import { SessionRunsService } from '#/sessions/session-runs.service';
import { SessionsService, SessionCapability } from '#/sessions/sessions.service';
import { AssistantTaskService } from '#/usage/assistant-task.service';
import { UsageService } from '#/usage/usage.service';
import { AssistantOrchestrationService } from '#/workflow/assistant-orchestration.service';

import type { ResumeAssistantRun } from './assistant-input';
import { applyAssistantResults } from './assistant-results';
import { AssistantRuntime, runMessages, type AssistantExecution } from './assistant-runtime';
import { AiRequestContext } from './request-context';
import { authorizeEditingTarget } from './tools/authorize-editing-target';
import type { ToolContext } from './tools/tool-context';

@Injectable()
export class AssistantResultsService {
  constructor(
    private readonly runtime: AssistantRuntime,
    private readonly tasks: AssistantTaskService,
    private readonly usage: UsageService,
    private readonly context: AiRequestContext,
    @Optional() private readonly runs?: SessionRunsService,
    @Optional() private readonly sessions?: SessionsService,
    @Optional() private readonly orchestration?: AssistantOrchestrationService
  ) {}

  async resumeRun(
    body: ResumeAssistantRun,
    userId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    if (headerWorkspace && body.workspaceId && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    if (
      body.workspaceId &&
      (await this.orchestration?.handles({ ...body, userId, workspaceId: body.workspaceId }))
    )
      return this.orchestration!.browserResponse({ ...body, action: 'continue' }, userId, signal);
    const execution: AssistantExecution = { started: false };
    try {
      await this.usage.throttle(userId);
      const workspaceId = await this.context.resolveWorkspace(body, userId, headerWorkspace);
      const deps = this.context.createToolContext(userId, workspaceId, signal);
      const { canWrite } = await deps.authorization.permissions(userId, workspaceId);
      await this.prepare(body, deps, execution);
      return await this.runtime.stream(
        { task: execution.task!, binding: execution.binding, release: execution.release! },
        deps,
        canWrite,
        body.toolDefinitions
      );
    } catch (error) {
      // A failed claim must not terminate an otherwise valid pending run.
      await this.runtime.cleanupFailedPreparation(
        execution.task ? execution : { ...execution, binding: undefined },
        signal
      );
      throw error;
    }
  }

  private async prepare(
    body: ResumeAssistantRun,
    deps: ToolContext,
    execution: AssistantExecution
  ) {
    const { userId, workspaceId } = deps;
    const owner = { userId, workspaceId, sessionId: body.sessionId, runId: body.runId };
    if (body.sessionId) {
      await this.sessions!.authorize(userId, workspaceId, SessionCapability.Write);
      await this.runs!.reconcile(workspaceId, body.sessionId);
      execution.binding = await this.runs!.resume(owner);
    }
    execution.task = await this.tasks.claim(owner, body.taskId, body.token);
    const task = execution.task;
    task.messages = applyAssistantResults(task, { ...body, action: 'continue' });
    if (task.targetNoteId) await authorizeEditingTarget(deps, task.targetNoteId);
    if (execution.binding) {
      await this.runs!.checkpoint(
        execution.binding,
        runMessages(task),
        AiRunStatus.Running,
        task.targetNoteId
      );
    }
    const lease = await this.usage.acquireContinuationLease(userId);
    execution.release = () => lease.release();
  }
}
