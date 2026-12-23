import { DefaultChatTransport } from 'ai';

import { fetchAi } from './ai-transport';
import { fetchAccessTokenClientSide } from './get-access-token-client-side';

export function createAssistantTransport(api: string, workspaceId: string, sessionId?: string) {
  return new DefaultChatTransport({
    api: `${api.replace(/\/$/, '')}/assistant/chat`,
    headers: async () => ({ Authorization: `Bearer ${await fetchAccessTokenClientSide()}` }),
    fetch: fetchAi,
    prepareSendMessagesRequest: ({ messages, body }) => {
      if (body?.decisions) {
        const { taskId, token, decisions, runId } = body;
        if (sessionId && typeof runId !== 'string')
          throw new Error('The live assistant run is missing.');
        return {
          api: `${api.replace(/\/$/, '')}/assistant/approval`,
          body: {
            workspaceId,
            taskId,
            token,
            decisions,
            ...(sessionId && { sessionId, runId }),
          },
        };
      }
      if (body?.action === 'continue') {
        const { taskId, token, results, noteId, documentState, toolDefinitions, runId } = body;
        if (sessionId && typeof runId !== 'string')
          throw new Error('The live assistant run is missing.');
        if (Array.isArray(results) && results.some((result) => result?.toolName === 'moveNote')) {
          if (
            results.length !== 1 ||
            noteId !== undefined ||
            documentState !== undefined ||
            toolDefinitions !== undefined
          )
            throw new Error('Move continuations cannot include editor operations or context.');
          return {
            api: `${api.replace(/\/$/, '')}/assistant/continue`,
            body: {
              action: 'continue',
              workspaceId,
              taskId,
              token,
              results,
              ...(sessionId && { sessionId, runId }),
            },
          };
        }
        return {
          api: `${api.replace(/\/$/, '')}/assistant/continue`,
          body: {
            action: 'continue',
            workspaceId,
            taskId,
            token,
            results,
            noteId,
            documentState,
            toolDefinitions,
            ...(sessionId && { sessionId, runId }),
          },
        };
      }
      if (sessionId) {
        const message = messages.at(-1);
        if (message?.role !== 'user') throw new Error('A new user prompt is required.');
        return {
          api: `${api.replace(/\/$/, '')}/workspaces/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/messages`,
          body: {
            message: { id: message.id, role: message.role, parts: message.parts },
            noteId: body?.noteId,
            toolDefinitions: body?.toolDefinitions,
          },
        };
      }
      return { body: { ...body, workspaceId, messages } };
    },
  });
}

export async function cancelAssistantTask(
  api: string,
  workspaceId: string,
  taskId: string,
  binding?: { sessionId: string; runId: string }
) {
  await fetchAi(`${api.replace(/\/$/, '')}/assistant/cancel`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await fetchAccessTokenClientSide()}`,
    },
    body: JSON.stringify({ action: 'cancel', workspaceId, taskId, ...binding }),
    keepalive: true,
  });
}
