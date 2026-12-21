'use client';

import { isToolUIPart, type UIMessage } from 'ai';

import { Button } from './shadcn/button';

export function AssistantToolApproval({
  part,
  active,
  onDecision,
}: {
  part: UIMessage['parts'][number];
  active: boolean;
  onDecision(id: string, approved: boolean): void;
}) {
  if (!isToolUIPart(part)) return null;
  if (part.state === 'output-denied') return <p className="mt-1 text-sm">Tool execution denied.</p>;
  if (part.state === 'approval-responded')
    return <p className="mt-1 text-sm">{part.approval.approved ? 'Approved' : 'Denied'}.</p>;
  if (part.state !== 'approval-requested') return null;
  return (
    <div className="mt-2 space-y-2">
      <p>{active ? 'Allow this backend tool to run?' : 'Approval unavailable for this request.'}</p>
      <pre className="bg-muted max-h-48 overflow-auto rounded-md p-2 text-xs break-all whitespace-pre-wrap">
        {JSON.stringify(part.input, null, 2)}
      </pre>
      {active && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="min-h-11"
            onClick={() => onDecision(part.approval.id, true)}
          >
            Approve
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => onDecision(part.approval.id, false)}
          >
            Deny
          </Button>
        </div>
      )}
    </div>
  );
}
