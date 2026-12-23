import { z } from 'zod';

import type { MovePreviewProposal } from '../../contexts/move-preview-context';
import type { AssistantMoveResult } from '../assistant-protocol';

const moveNoteInput = z.strictObject({
  noteId: z.uuid(),
  destinationFolderId: z.uuid(),
});

export async function handleMoveNote(
  call: { toolCallId: string; input: unknown },
  signal: AbortSignal,
  actions: {
    preview(input: MovePreviewProposal, signal: AbortSignal): Promise<'confirmed' | 'declined'>;
    move(input: MovePreviewProposal): Promise<void>;
    refresh(): Promise<void>;
    reportRefreshError(error: unknown): void;
    clear(input: MovePreviewProposal): void;
  }
): Promise<AssistantMoveResult> {
  signal.throwIfAborted();
  const input = moveNoteInput.parse(call.input);
  let cleared = false;
  const clear = () => {
    if (cleared) return;
    cleared = true;
    actions.clear(input);
  };
  const aborted = () => clear();
  signal.addEventListener('abort', aborted, { once: true });
  try {
    const decision = await actions.preview(input, signal);
    signal.throwIfAborted();
    if (decision === 'declined') {
      return { toolCallId: call.toolCallId, toolName: 'moveNote', output: { status: 'declined' } };
    }
    try {
      await actions.move(input);
    } catch (error) {
      // A lost response does not establish whether the server applied the move.
      try {
        await actions.refresh();
      } catch (refreshError) {
        actions.reportRefreshError(refreshError);
      }
      throw error;
    }
    // A successful mutation remains successful even if refreshing the view fails.
    try {
      await actions.refresh();
    } catch (error) {
      actions.reportRefreshError(error);
    }
    signal.throwIfAborted();
    return { toolCallId: call.toolCallId, toolName: 'moveNote', output: { status: 'moved' } };
  } finally {
    signal.removeEventListener('abort', aborted);
    clear();
  }
}
