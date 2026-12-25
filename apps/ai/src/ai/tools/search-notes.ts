import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createSearchNotes = defineServerTool(
  z.object({
    query: z.string().min(1).max(1000),
    limit: z.number().int().min(1).max(20).default(5),
  }),
  ({ deps, execute, getNote }, inputSchema) => {
    return tool({
      description:
        'Search notes in the current workspace. Returns committed content excerpts, which can lag behind live edits.',
      inputSchema,
      execute: ({ query, limit }) =>
        execute(async () => {
          const hits = await deps.search.searchNotes({
            query,
            limit,
            workspaceId: deps.workspaceId,
          });
          const checked = await Promise.all(
            hits.map(async (hit) => ((await getNote(hit.id)) ? hit : null))
          );
          return checked.filter((hit) => hit !== null);
        })(),
    });
  }
);
