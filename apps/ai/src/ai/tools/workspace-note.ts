import { AiError } from '#/common/ai-error';

import type { ToolContext } from './tool-context';

export async function getWorkspaceNote(context: ToolContext, noteId: string) {
  const note = await context.noteClient.getNote({ userId: context.userId, noteId });
  if (!note) return null;
  const workspace = await context.noteClient.getNoteWorkspace(context.userId, noteId);
  if (workspace?.id !== context.workspaceId) {
    throw new AiError(403, 'forbidden', 'Note is outside this workspace.');
  }
  return note;
}
