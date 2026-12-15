import type { UIMessage } from 'ai';

import { AiError } from '#/common/ai-error';

import type { AssistantTask } from '../assistant-task.types';

export function applyApprovalDecision(task: AssistantTask, approved: boolean): UIMessage[] {
  const pending = task.pendingApproval;
  let matches = 0;
  const messages = structuredClone(task.messages);
  for (const message of messages) {
    for (const part of message.parts) {
      if (!pending || !('toolCallId' in part) || part.toolCallId !== pending.toolCallId) continue;
      if (
        part.type !== `tool-${pending.toolName}` ||
        part.state !== 'approval-requested' ||
        part.approval.id !== pending.approvalId ||
        JSON.stringify(part.input) !== JSON.stringify(pending.input)
      )
        throw new AiError(409, 'approvalNotPending', 'Stored approval context does not match.');
      Object.assign(part, {
        state: 'approval-responded',
        approval: { id: pending.approvalId, approved },
      });
      matches++;
    }
  }
  if (matches !== 1)
    throw new AiError(409, 'approvalNotPending', 'No exact approval is available.');
  return messages;
}
