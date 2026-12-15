import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from '../tool-context';
import { executeTool } from '../tool-execution';
import { getWorkspaceNote } from '../workspace-note';

export function createSearchNotes(context: ToolContext) {
  return tool({
    description:
      'Search notes in the current workspace. Returns committed content excerpts, which can lag behind live edits.',
    inputSchema: z.object({
      query: z.string().min(1).max(1000),
      limit: z.number().int().min(1).max(20).default(5),
    }),
    execute: ({ query, limit }) =>
      executeTool(context, async () => {
        const hits = await context.search.searchNotes({
          query,
          limit,
          workspaceId: context.workspaceId,
        });
        const checked = await Promise.all(
          hits.map(async (hit) => ((await getWorkspaceNote(context, hit.id)) ? hit : null))
        );
        return checked.filter((hit) => hit !== null);
      }),
  });
}
