import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from './tool-context';

export function createBatchGetNotes({ deps, execute, getNote }: ToolContext) {
  return tool({
    description:
      'Read metadata for up to 10 notes in the active workspace. Missing or trashed notes return null; this does not read document content.',
    inputSchema: z.object({
      noteIds: z
        .array(z.uuid())
        .min(1)
        .max(10)
        .refine((ids) => new Set(ids).size === ids.length),
    }),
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
