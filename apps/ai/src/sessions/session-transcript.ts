import { validateUIMessages, type UIMessage } from 'ai';
import { z } from 'zod';

import { moveNoteInputSchema } from '../ai/tools/move-note.schemas';
import { AiError } from '../common/ai-error';

const attachedNote = z.strictObject({ noteId: z.uuid(), name: z.string().min(1).max(255) });
const toolNames = new Set([
  'searchNotes',
  'getNote',
  'getNoteWorkspace',
  'readIndexedNoteContent',
  'batchGetNotes',
  'batchReadIndexedNotes',
  'readIndexedNoteContentRange',
  'findInIndexedNote',
  'getWorkspaceContext',
  'getWorkspaceTree',
  'openNoteForEditing',
  'applyDocumentOperations',
  'moveNote',
]);
const noteInput = z.strictObject({ noteId: z.uuid() });
const batchNoteInput = z.strictObject({
  noteIds: z
    .array(z.uuid())
    .min(1)
    .max(10)
    .refine((ids) => new Set(ids).size === ids.length),
});
const toolInputs: Record<string, z.ZodType> = {
  searchNotes: z.strictObject({
    query: z.string().min(1).max(1000),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  getNote: noteInput,
  getNoteWorkspace: noteInput,
  readIndexedNoteContent: noteInput,
  batchGetNotes: batchNoteInput,
  batchReadIndexedNotes: batchNoteInput,
  readIndexedNoteContentRange: z.strictObject({
    noteId: z.uuid(),
    offset: z.number().int().min(0).max(100000000).optional(),
    limit: z.number().int().min(1).max(20000).optional(),
    sourceVersion: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  }),
  findInIndexedNote: z.strictObject({
    noteId: z.uuid(),
    text: z.string().min(1).max(500),
    maxMatches: z.number().int().min(1).max(20).optional(),
  }),
  getWorkspaceContext: z.strictObject({}),
  getWorkspaceTree: z.strictObject({
    rootFolderId: z.uuid().optional(),
    depth: z.number().int().min(1).max(3).optional(),
  }),
  openNoteForEditing: noteInput,
  moveNote: moveNoteInputSchema,
};
const privateKeys =
  /^(token|tokenHash|access[_-]?token|refresh[_-]?token|api[_-]?key|authorization|password|documentState|snapshot|yjs|credentials)$/i;

function publicJson(value: unknown, depth = 0): unknown {
  if (depth > 30) throw new Error('Transcript nesting limit exceeded');
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value.slice(0, 100000);
  if (Array.isArray(value)) return value.map((item) => publicJson(item, depth + 1));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !privateKeys.test(key))
        .map(([key, item]) => [key, publicJson(item, depth + 1)])
    );
  }
  return null;
}

// Only message content crosses this boundary, never task events, metadata or editor snapshots.
export function persistedMessage(message: UIMessage): UIMessage {
  const parts: UIMessage['parts'] = [];
  for (const part of message.parts.slice(0, 200)) {
    if (part.type === 'text') {
      parts.push({ type: 'text', text: part.text.slice(0, 100000) });
    } else if (part.type === 'data-attached-note' && 'data' in part) {
      parts.push({ type: 'data-attached-note', data: attachedNote.parse(part.data) });
    } else if (
      part.type.startsWith('tool-') &&
      toolNames.has(part.type.slice(5)) &&
      'toolCallId' in part &&
      'state' in part
    ) {
      const safe: Record<string, unknown> = {
        type: part.type,
        toolCallId: part.toolCallId,
        state: part.state,
      };
      if ('input' in part) safe.input = publicJson(part.input);
      if (part.state === 'output-available' && 'output' in part)
        safe.output = publicJson(part.output);
      if (part.state === 'output-error') safe.errorText = 'The tool did not complete.';
      if (
        'approval' in part &&
        part.approval &&
        typeof part.approval.id === 'string' &&
        part.approval.id.length > 0 &&
        part.approval.id.length <= 200
      ) {
        safe.approval = {
          id: part.approval.id,
          ...('approved' in part.approval &&
            typeof part.approval.approved === 'boolean' && {
              approved: part.approval.approved,
            }),
        };
      }
      parts.push(safe as UIMessage['parts'][number]);
    }
  }
  const result = { id: message.id, role: message.role, parts };
  if (Buffer.byteLength(JSON.stringify(result)) > 512000) {
    throw new AiError(413, 'requestTooLarge', 'Assistant transcript is too large.');
  }
  return result;
}

export async function modelHistory(messages: UIMessage[]): Promise<UIMessage[]> {
  const selected: UIMessage[] = [];
  let bytes = 0;
  for (const original of [...messages].reverse()) {
    const message = persistedMessage(original);
    // Saved pending calls are display-only. Never replay them as a new browser task.
    message.parts = message.parts.filter((part) => {
      if (!('state' in part)) return true;
      if (part.state !== 'output-available' && part.state !== 'output-error') return false;
      // Editing schemas belong to the live editor; saved operations are never model input.
      if (part.type === 'tool-applyDocumentOperations') return false;
      const schema = toolInputs[part.type.slice(5)];
      if (!schema || !('input' in part)) return false;
      return schema.safeParse(part.input).success;
    });
    if (!message.parts.length) continue;
    const size = Buffer.byteLength(JSON.stringify(message));
    if (bytes + size > 256000 || selected.length === 100) break;
    bytes += size;
    selected.unshift(message);
  }
  if (!selected.length || selected.at(-1)?.role !== 'user') {
    throw new AiError(400, 'invalidAiRequest', 'The prompt exceeds the model context limit.');
  }
  return validateUIMessages({
    messages: selected,
    dataSchemas: { 'attached-note': attachedNote },
  });
}
