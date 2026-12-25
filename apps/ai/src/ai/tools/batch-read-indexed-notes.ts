import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createBatchReadIndexedNotes = defineServerTool(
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
        'Read indexed committed text for up to 10 workspace notes, with a shared 30,000-character budget split equally across requested notes. Content may be stale, missing or truncated; not live editor state.',
      inputSchema,
      execute: ({ noteIds }) =>
        execute(async () => {
          const perNoteLimit = Math.min(20000, Math.floor(30000 / noteIds.length));
          const notes: {
            noteId: string;
            document: Awaited<ReturnType<typeof deps.search.readIndexedNoteContent>>;
          }[] = [];
          for (const noteId of noteIds) {
            deps.abortSignal.throwIfAborted();
            if (!(await getNote(noteId))) {
              notes.push({ noteId, document: null });
              continue;
            }
            const document = await deps.search.readIndexedNoteContent(noteId, deps.workspaceId);
            notes.push({
              noteId,
              document: document
                ? {
                    ...document,
                    content: document.content.slice(0, perNoteLimit),
                    truncated: document.truncated || document.content.length > perNoteLimit,
                  }
                : null,
            });
          }
          return notes;
        })(),
    });
  }
);
