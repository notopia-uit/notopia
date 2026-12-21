import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from './tool-context';

export function createGetNote({ execute, getNote }: ToolContext) {
  return tool({
    description:
      'Read note metadata (title, tags, folder), not its content. Returns null for a missing or trashed note.',
    inputSchema: z.object({ noteId: z.uuid() }),
    execute: ({ noteId }) => execute(() => getNote(noteId))(),
  });
}
