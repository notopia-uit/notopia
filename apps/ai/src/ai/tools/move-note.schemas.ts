import { z } from 'zod';

export const moveNoteInputSchema = z.strictObject({
  noteId: z.uuid(),
  destinationFolderId: z.uuid(),
});
export const moveNoteOutputSchema = z.strictObject({
  status: z.enum(['moved', 'declined']),
});
export const moveNoteResultSchema = z.strictObject({
  toolCallId: z.string().min(1).max(200),
  toolName: z.literal('moveNote'),
  output: moveNoteOutputSchema,
});
export type MoveNoteInput = z.infer<typeof moveNoteInputSchema>;
