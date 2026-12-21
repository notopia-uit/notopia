import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from './tool-context';

export function createReadIndexedNoteContent({ deps, execute, getNote }: ToolContext) {
  return tool({
    description:
      'Read the last indexed committed note content. This is not the live editor state and may be stale or truncated.',
    inputSchema: z.object({ noteId: z.uuid() }),
    execute: ({ noteId }) =>
      execute(async () => {
        if (!(await getNote(noteId))) return null;
        return deps.search.readIndexedNoteContent(noteId, deps.workspaceId);
      })(),
  });
}
