import { Logger } from '@nestjs/common';

import type { AuthorizationService } from '#/authorization/authorization.service';
import { AiError, publicError } from '#/common/ai-error';
import type { NoteService } from '#/note/note.service';
import type { SearchService } from '#/search/search.service';

export type CustomToolDeps = {
  userId: string;
  workspaceId: string;
  noteClient: NoteService;
  search: SearchService;
  authorization: AuthorizationService;
  abortSignal: AbortSignal;
};

export function createToolContext(deps: CustomToolDeps) {
  const logger = new Logger('AiTools');
  const checkAccess = async () => {
    deps.abortSignal.throwIfAborted();
    if (!(await deps.authorization.canRead(deps.userId, deps.workspaceId))) {
      throw new AiError(403, 'forbidden', 'Workspace access denied.');
    }
    deps.abortSignal.throwIfAborted();
  };
  const execute =
    <T>(fn: () => Promise<T>) =>
    async () => {
      try {
        await checkAccess();
        return await fn();
      } catch (error) {
        logger.warn({ err: error }, 'AI tool failed');
        throw new Error(String(publicError(error).body.message));
      }
    };
  const getNote = async (noteId: string) => {
    const note = await deps.noteClient.getNote({ userId: deps.userId, noteId });
    if (!note) return null;
    const workspace = await deps.noteClient.getNoteWorkspace(deps.userId, noteId);
    if (workspace?.id !== deps.workspaceId)
      throw new AiError(403, 'forbidden', 'Note is outside this workspace.');
    return note;
  };

  return { deps, execute, getNote };
}

export type ToolContext = ReturnType<typeof createToolContext>;
