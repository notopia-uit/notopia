import { validateUIMessages, type UIMessage } from 'ai';
import { z } from 'zod';

import { AiError } from '#/common/ai-error';

import { applyDocumentOperationsResultSchema } from './tools/apply-document-operations.schemas';
import { moveNoteResultSchema } from './tools/move-note.schemas';
import { openNoteForEditingResultSchema } from './tools/open-note-for-editing.schemas';

const jsonSchema = z.looseObject({ type: z.literal('object') });
const requestSchema = z.object({
  workspaceId: z.uuid().optional(),
  noteId: z.uuid().optional(),
  messages: z
    .array(
      z.looseObject({
        id: z.string().min(1).max(200),
        role: z.enum(['user', 'assistant']),
        parts: z.array(z.unknown()).min(1).max(200),
      })
    )
    .min(1)
    .max(100),
  toolDefinitions: z
    .partialRecord(
      z.enum(['applyDocumentOperations']),
      z.object({
        description: z.string().max(10000).optional(),
        inputSchema: jsonSchema,
        outputSchema: z.record(z.string(), z.unknown()),
      })
    )
    .optional(),
});

export type BlockNoteChatBody = Omit<z.infer<typeof requestSchema>, 'messages'> & {
  messages: UIMessage[];
};

const taskContext = {
  workspaceId: z.uuid(),
  taskId: z.uuid(),
  sessionId: z.uuid().optional(),
  runId: z.uuid().optional(),
};
const continuationSchema = z
  .strictObject({
    ...taskContext,
    action: z.literal('continue'),
    token: z.string().min(32).max(200),
    results: z
      .array(
        z.union([
          openNoteForEditingResultSchema,
          applyDocumentOperationsResultSchema,
          moveNoteResultSchema,
        ])
      )
      .min(1)
      .max(20)
      .refine(
        (results) => new Set(results.map((result) => result.toolCallId)).size === results.length
      ),
    noteId: z.uuid().optional(),
    documentState: z.record(z.string(), z.unknown()).optional(),
    toolDefinitions: requestSchema.shape.toolDefinitions,
  })
  .refine(
    (body) =>
      !body.results.some((result) => result.toolName === 'moveNote') ||
      (body.results.length === 1 &&
        body.noteId === undefined &&
        body.documentState === undefined &&
        body.toolDefinitions === undefined)
  );
const cancellationSchema = z.strictObject({ ...taskContext, action: z.literal('cancel') });
const approvalSchema = z.strictObject({
  ...taskContext,
  token: z.string().min(32).max(200),
  decisions: z
    .array(z.strictObject({ id: z.string().min(1).max(200), approved: z.boolean() }))
    .min(1)
    .max(20)
    .refine(
      (decisions) => new Set(decisions.map((decision) => decision.id)).size === decisions.length
    ),
});

export type AssistantApprovalBody = z.infer<typeof approvalSchema>;
export type AssistantContinuationBody = z.infer<typeof continuationSchema>;
export type AssistantCancellationBody = z.infer<typeof cancellationSchema>;
export async function parseAssistantApproval(input: unknown): Promise<AssistantApprovalBody> {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000) {
    throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
  }
  const parsed = await approvalSchema.safeParseAsync(input);
  if (!parsed.success)
    throw new AiError(400, 'invalidAiRequest', 'Invalid assistant approval request.');
  if (Boolean(parsed.data.sessionId) !== Boolean(parsed.data.runId))
    throw new AiError(400, 'invalidAiRequest', 'Session and run must be supplied together.');
  return parsed.data;
}
export async function parseAssistantContinuation(
  input: unknown
): Promise<AssistantContinuationBody> {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000) {
    throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
  }
  const parsed = await continuationSchema.safeParseAsync(input);
  if (!parsed.success)
    throw new AiError(400, 'invalidAiRequest', 'Invalid assistant continuation request.');
  if (Boolean(parsed.data.sessionId) !== Boolean(parsed.data.runId))
    throw new AiError(400, 'invalidAiRequest', 'Session and run must be supplied together.');
  return parsed.data;
}

export async function parseAssistantCancellation(
  input: unknown
): Promise<AssistantCancellationBody> {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000) {
    throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
  }
  const parsed = await cancellationSchema.safeParseAsync(input);
  if (!parsed.success)
    throw new AiError(400, 'invalidAiRequest', 'Invalid assistant cancellation request.');
  if (Boolean(parsed.data.sessionId) !== Boolean(parsed.data.runId))
    throw new AiError(400, 'invalidAiRequest', 'Session and run must be supplied together.');
  return parsed.data;
}

const sessionMessageSchema = z.strictObject({
  message: z.strictObject({
    id: z.string().min(1).max(200),
    role: z.literal('user'),
    parts: z
      .array(
        z.union([
          z.strictObject({ type: z.literal('text'), text: z.string().min(1).max(100000) }),
          z.strictObject({
            type: z.literal('data-attached-note'),
            data: z.strictObject({
              noteId: z.uuid(),
              name: z.string().min(1).max(255),
            }),
          }),
        ])
      )
      .min(1)
      .max(200),
  }),
  noteId: z.uuid().optional(),
  toolDefinitions: requestSchema.shape.toolDefinitions,
});

export async function parseSessionMessage(input: unknown) {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000)
    throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
  const parsed = sessionMessageSchema.safeParse(input);
  if (
    !parsed.success ||
    !parsed.data.message.parts.some((part) => part.type === 'text' && part.text.trim())
  )
    throw new AiError(
      400,
      'invalidAiRequest',
      'Send one user prompt, without replacement history.'
    );
  await validateUIMessages({ messages: [parsed.data.message] });
  return parsed.data;
}

export async function parseChatRequest(input: unknown): Promise<BlockNoteChatBody> {
  try {
    if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000) {
      throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
    }
    if (
      typeof input === 'object' &&
      input !== null &&
      ('action' in input || 'assistantMode' in input)
    ) {
      throw new Error('Use the dedicated endpoint for this request.');
    }
    const body = requestSchema.parse(input);
    const messages = await validateUIMessages({ messages: body.messages });
    if (
      messages.some((message) =>
        message.parts.some((part) => part.type === 'file' || part.type === 'reasoning-file')
      )
    ) {
      throw new Error('Remote file attachments are not supported');
    }
    const last = messages.at(-1);
    if (
      last?.role !== 'user' ||
      !last.parts.some((part) => part.type === 'text' && part.text.trim())
    ) {
      throw new Error('The final message must be a user prompt');
    }
    return { ...body, messages };
  } catch (error) {
    if (error instanceof AiError) throw error;
    throw new AiError(
      400,
      'invalidAiRequest',
      'Invalid messages, context, or tool definitions. End with a user prompt.'
    );
  }
}
