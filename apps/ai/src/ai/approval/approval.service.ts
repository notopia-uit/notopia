import { Injectable } from '@nestjs/common';

import { AiError } from '../../common/ai-error';
import { AssistantOrchestrationService } from '../../workflow/assistant-orchestration.service';
import type { AssistantApprovalBody } from '../chat-request.dto';

@Injectable()
export class AssistantApprovalService {
  constructor(private readonly orchestration: AssistantOrchestrationService) {}

  async resumeRun(
    body: AssistantApprovalBody,
    userId: string,
    signal: AbortSignal,
    headerWorkspace?: string
  ) {
    if (headerWorkspace && headerWorkspace !== body.workspaceId)
      throw new AiError(400, 'invalidWorkspace', 'Workspace contexts do not match.');
    return this.orchestration.approvalResponse(body, userId, signal);
  }
}
