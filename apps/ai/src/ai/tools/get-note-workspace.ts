import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createGetNoteWorkspace = defineServerTool(
  z.object({ noteId: z.uuid() }),
  ({ deps, execute, getNote }, inputSchema) => {
    return tool({
      description: 'Read workspace details for a note in the current workspace.',
      inputSchema,
      execute: ({ noteId }) =>
        execute(async () => {
          if (!(await getNote(noteId))) return null;
          return deps.noteClient.getNoteWorkspace(deps.userId, noteId);
        })(),
    });
  }
);
