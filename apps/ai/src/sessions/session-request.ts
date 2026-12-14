import { z } from 'zod';

import { AiError } from '../common/ai-error';

const title = z.string().trim().min(1).max(200);
export const createSessionSchema = z.object({ title: title.optional() }).strict();
export const renameSessionSchema = z
  .object({ title, version: z.number().int().min(1).max(2147483647) })
  .strict();
const idSchema = z.uuid();
const sessionCursorSchema = z
  .object({
    kind: z.literal('sessions'),
    workspaceId: idSchema,
    id: idSchema,
    activity: z.iso.datetime({ precision: 6 }),
  })
  .strict();
const messageCursorSchema = z
  .object({
    kind: z.literal('messages'),
    workspaceId: idSchema,
    sessionId: idSchema,
    sequence: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

export function parseSessionInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new AiError(400, 'invalidAiRequest', 'Invalid session request.');
  return result.data;
}

export function validateSessionIds(workspaceId: string, sessionId?: string): void {
  parseSessionInput(idSchema, workspaceId);
  if (sessionId !== undefined) parseSessionInput(idSchema, sessionId);
}

export function pageLimit(value: unknown): number {
  if (value === undefined) return 20;
  const limit = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return parseSessionInput(z.number().int().min(1).max(100), limit);
}

export function encodeCursor(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function decodeCursor(value: unknown): unknown {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,2000}$/.test(value)) {
    throw new AiError(400, 'invalidAiRequest', 'Invalid pagination cursor.');
  }
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.toString('base64url') !== value) throw new Error('Noncanonical cursor');
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new AiError(400, 'invalidAiRequest', 'Invalid pagination cursor.');
  }
}

export function sessionCursor(value: unknown, workspaceId: string) {
  if (value === undefined) return undefined;
  const cursor = parseSessionInput(sessionCursorSchema, decodeCursor(value));
  if (cursor.workspaceId !== workspaceId) {
    throw new AiError(400, 'invalidAiRequest', 'Cursor belongs to another workspace.');
  }
  return cursor;
}

export function messageCursor(value: unknown, workspaceId: string, sessionId: string) {
  if (value === undefined) return undefined;
  const cursor = parseSessionInput(messageCursorSchema, decodeCursor(value));
  if (cursor.workspaceId !== workspaceId || cursor.sessionId !== sessionId) {
    throw new AiError(400, 'invalidAiRequest', 'Cursor belongs to another conversation.');
  }
  return cursor;
}
