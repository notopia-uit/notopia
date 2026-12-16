import { isToolUIPart, getToolName, type UIMessage } from 'ai';

import type { AssistantApprovalData } from '../protocol';

export function approvalPresentation(
  part: UIMessage['parts'][number],
  preview?: AssistantApprovalData['preview']
) {
  if (!isToolUIPart(part) || !part.approval) return undefined;
  const approval = part.approval;
  const title = preview?.title ?? getToolName(part);
  const description =
    preview?.description ?? 'Saved or inactive backend action. No decision can be submitted here.';
  let input: string | undefined;
  let issue: string | undefined;
  try {
    input = JSON.stringify(part.input, null, 2);
    if (!input || input.length > 4000) {
      input = undefined;
      issue =
        'The full action details cannot be displayed safely. Stop this run instead of approving it.';
    }
  } catch {
    issue = 'The action details could not be displayed. Stop this run instead of approving it.';
  }
  if (!title.trim() || title.length > 200 || description.length > 2000)
    issue = 'The action preview is invalid. Stop this run instead of approving it.';
  const approved = 'approved' in approval ? approval.approved : undefined;
  const status =
    part.state === 'output-denied' || approved === false
      ? 'Denied — this action was not authorized to execute.'
      : part.state === 'output-error'
        ? 'Approved — the action reported an error.'
        : part.state === 'output-available'
          ? 'Approved — the action returned a result.'
          : approved === true
            ? 'Approved — execution is not yet confirmed.'
            : 'Approval requested';
  return {
    approvalId: approval.id,
    title: title.slice(0, 200),
    description: description.slice(0, 2000),
    input,
    issue,
    status,
    canDecide: part.state === 'approval-requested' && !issue,
  };
}
