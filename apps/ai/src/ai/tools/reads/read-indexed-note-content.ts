import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from '../tool-context';
import { executeTool } from '../tool-execution';
import { getWorkspaceNote } from '../workspace-note';

export function createReadIndexedNoteContent(context: ToolContext) {
  return tool({
    description:
      'Read the last indexed committed note content. This is not the live editor state and may be stale or truncated.',
    inputSchema: z.object({ noteId: z.uuid() }),
    execute: ({ noteId }) =>
      executeTool(context, async () => {
        if (!(await getWorkspaceNote(context, noteId))) return null;
        return context.search.readIndexedNoteContent(noteId, context.workspaceId);
      }),
  });
}
