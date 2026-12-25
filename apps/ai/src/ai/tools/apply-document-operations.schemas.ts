import { z } from 'zod';

// BlockNote supplies the input schema through validated toolDefinitions.
export const applyDocumentOperationsOutputSchema = z.strictObject({
  status: z.literal('ok'),
});
export const applyDocumentOperationsResultSchema = z.strictObject({
  toolCallId: z.string().min(1).max(200),
  toolName: z.literal('applyDocumentOperations'),
  output: applyDocumentOperationsOutputSchema,
});
