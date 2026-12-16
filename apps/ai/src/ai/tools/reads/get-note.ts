import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from '../tool-context';
import { executeTool } from '../tool-execution';
import { getWorkspaceNote } from '../workspace-note';

export function createGetNote(context: ToolContext) {
  return tool({
    description:
      'Read note metadata (title, tags, folder), not its content. Returns null for a missing or trashed note.',
    inputSchema: z.object({ noteId: z.uuid() }),
    execute: ({ noteId }) => executeTool(context, () => getWorkspaceNote(context, noteId)),
  });
}
