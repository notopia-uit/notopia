import type {
  AiAiMessage as AiMessage,
  AiAiMessagePage as AiMessagePage,
  AiAiSession as AiSession,
  AiAiSessionPage as AiSessionPage,
} from '@notopia-uit/api-gen';
import type { UIMessage } from 'ai';

export interface AssistantCapabilities {
  canRead: boolean;
  canWrite: boolean;
  canDelete: boolean;
}

export function savedMessages(pages: AiMessagePage[]): AiMessage[] {
  const messages = new Map<string, AiMessage>();
  for (const page of pages) {
    for (const message of page.data) {
      if (!messages.has(message.messageId)) messages.set(message.messageId, message);
    }
  }
  return [...messages.values()].sort((a, b) => a.sequence - b.sequence);
}

export function savedChatMessages(messages: AiMessage[]): UIMessage[] {
  return messages.map((message) => ({
    id: message.messageId,
    role: message.role,
    // History contains display parts, never live continuation events or editor metadata.
    parts: message.parts.filter(
      (part) =>
        part &&
        typeof part === 'object' &&
        'type' in part &&
        typeof part.type === 'string' &&
        (part.type === 'text' ||
          part.type === 'data-attached-note' ||
          part.type.startsWith('tool-'))
    ) as UIMessage['parts'],
  }));
}

export function savedSessions(pages: AiSessionPage[]): AiSession[] {
  const sessions = new Map<string, AiSession>();
  for (const page of pages)
    for (const session of page.data)
      if (!sessions.has(session.id)) sessions.set(session.id, session);
  return [...sessions.values()].sort(
    (a, b) =>
      Date.parse(b.lastActivityAt.toString()) - Date.parse(a.lastActivityAt.toString()) ||
      b.id.localeCompare(a.id)
  );
}

export function assistantAccessLost(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'statusCode' in error &&
    [401, 403, 404].includes(Number(error.statusCode))
  );
}
