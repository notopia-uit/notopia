import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from '../tool-context';
import { executeTool } from '../tool-execution';
import { getWorkspaceNote } from '../workspace-note';

export function createGetNoteWorkspace(context: ToolContext) {
  return tool({
    description: 'Read workspace details for a note in the current workspace.',
    inputSchema: z.object({ noteId: z.uuid() }),
    execute: ({ noteId }) =>
      executeTool(context, async () => {
        if (!(await getWorkspaceNote(context, noteId))) return null;
        return context.noteClient.getNoteWorkspace(context.userId, noteId);
      }),
  });
}
