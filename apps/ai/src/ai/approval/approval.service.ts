import { Injectable } from '@nestjs/common';
import type { UIMessageChunk } from 'ai';

import { AiError } from '#/common/ai-error';

import type { AssistantApprovalBody } from '../chat-request.dto';

@Injectable()
export class AssistantApprovalService {
  resumeRun(
    _body: AssistantApprovalBody,
    _userId: string,
    signal: AbortSignal,
    _headerWorkspace?: string
  ): Promise<ReadableStream<UIMessageChunk>> {
    signal.throwIfAborted();
    // No pending approvals are issued until persistence and SDK resumption are implemented.
    return Promise.reject(
      new AiError(409, 'approvalNotPending', 'No approval is available for continuation.')
    );
  }
}
