import { tool, type Tool } from 'ai';
import type { z } from 'zod';

import { AiError } from '#/common/ai-error';

import { moveNoteInputSchema, moveNoteOutputSchema, type MoveNoteInput } from './move-note.schemas';
import type { CustomToolDeps } from './tool-context';

export function createMoveNote(): Tool<MoveNoteInput, z.output<typeof moveNoteOutputSchema>> {
  return tool({
    description:
      'Propose moving one note to an existing folder in the active workspace. ' +
      'The browser must show a preview and wait for the user to confirm or decline. ' +
      'Call alone, without editing or backend approval calls, and wait for the browser. ' +
      'This call does not move anything.',
    inputSchema: moveNoteInputSchema,
    outputSchema: moveNoteOutputSchema,
  });
}

export async function authorizeMoveTarget(deps: CustomToolDeps, input: MoveNoteInput) {
  deps.abortSignal.throwIfAborted();
  const permissions = await deps.authorization.permissions(deps.userId, deps.workspaceId);
  if (!permissions.canRead || !permissions.canWrite) {
    throw new AiError(403, 'forbidden', 'Moving notes requires workspace write permission.');
  }
  const note = await deps.noteClient.getNote({ userId: deps.userId, noteId: input.noteId });
  if (!note) throw new AiError(404, 'noteNotFound', 'The note is missing or trashed.');
  const workspace = await deps.noteClient.getNoteWorkspace(deps.userId, input.noteId);
  if (workspace?.id !== deps.workspaceId) {
    throw new AiError(403, 'forbidden', 'Note is outside this workspace.');
  }
  deps.abortSignal.throwIfAborted();
  const destination = await deps.noteClient.getWorkspaceTree({
    userId: deps.userId,
    workspaceId: deps.workspaceId,
    rootFolderId: input.destinationFolderId,
    depth: 1,
  });
  if (destination.id !== input.destinationFolderId) {
    throw new AiError(404, 'folderNotFound', 'The destination folder is unavailable.');
  }
  if (note.folderId === destination.id) {
    throw new AiError(409, 'invalidAssistantMove', 'The note is already in this folder.');
  }
  deps.abortSignal.throwIfAborted();
}
