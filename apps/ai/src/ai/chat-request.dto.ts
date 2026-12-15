import { validateUIMessages, type UIMessage } from 'ai';
import { z } from 'zod';

import { AiError } from '#/common/ai-error';

const jsonSchema = z.object({ type: z.literal('object') }).passthrough();
const requestSchema = z.object({
  assistantMode: z.boolean().optional(),
  workspaceId: z.uuid().optional(),
  noteId: z.uuid().optional(),
  messages: z
    .array(
      z
        .object({
          id: z.string().min(1).max(200),
          role: z.enum(['user', 'assistant']),
          parts: z.array(z.unknown()).min(1).max(200),
        })
        .passthrough()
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

export type ToolDefinitions = z.infer<typeof requestSchema>['toolDefinitions'];

export type BlockNoteChatBody = Omit<z.infer<typeof requestSchema>, 'messages'> & {
  messages: UIMessage[];
};

const taskContext = {
  workspaceId: z.uuid(),
  taskId: z.uuid(),
  sessionId: z.uuid().optional(),
  runId: z.uuid().optional(),
};
const continuationSchema = z.strictObject({
  ...taskContext,
  action: z.literal('continue'),
  token: z.string().min(32).max(200),
  results: z
    .array(
      z.strictObject({
        toolCallId: z.string().min(1).max(200),
        toolName: z.enum(['openNoteForEditing', 'applyDocumentOperations']),
        output: z.unknown(),
      })
    )
    .min(1)
    .max(20)
    .refine(
      (results) => new Set(results.map((result) => result.toolCallId)).size === results.length
    ),
  noteId: z.uuid().optional(),
  documentState: z.record(z.string(), z.unknown()).optional(),
  toolDefinitions: requestSchema.shape.toolDefinitions,
});
const cancellationSchema = z.strictObject({ ...taskContext, action: z.literal('cancel') });

export type AssistantContinuationBody = z.infer<typeof continuationSchema>;
export type AssistantCancellationBody = z.infer<typeof cancellationSchema>;
export type AiRequestBody =
  | BlockNoteChatBody
  | AssistantContinuationBody
  | AssistantCancellationBody;

export async function parseAiRequest(input: unknown): Promise<AiRequestBody> {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000) {
    throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
  }
  if (typeof input === 'object' && input !== null && 'action' in input) {
    const parsed = z
      .discriminatedUnion('action', [continuationSchema, cancellationSchema])
      .safeParse(input);
    if (!parsed.success)
      throw new AiError(400, 'invalidAiRequest', 'Invalid assistant task request.');
    if (Boolean(parsed.data.sessionId) !== Boolean(parsed.data.runId))
      throw new AiError(400, 'invalidAiRequest', 'Session and run must be supplied together.');
    return parsed.data;
  }
  return parseChatRequest(input);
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
    const body = requestSchema.parse(input);
    const messages = await validateUIMessages({ messages: body.messages });
    if (messages.some((message) => message.parts.some((part) => part.type === 'file'))) {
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

const editorSchema = requestSchema.omit({ assistantMode: true }).strict();
const clientResultSchema = z.discriminatedUnion('toolName', [
  z.strictObject({
    toolCallId: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => Boolean(value.trim())),
    toolName: z.literal('openNoteForEditing'),
    output: z.strictObject({ noteId: z.uuid(), ready: z.literal(true) }),
  }),
  z.strictObject({
    toolCallId: z
      .string()
      .min(1)
      .max(200)
      .refine((value) => Boolean(value.trim())),
    toolName: z.literal('applyDocumentOperations'),
    output: z.strictObject({ status: z.literal('ok') }),
  }),
]);
const clientResultsSchema = continuationSchema
  .omit({ action: true, workspaceId: true, sessionId: true, runId: true })
  .extend({
    results: z
      .array(clientResultSchema)
      .min(1)
      .max(20)
      .refine(
        (results) => new Set(results.map((result) => result.toolCallId)).size === results.length
      ),
  });
const runCancellationSchema = z.strictObject({ taskId: z.uuid() });
const approvalResponseSchema = z.strictObject({
  runId: z.uuid(),
  taskId: z.uuid(),
  approvalId: z
    .string()
    .min(1)
    .max(200)
    .refine((id) => Boolean(id.trim())),
  approved: z.boolean(),
});

export type AssistantApprovalBody = z.infer<typeof approvalResponseSchema> & {
  workspaceId: string;
  sessionId: string;
};

export async function parseRunRequest(input: unknown, workspaceId: string, sessionId: string) {
  parseBoundInput(z.strictObject({ workspaceId: z.uuid(), sessionId: z.uuid() }), {
    workspaceId,
    sessionId,
  });
  if (typeof input === 'object' && input !== null && 'approvalId' in input) {
    const body: AssistantApprovalBody = {
      ...parseBoundInput(approvalResponseSchema, input),
      workspaceId,
      sessionId,
    };
    return { purpose: 'approval' as const, body };
  }
  return { purpose: 'prompt' as const, body: await parseSessionMessage(input) };
}

function parseBoundInput<T>(schema: z.ZodType<T>, input: unknown) {
  if (Buffer.byteLength(JSON.stringify(input) ?? '') > 512000)
    throw new AiError(413, 'requestTooLarge', 'AI requests must be at most 500 KB.');
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AiError(400, 'invalidAiRequest', 'Invalid AI request.');
  return parsed.data;
}

function runContext(workspaceId: string, sessionId: string, runId: string) {
  return parseBoundInput(
    z.strictObject({ workspaceId: z.uuid(), sessionId: z.uuid(), runId: z.uuid() }),
    { workspaceId, sessionId, runId }
  );
}

export async function parseEditorGeneration(input: unknown) {
  return parseChatRequest(parseBoundInput(editorSchema, input));
}

export function parseClientResults(
  input: unknown,
  workspaceId: string,
  sessionId: string,
  runId: string
): AssistantContinuationBody {
  const context = runContext(workspaceId, sessionId, runId);
  return { ...parseBoundInput(clientResultsSchema, input), ...context, action: 'continue' };
}

export function parseRunCancellation(
  input: unknown,
  workspaceId: string,
  sessionId: string,
  runId: string
): AssistantCancellationBody {
  const context = runContext(workspaceId, sessionId, runId);
  return { ...parseBoundInput(runCancellationSchema, input), ...context, action: 'cancel' };
}
