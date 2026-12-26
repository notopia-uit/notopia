'use client';

import { AlertCircleIcon, RefreshCcw } from 'lucide-react';

import { PlanAccessNotice } from '../components/billing/plan-access-notice';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '../components/shadcn/alert';
import { Button } from '../components/shadcn/button';
import { planRestriction } from '../lib/plan-access';

interface QueryErrorFallbackProps {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  description?: string;
  compact?: boolean;
  workspaceId?: string;
}

export function QueryErrorFallback({
  error,
  onRetry,
  title = 'Failed to Load',
  description,
  compact = false,
  workspaceId,
}: QueryErrorFallbackProps) {
  if (planRestriction(error)) return <PlanAccessNotice error={error} workspaceId={workspaceId} />;
  const getErrorMessage = (err: unknown): string => {
    if (err instanceof Error) {
      return err.message;
    }
    if (typeof err === 'object' && err !== null && 'message' in err) {
      return String((err as any).message);
    }
    return 'An unexpected error occurred';
  };

  const errorMessage = getErrorMessage(error);
  const fullDescription = description || errorMessage;

  return (
    <Alert variant="destructive" className={compact ? 'px-2.5 py-2' : undefined}>
      <AlertCircleIcon aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className={compact ? 'text-xs' : undefined}>
        {fullDescription}
      </AlertDescription>
      {onRetry &&
        (compact ? (
          <AlertAction>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Try again"
              onClick={onRetry}
            >
              <RefreshCcw aria-hidden="true" />
            </Button>
          </AlertAction>
        ) : (
          <Button
            type="button"
            onClick={onRetry}
            variant="outline"
            size="sm"
            className="col-start-2 mt-2 justify-self-start"
          >
            <RefreshCcw aria-hidden="true" />
            Try Again
          </Button>
        ))}
    </Alert>
  );
}
