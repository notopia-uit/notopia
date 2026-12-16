import type { CreateAiSessionRunData } from '@notopia-uit/api-gen';
import type { UIMessage } from 'ai';

import type { AssistantTaskData } from '../protocol';

export type ApprovalDecision = Extract<CreateAiSessionRunData['body'], { approvalId: string }>;

export function pendingApproval(message: UIMessage, approvalId: string) {
  const parts = message.parts.filter(
    (part) =>
      'state' in part &&
      (part.state === 'approval-requested' || part.state === 'approval-responded')
  );
  if (parts.length !== 1) throw new Error('Exactly one live approval is required.');
  const part = parts[0];
  if (!('state' in part) || part.state !== 'approval-requested' || part.approval.id !== approvalId)
    throw new Error('The pending approval does not match the live response.');
  return {
    messageId: message.id,
    toolCallId: part.toolCallId,
    type: part.type,
    input: JSON.stringify(part.input),
    approvalId,
  };
}

export function approvalDecision(
  message: UIMessage | undefined,
  pending: ReturnType<typeof pendingApproval>,
  task: AssistantTaskData
): ApprovalDecision {
  if (!message || message.id !== pending.messageId || !task.runId || !task.sessionId)
    throw new Error('The live assistant approval is missing.');
  const parts = message.parts.filter(
    (part) =>
      'state' in part &&
      (part.state === 'approval-requested' || part.state === 'approval-responded')
  );
  if (parts.length !== 1) throw new Error('Exactly one live approval decision is required.');
  const part = parts[0];
  if (
    !('state' in part) ||
    part.state !== 'approval-responded' ||
    part.toolCallId !== pending.toolCallId ||
    part.type !== pending.type ||
    JSON.stringify(part.input) !== pending.input ||
    part.approval.id !== pending.approvalId
  )
    throw new Error('The approval decision does not match the live request.');
  return {
    taskId: task.taskId,
    runId: task.runId,
    approvalId: pending.approvalId,
    approved: part.approval.approved,
  };
}

export function assertApprovalResolved(
  message: UIMessage | undefined,
  pending: ReturnType<typeof pendingApproval>
) {
  const part = message?.parts.find(
    (part) => 'toolCallId' in part && part.toolCallId === pending.toolCallId
  );
  if (
    !message ||
    message.id !== pending.messageId ||
    !part ||
    part.type !== pending.type ||
    !('state' in part) ||
    !['output-available', 'output-denied', 'output-error'].includes(part.state)
  )
    throw new Error('The resumed stream did not resolve the approval.');
}
