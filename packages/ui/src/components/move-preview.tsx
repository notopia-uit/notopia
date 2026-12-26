'use client';

import { CircleX, Info, LoaderCircle } from 'lucide-react';

import { useMovePreview } from '../contexts/move-preview-context';
import type { MovePreviewDetails } from '../hooks/use-move-preview-details';
import { toAppError } from '../lib/errors';
import { Button } from './shadcn/button';

export function MovePreview({ details }: { details: MovePreviewDetails }) {
  const { proposal, decision, clearPreview } = useMovePreview();

  if (!proposal || details.status === 'idle') return null;
  if (details.status === 'ready' && !decision) return null;

  const isLoading = details.status === 'loading';
  const isFailed = details.status === 'unavailable';
  const message =
    decision === 'confirmed'
      ? 'Move confirmed. Waiting for the operation to finish.'
      : decision === 'declined'
        ? 'Move declined. No changes were made.'
        : details.status === 'loading'
          ? 'Refreshing workspace details…'
          : details.status === 'unavailable'
            ? toAppError(details.error, 'Unable to refresh the workspace tree.').message
            : 'Refreshing workspace details…';

  return (
    <div
      role="status"
      aria-live="polite"
      className="text-muted-foreground flex h-8 items-center gap-2 px-2 text-sm"
    >
      {isLoading ? (
        <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
      ) : isFailed ? (
        <CircleX aria-hidden="true" className="text-destructive size-3.5" />
      ) : (
        <Info aria-hidden="true" className="size-3.5" />
      )}
      <span className="truncate">{message}</span>
      {decision && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto"
          onClick={() => clearPreview(proposal)}
        >
          Dismiss
        </Button>
      )}
    </div>
  );
}
