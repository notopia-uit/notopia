import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createBatchGetNotes = defineServerTool(
  z.object({
    noteIds: z
      .array(z.uuid())
      .min(1)
      .max(10)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
  ({ deps, execute, getNote }, inputSchema) => {
    return tool({
      description:
        'Read metadata for up to 10 notes in the active workspace. Missing or trashed notes return null; this does not read document content.',
      inputSchema,
      execute: ({ noteIds }) =>
        execute(async () => {
          const notes: { noteId: string; note: Awaited<ReturnType<typeof getNote>> }[] = [];
          for (const noteId of noteIds) {
            deps.abortSignal.throwIfAborted();
            notes.push({ noteId, note: await getNote(noteId) });
          }
          return notes;
        })(),
    });
  }
);
