import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';

import { usageConfig } from '../config.factory';
import { validateSessionIds } from '../sessions/session-request';
import { SessionRunsService } from '../sessions/session-runs.service';
import { SessionCapability, SessionsService } from '../sessions/sessions.service';
import { AssistantOrchestrationService } from '../workflow/assistant-orchestration.service';
import { assistantSegmentStream } from '../workflow/assistant-stream';
import type { CreateAssistantRun } from './assistant-input';
import { AiRequestContext } from './request-context';
import { authorizeEditingTarget } from './tools/authorize-editing-target';

@Injectable()
export class AssistantAdmissionService {
  private readonly logger = new Logger(AssistantAdmissionService.name);
  constructor(
    @Inject(usageConfig.KEY) private readonly config: ConfigType<typeof usageConfig>,
    private readonly context: AiRequestContext,
    private readonly runs: SessionRunsService,
    private readonly sessions: SessionsService,
    private readonly orchestration: AssistantOrchestrationService
  ) {}

  async createRun(
    body: CreateAssistantRun,
    userId: string,
    workspaceId: string,
    sessionId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    this.orchestration.requireAdmissions();
    validateSessionIds(workspaceId, sessionId);
    await this.sessions.authorize(userId, workspaceId, SessionCapability.Write);
    await this.context.resolveWorkspace({ ...body, workspaceId }, userId, headerWorkspace);
    if (body.noteId)
      await authorizeEditingTarget(
        this.context.createToolContext(userId, workspaceId, signal),
        body.noteId
      );
    signal.throwIfAborted();
    const binding = await this.runs.admit(
      userId,
      workspaceId,
      sessionId,
      body.message,
      this.config.timeoutMs,
      body.noteId
    );
    try {
      const workflowRunId = await this.orchestration.start(
        binding,
        {
          owner: { userId, workspaceId, sessionId, runId: binding.owner.runId! },
          promptId: body.message.id,
          messages: [],
          deadline: binding.deadline,
          remainingSteps: this.config.maxSteps,
          targetNoteId: body.noteId,
          toolDefinitions: body.toolDefinitions,
        },
        signal
      );
      return assistantSegmentStream(workflowRunId, 0, signal);
    } catch (error) {
      try {
        await this.orchestration.admissionFailed(binding);
      } catch (compensationError) {
        this.logger.error(
          { compensationError, runId: binding.owner.runId },
          'Admission compensation failed'
        );
      }
      throw error;
    }
  }
}
