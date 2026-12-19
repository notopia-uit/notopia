import { Injectable } from '@nestjs/common';

import { AiError } from '../common/ai-error';
import { AssistantOrchestrationService } from '../workflow/assistant-orchestration.service';
import type { ResumeAssistantRun } from './assistant-input';

@Injectable()
export class AssistantResultsService {
  constructor(private readonly orchestration: AssistantOrchestrationService) {}

  async resumeRun(
    body: ResumeAssistantRun,
    userId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    if (headerWorkspace && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    return this.orchestration.browserResponse({ ...body, action: 'continue' }, userId, signal);
  }
}
