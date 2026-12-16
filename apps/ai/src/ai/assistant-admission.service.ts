import { Inject, Injectable, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { UIMessage } from 'ai';

import { BillingService } from '#/billing/billing.service';
import { usageConfig } from '#/config.factory';
import { validateSessionIds } from '#/sessions/session-request';
import { SessionRunsService, type RunBinding } from '#/sessions/session-runs.service';
import { SessionsService, SessionCapability } from '#/sessions/sessions.service';
import { AssistantTaskService } from '#/usage/assistant-task.service';
import { UsageService } from '#/usage/usage.service';

import type { AssistantConversation, CreateAssistantRun } from './assistant-input';
import { AssistantRuntime, type AssistantExecution } from './assistant-runtime';
import { AiRequestContext } from './request-context';
import { authorizeEditingTarget } from './tools/authorize-editing-target';
import type { ToolContext } from './tools/tool-context';

@Injectable()
export class AssistantAdmissionService {
  constructor(
    @Inject(usageConfig.KEY) private readonly config: ConfigType<typeof usageConfig>,
    private readonly context: AiRequestContext,
    private readonly billing: BillingService,
    private readonly usage: UsageService,
    private readonly tasks: AssistantTaskService,
    private readonly runtime: AssistantRuntime,
    @Optional() private readonly runs?: SessionRunsService,
    @Optional() private readonly sessions?: SessionsService
  ) {}

  async createRun(
    body: CreateAssistantRun,
    userId: string,
    workspaceId: string,
    sessionId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    validateSessionIds(workspaceId, sessionId);
    await this.sessions!.authorize(userId, workspaceId, SessionCapability.Write);
    await this.context.resolveWorkspace({ ...body, workspaceId }, userId, headerWorkspace);
    const binding = await this.runs!.admit(
      userId,
      workspaceId,
      sessionId,
      body.message,
      this.config.timeoutMs,
      body.noteId
    );
    let messages: UIMessage[];
    try {
      messages = await this.runs!.history(binding);
    } catch (error) {
      await this.runtime.failRun(binding, signal);
      throw error;
    }
    return this.createFromConversation(
      { workspaceId, noteId: body.noteId, toolDefinitions: body.toolDefinitions, messages },
      userId,
      signal,
      headerWorkspace,
      binding
    );
  }

  async createFromConversation(
    body: AssistantConversation,
    userId: string,
    signal: AbortSignal,
    headerWorkspace?: string,
    binding?: RunBinding
  ) {
    const execution: AssistantExecution = { binding, started: false };
    try {
      await this.usage.throttle(userId);
      const workspaceId = await this.context.resolveWorkspace(body, userId, headerWorkspace);
      const deps = this.context.createToolContext(userId, workspaceId, signal);
      const { canWrite } = await deps.authorization.permissions(userId, workspaceId);
      await this.prepare(body, deps, execution);
      return await this.runtime.stream(
        { task: execution.task!, binding, release: execution.release! },
        deps,
        canWrite,
        body.toolDefinitions
      );
    } catch (error) {
      await this.runtime.cleanupFailedPreparation(execution, signal);
      throw error;
    }
  }

  private async prepare(
    body: AssistantConversation,
    deps: ToolContext,
    execution: AssistantExecution
  ) {
    const { userId, workspaceId, abortSignal } = deps;
    if (body.noteId) await authorizeEditingTarget(deps, body.noteId);
    const credits = await this.billing.monthlyCredits(workspaceId);
    const reservation = await this.usage.reserve(
      workspaceId,
      userId,
      body.messages.at(-1)!.id,
      credits
    );
    execution.release = () => reservation.release(!execution.started);
    execution.task = await this.tasks.create(
      execution.binding?.owner ?? { userId, workspaceId },
      body.messages.at(-1)!.id,
      body.messages,
      this.config,
      execution.binding?.deadline
    );
    execution.task.targetNoteId = body.noteId;
    abortSignal.throwIfAborted();
    await reservation.start();
    execution.started = true;
  }
}
