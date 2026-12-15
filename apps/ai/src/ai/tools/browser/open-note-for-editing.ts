import { tool } from 'ai';
import { z } from 'zod';

export const openNoteInput = z.object({ noteId: z.uuid() });

export function createOpenNoteForEditing() {
  return tool({
    description:
      'Open one existing workspace note in the live editor before editing it. Call once and wait for the browser.',
    inputSchema: openNoteInput,
  });
}
