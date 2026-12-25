import type { UIMessage } from 'ai';

import { AiError } from '#/common/ai-error';

import type { AssistantTask } from './assistant-task.types';
import type { AssistantApprovalBody } from './chat-request.dto';

export function applyAssistantApproval(
  task: AssistantTask,
  body: AssistantApprovalBody
): UIMessage[] {
  const invalid = (): never => {
    throw new AiError(
      400,
      'invalidAssistantApproval',
      'Decisions do not match the pending assistant task.'
    );
  };
  const pending = task.pendingCalls.filter((call) => 'approvalId' in call);
  if (
    body.taskId !== task.id ||
    body.workspaceId !== task.owner.workspaceId ||
    body.sessionId !== task.owner.sessionId ||
    body.runId !== task.owner.runId ||
    !pending.length ||
    pending.length !== task.pendingCalls.length ||
    body.decisions.length !== pending.length
  )
    return invalid();

  const messages = structuredClone(task.messages);
  const response = messages.at(-1);
  if (response?.role !== 'assistant') return invalid();
  const seen = new Set<string>();
  for (const decision of body.decisions) {
    const expected = pending.find((call) => call.approvalId === decision.id);
    if (!expected || seen.has(decision.id)) return invalid();
    seen.add(decision.id);
    const part = response.parts.find(
      (part) =>
        part.type === `tool-${expected.toolName}` &&
        'toolCallId' in part &&
        part.toolCallId === expected.toolCallId
    );
    if (
      !part ||
      !('state' in part) ||
      part.state !== 'approval-requested' ||
      part.approval.id !== decision.id
    )
      return invalid();
    Object.assign(part, {
      state: 'approval-responded',
      approval: { ...part.approval, ...decision },
    });
  }
  return messages;
}
