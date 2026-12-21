import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from './tool-context';

export function createGetNoteWorkspace({ deps, execute, getNote }: ToolContext) {
  return tool({
    description: 'Read workspace details for a note in the current workspace.',
    inputSchema: z.object({ noteId: z.uuid() }),
    execute: ({ noteId }) =>
      execute(async () => {
        if (!(await getNote(noteId))) return null;
        return deps.noteClient.getNoteWorkspace(deps.userId, noteId);
      })(),
  });
}
