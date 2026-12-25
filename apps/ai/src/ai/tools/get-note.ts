import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createGetNote = defineServerTool(
  z.object({ noteId: z.uuid() }),
  ({ execute, getNote }, inputSchema) => {
    return tool({
      description:
        'Read note metadata (title, tags, folder), not its content. Returns null for a missing or trashed note.',
      inputSchema,
      execute: ({ noteId }) => execute(() => getNote(noteId))(),
    });
  }
);
