'use client';

import type { UIMessage } from 'ai';
import { useEffect, useRef, useState } from 'react';

import { approvalPresentation } from '../lib/assistant/approvals/approval-presenter';
import type { AssistantRunState } from '../lib/assistant/runner';
import { Button } from './shadcn/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from './shadcn/card';

export function AssistantApproval({
  part,
  live,
  phase,
  initiatedBy,
  onDecision,
}: {
  part: UIMessage['parts'][number];
  live?: AssistantRunState['approval'];
  phase?: AssistantRunState['phase'];
  initiatedBy?: string;
  onDecision?: (id: string, approved: boolean) => void | PromiseLike<void>;
}) {
  const matchingLive =
    live && 'approval' in part && part.approval?.id === live.approvalId ? live : undefined;
  const presentation = approvalPresentation(part, matchingLive?.preview);
  const [now, setNow] = useState(() => Date.now());
  const [submitted, setSubmitted] = useState(false);
  const decisionSent = useRef(false);
  const [error, setError] = useState<string>();
  const expiresAt = matchingLive?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  if (!presentation) return null;
  const expired = !!expiresAt && now >= expiresAt;
  const deciding = phase === 'deciding' || submitted;
  const disabled =
    !matchingLive ||
    !onDecision ||
    phase !== 'awaiting-approval' ||
    !presentation.canDecide ||
    expired ||
    deciding;
  const decide = async (approved: boolean) => {
    // Check the actual clock too: the visible countdown updates only once per second.
    if (disabled || !onDecision || decisionSent.current || !expiresAt || Date.now() >= expiresAt)
      return;
    decisionSent.current = true;
    setSubmitted(true);
    try {
      await onDecision(presentation.approvalId, approved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The decision could not be submitted.');
    }
  };
  return (
    <Card size="sm" role="region" aria-label="Backend action approval">
      <CardHeader>
        <CardTitle className="wrap-break-word">Backend action: {presentation.title}</CardTitle>
        <CardDescription className="wrap-break-word whitespace-pre-wrap">
          {presentation.description}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {presentation.input && (
          <details>
            <summary className="focus-visible:ring-ring cursor-pointer rounded-sm py-2 focus-visible:ring-2">
              Requested action details
            </summary>
            <pre className="bg-muted mt-2 max-h-60 overflow-auto rounded-md p-3 text-xs break-all whitespace-pre-wrap">
              {presentation.input}
            </pre>
          </details>
        )}
        {initiatedBy && (
          <p className="text-muted-foreground text-xs">Run initiated by {initiatedBy}</p>
        )}
        <p role="status">
          {error
            ? 'Decision submission failed. Stop this run before retrying.'
            : expired
              ? 'Approval expired. No decision can be submitted.'
              : deciding && matchingLive
                ? 'Submitting decision…'
                : !matchingLive && presentation.canDecide
                  ? 'Approval unavailable — saved or inactive request.'
                  : presentation.status}
        </p>
        {expiresAt && !expired && (
          <p className="text-muted-foreground text-xs" aria-live="off">
            Decision expires in {Math.max(0, Math.ceil((expiresAt - now) / 1000))} seconds (
            <time dateTime={new Date(expiresAt).toISOString()}>
              {new Date(expiresAt).toLocaleTimeString()}
            </time>
            ).
          </p>
        )}
        {(error || presentation.issue) && (
          <p role="alert" className="text-destructive">
            {error ?? presentation.issue}
          </p>
        )}
        {matchingLive && (
          <p className="text-muted-foreground text-xs">
            Approve permits this backend action. It does not accept editor suggestions or commit a
            note.
          </p>
        )}
      </CardContent>
      {matchingLive && (
        <CardFooter className="flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 min-w-24"
            disabled={disabled}
            onClick={() => void decide(false)}
            aria-label="Deny backend action"
          >
            Deny
          </Button>
          <Button
            type="button"
            className="min-h-11 min-w-24"
            disabled={disabled}
            onClick={() => void decide(true)}
            aria-label="Approve backend action"
          >
            Approve
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
