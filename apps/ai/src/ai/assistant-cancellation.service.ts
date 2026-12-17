import { Injectable, Optional } from '@nestjs/common';

import { AiError } from '#/common/ai-error';
import { AiRunStatus } from '#/database/entities/ai-run.entity';
import { SessionRunsService, type RunBinding } from '#/sessions/session-runs.service';
import { SessionsService, SessionCapability } from '#/sessions/sessions.service';
import { AssistantTaskService } from '#/usage/assistant-task.service';
import { AssistantOrchestrationService } from '#/workflow/assistant-orchestration.service';

import type { TaskOwner } from './assistant-task.types';
import type { AssistantCancellationBody } from './chat-request.dto';

@Injectable()
export class AssistantCancellationService {
  constructor(
    private readonly tasks: AssistantTaskService,
    @Optional() private readonly runs?: SessionRunsService,
    @Optional() private readonly sessions?: SessionsService,
    @Optional() private readonly orchestration?: AssistantOrchestrationService
  ) {}

  async cancel(body: AssistantCancellationBody, userId: string, headerWorkspace?: string) {
    if (headerWorkspace && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    if (await this.orchestration?.handles({ ...body, userId }))
      return this.cancelWorkflow(body, userId);
    const owner: TaskOwner = {
      userId,
      workspaceId: body.workspaceId,
      sessionId: body.sessionId,
      runId: body.runId,
    };
    let binding: RunBinding | undefined;
    if (body.sessionId) {
      await this.sessions!.authorize(userId, body.workspaceId, SessionCapability.Write);
      await this.runs!.reconcile(body.workspaceId, body.sessionId);
      binding = await this.runs!.resume(owner, true);
    }
    await this.tasks.finish(owner, body.taskId, 'cancelled');
    if (binding) await this.runs!.checkpoint(binding, [], AiRunStatus.Cancelled);
  }

  async cancelRun(body: AssistantCancellationBody, userId: string, headerWorkspace?: string) {
    if (headerWorkspace && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    if (await this.orchestration?.handles({ ...body, userId }))
      return this.cancelWorkflow(body, userId);
    await this.sessions!.authorize(userId, body.workspaceId, SessionCapability.Write);
    const owner: TaskOwner = {
      userId,
      workspaceId: body.workspaceId,
      sessionId: body.sessionId,
      runId: body.runId,
    };
    const binding = await this.runs!.controlBinding(owner);
    await this.tasks.finish(owner, body.taskId, 'cancelled');
    if (binding) await this.runs!.checkpoint(binding, [], AiRunStatus.Cancelled);
  }

  private async cancelWorkflow(body: AssistantCancellationBody, userId: string) {
    if (!body.sessionId || !body.runId || body.taskId !== body.runId)
      throw new AiError(409, 'invalidAssistantTask', 'The task does not match this run.');
    return this.orchestration!.cancel({
      userId,
      workspaceId: body.workspaceId,
      sessionId: body.sessionId,
      runId: body.runId,
    });
  }
}
