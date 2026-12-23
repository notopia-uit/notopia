'use client';

import { useEffect, useRef } from 'react';

import { useMovePreview } from '../contexts/move-preview-context';
import { useAlert } from '../hooks/use-alert';
import type { MovePreviewDetails } from '../hooks/use-move-preview-details';
import { toAppError } from '../lib/errors';
import { Button } from './shadcn/button';

const validationMessages = {
  noteUnresolved: 'The note could not be found in the current workspace tree.',
  destinationUnresolved: 'The destination could not be found in the current workspace tree.',
  alreadyInDestination: 'This note is already in the destination folder.',
};

export function MovePreview({ details }: { details: MovePreviewDetails }) {
  const { proposal, decision, choosePreview, clearPreview } = useMovePreview();
  const { showAlert } = useAlert();
  const reportedError = useRef<{ error: unknown } | null>(null);
  const requestFailed =
    Boolean(proposal) && details.status === 'unavailable' && details.reason === 'treeUnavailable';
  const requestError =
    details.status === 'unavailable' && details.reason === 'treeUnavailable' ? details.error : null;

  useEffect(() => {
    if (!requestFailed) {
      reportedError.current = null;
      return;
    }
    if (reportedError.current?.error === requestError) return;

    reportedError.current = { error: requestError };
    showAlert({
      type: 'error',
      title: 'Move Preview Failed',
      message: toAppError(requestError, 'Unable to refresh the workspace tree.').message,
    });
  }, [requestFailed, requestError, showAlert]);

  if (!proposal || details.status === 'idle') return null;

  return (
    <section aria-label="Proposed note move" className="space-y-3 rounded-md border p-3 text-sm">
      <h3 className="font-medium">Proposed note move</h3>
      {details.status === 'ready' ? (
        <dl className="space-y-2 wrap-break-word">
          <div>
            <dt className="text-muted-foreground">Note</dt>
            <dd>{details.note.name}</dd>
            <dd className="text-muted-foreground text-xs break-all">{details.note.id}</dd>
          </div>
          {(
            [
              ['From', details.source],
              ['To', details.destination],
            ] as const
          ).map(([label, folder]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{folder.path.map((part) => part.name).join(' / ')}</dd>
              <dd className="text-muted-foreground text-xs break-all">{folder.id}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p role="status">
          {details.status === 'loading'
            ? 'Refreshing workspace details…'
            : details.reason === 'treeUnavailable'
              ? 'Confirmation is unavailable.'
              : validationMessages[details.reason]}
        </p>
      )}
      <p className="text-muted-foreground">Preview only. No note has been moved.</p>
      {decision ? (
        <div className="space-y-2">
          <p role="status">
            {decision === 'confirmed'
              ? 'Confirmation recorded locally. Move execution is not connected yet.'
              : 'Move declined. No changes were made.'}
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={clearPreview}>
            Dismiss preview
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="min-h-11"
            disabled={details.status !== 'ready'}
            onClick={() => choosePreview('confirmed')}
          >
            Confirm
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => choosePreview('declined')}
          >
            Decline
          </Button>
        </div>
      )}
    </section>
  );
}
