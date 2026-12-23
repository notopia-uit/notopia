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
    clear(): void;
  }
): Promise<AssistantMoveResult> {
  signal.throwIfAborted();
  const input = moveNoteInput.parse(call.input);
  try {
    const decision = await actions.preview(input, signal);
    signal.throwIfAborted();
    if (decision === 'declined') {
      return { toolCallId: call.toolCallId, toolName: 'moveNote', output: { status: 'declined' } };
    }
    await actions.move(input);
    // A successful mutation remains successful even if refreshing the view fails.
    try {
      await actions.refresh();
    } catch (error) {
      actions.reportRefreshError(error);
    }
    signal.throwIfAborted();
    return { toolCallId: call.toolCallId, toolName: 'moveNote', output: { status: 'moved' } };
  } finally {
    actions.clear();
  }
}
