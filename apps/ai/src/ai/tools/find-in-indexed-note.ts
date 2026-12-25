import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createFindInIndexedNote = defineServerTool(
  z.object({
    noteId: z.uuid(),
    text: z.string().min(1).max(500),
    maxMatches: z.number().int().min(1).max(20).default(10),
  }),
  ({ deps, execute, getNote }, inputSchema) => {
    return tool({
      description:
        'Find case-sensitive literal text, not regex, in the first 1,000,000 UTF-16 code units of an indexed committed note. Returns non-overlapping match offsets and bounded excerpts, at most 20 matches. Not live editor state.',
      inputSchema,
      execute: ({ noteId, text, maxMatches }) =>
        execute(async () => {
          if (!(await getNote(noteId))) return null;
          const document = await deps.search.readIndexedNoteSnapshot(noteId, deps.workspaceId);
          if (!document) return null;
          const content = document.content.slice(0, 1000000);
          const matches: { offset: number; excerptOffset: number; excerpt: string }[] = [];
          let offset = content.indexOf(text);
          while (offset !== -1 && matches.length < maxMatches) {
            deps.abortSignal.throwIfAborted();
            const excerptOffset = Math.max(0, offset - 100);
            matches.push({
              offset,
              excerptOffset,
              excerpt: content.slice(excerptOffset, offset + text.length + 100),
            });
            offset = content.indexOf(text, offset + text.length);
          }
          return {
            noteId,
            name: document.name,
            source: document.source,
            sourceVersion: document.sourceVersion,
            mayBeStale: document.mayBeStale,
            offsetUnit: 'utf-16-code-units',
            scannedLength: content.length,
            scanTruncated: content.length < document.content.length,
            moreMatches: offset !== -1,
            matches,
          };
        })(),
    });
  }
);
