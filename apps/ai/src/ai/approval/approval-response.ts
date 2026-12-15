import type { UIMessage } from 'ai';

import { AiError } from '#/common/ai-error';

import type { AssistantTask } from '../assistant-task.types';

export function applyApprovalDecision(
  task: AssistantTask,
  approved: boolean
): {
  messages: UIMessage[];
  assistantMessage: UIMessage;
} {
  const pending = task.pendingApproval;
  const messages = structuredClone(task.messages);
  const assistantMessage = messages.at(-1);
  if (!pending || assistantMessage?.role !== 'assistant')
    throw new AiError(409, 'approvalNotPending', 'No exact approval is available.');
  const matches = assistantMessage.parts.filter(
    (part) => 'toolCallId' in part && part.toolCallId === pending.toolCallId
  );
  if (matches.length !== 1)
    throw new AiError(409, 'approvalNotPending', 'No exact approval is available.');
  const part = matches[0];
  if (
    part.type !== `tool-${pending.toolName}` ||
    !('state' in part) ||
    part.state !== 'approval-requested' ||
    part.approval.id !== pending.approvalId ||
    JSON.stringify(part.input) !== JSON.stringify(pending.input)
  )
    throw new AiError(409, 'approvalNotPending', 'Stored approval context does not match.');
  const decided: UIMessage['parts'][number] = {
    ...part,
    state: 'approval-responded',
    approval: { id: pending.approvalId, approved },
  };
  assistantMessage.parts = assistantMessage.parts.map((original) =>
    original === part ? decided : original
  );
  return { messages, assistantMessage };
}
