import { Injectable } from '@nestjs/common';

import { AiError } from '../common/ai-error';
import { AssistantOrchestrationService } from '../workflow/assistant-orchestration.service';
import type { AssistantCancellationBody } from './chat-request.dto';

@Injectable()
export class AssistantCancellationService {
  constructor(private readonly orchestration: AssistantOrchestrationService) {}

  async cancelRun(body: AssistantCancellationBody, userId: string, headerWorkspace?: string) {
    if (headerWorkspace && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    if (!body.sessionId || !body.runId || body.taskId !== body.runId)
      throw new AiError(409, 'invalidAssistantTask', 'The task does not match this run.');
    return this.orchestration.cancel({
      userId,
      workspaceId: body.workspaceId,
      sessionId: body.sessionId,
      runId: body.runId,
    });
  }
}
