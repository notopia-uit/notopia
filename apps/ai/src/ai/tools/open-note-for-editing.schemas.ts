import { z } from 'zod';

export const openNoteForEditingInputSchema = z.object({
  noteId: z.uuid(),
});
export const openNoteForEditingOutputSchema = z.strictObject({
  noteId: z.uuid(),
  ready: z.literal(true),
});
export const openNoteForEditingResultSchema = z.strictObject({
  toolCallId: z.string().min(1).max(200),
  toolName: z.literal('openNoteForEditing'),
  output: openNoteForEditingOutputSchema,
});
