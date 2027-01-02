import { tool } from 'ai';
import { z } from 'zod';

import { AiError } from '#/common/ai-error';

import { defineServerTool } from './define-server-tool';

export const createReadIndexedNoteContentRange = defineServerTool(
  z.object({
    noteId: z.uuid(),
    offset: z.number().int().min(0).max(100000000).default(0),
    limit: z.number().int().min(1).max(20000).default(10000),
    sourceVersion: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  }),
  ({ deps, execute, getNote }, inputSchema) => {
    return tool({
      description:
        'Read a bounded range of indexed committed note text, not live editor state. Offsets are zero-based UTF-16 code units. Pass the returned sourceVersion on later reads to reject changed content. A null nextOffset means end of text.',
      inputSchema,
      execute: ({ noteId, offset, limit, sourceVersion }: z.output<typeof inputSchema>) =>
        execute(async () => {
          if (!(await getNote(noteId))) return null;
          const document = await deps.search.readIndexedNoteSnapshot(noteId, deps.workspaceId);
          if (!document) return null;
          if (sourceVersion && sourceVersion !== document.sourceVersion)
            throw new AiError(
              409,
              'indexedContentChanged',
              'Indexed content changed. Restart the read.'
            );
          if (offset > document.content.length)
            throw new AiError(400, 'invalidContentOffset', 'Offset is beyond the indexed content.');
          const end = Math.min(offset + limit, document.content.length);
          return {
            ...document,
            content: document.content.slice(offset, end),
            offset,
            totalLength: document.content.length,
            offsetUnit: 'utf-16-code-units',
            nextOffset: end < document.content.length ? end : null,
            truncated: end < document.content.length,
          };
        })(),
    });
  }
);
