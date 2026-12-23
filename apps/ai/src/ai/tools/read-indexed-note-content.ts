import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createReadIndexedNoteContent = defineServerTool(
  z.object({ noteId: z.uuid() }),
  ({ deps, execute, getNote }, inputSchema) => {
    return tool({
      description:
        'Read the last indexed committed note content. This is not the live editor state and may be stale or truncated.',
      inputSchema,
      execute: ({ noteId }) =>
        execute(async () => {
          if (!(await getNote(noteId))) return null;
          return deps.search.readIndexedNoteContent(noteId, deps.workspaceId);
        })(),
    });
  }
);
