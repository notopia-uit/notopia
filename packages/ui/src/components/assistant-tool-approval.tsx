'use client';

import { isToolUIPart, type UIMessage } from 'ai';

export function AssistantToolApproval({
  part,
  active,
}: {
  part: UIMessage['parts'][number];
  active: boolean;
}) {
  if (!isToolUIPart(part)) return null;
  if (part.state === 'output-denied') return <p className="mt-1 text-sm">Tool execution denied.</p>;
  if (part.state === 'approval-responded')
    return <p className="mt-1 text-sm">{part.approval.approved ? 'Approved' : 'Denied'}.</p>;
  if (part.state !== 'approval-requested') return null;
  return (
    <div className="mt-2 space-y-2">
      {!active && <p>Approval unavailable for this request.</p>}
      <pre className="bg-muted max-h-48 overflow-auto rounded-md p-2 text-xs break-all whitespace-pre-wrap">
        {JSON.stringify(part.input, null, 2)}
      </pre>
    </div>
  );
}
