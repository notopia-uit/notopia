'use client';

import { getWorkspaceTreeOptions, useMoveWorkspaceItemsMutation } from '@notopia-uit/api-gen';
import { useQueryClient } from '@tanstack/react-query';
import { useContext } from 'react';

import { AlertContext } from '../components/alert-context';
import { useOptionalMovePreview } from '../contexts/move-preview-context';
import { handleMoveNote } from '../lib/assistant-tools/move-note';
import { toAppError } from '../lib/errors';

export function useAssistantMoveTool(workspaceId: string) {
  const preview = useOptionalMovePreview();
  const queryClient = useQueryClient();
  const alerts = useContext(AlertContext);
  const { mutateAsync } = useMoveWorkspaceItemsMutation({ retry: false });

  return (call: { toolCallId: string; input: unknown }, signal: AbortSignal) => {
    if (!preview || preview.workspaceId !== workspaceId || !alerts)
      throw new Error('The workspace move preview is unavailable.');
    return handleMoveNote(call, signal, {
      preview: preview.waitForDecision,
      clear: preview.clearPreview,
      move: async (input) => {
        try {
          await mutateAsync({
            path: { workspaceId },
            body: {
              noteIds: [input.noteId],
              folderIds: [],
              destinationFolderId: input.destinationFolderId,
            },
          });
        } catch (error) {
          alerts.showAlert({
            type: 'error',
            title: 'Move Not Confirmed',
            message: `${toAppError(error).message} The note may have moved. Check the refreshed tree before trying again.`,
          });
          throw error;
        }
      },
      refresh: () =>
        queryClient.invalidateQueries(
          { queryKey: getWorkspaceTreeOptions({ path: { workspaceId } }).queryKey },
          { throwOnError: true }
        ),
      reportRefreshError: (error) =>
        alerts.showAlert({
          type: 'error',
          title: 'Move Tree Refresh Failed',
          message: toAppError(error).message,
        }),
    });
  };
}
