import { cancelAiSessionRun, createAiSession } from '@notopia-uit/api-gen';
import type { CreateAiSessionRunData, SubmitAiClientActionResultData } from '@notopia-uit/api-gen';
import { createClient } from '@notopia-uit/api-gen/client';
import { DefaultChatTransport } from 'ai';

import { fetchAi } from '../ai-transport';
import { fetchAccessTokenClientSide } from '../get-access-token-client-side';

export function createAssistantTransport(api: string, workspaceId: string, sessionId?: string) {
  const root = api.replace(/\/$/, '');
  const client = createAssistantClient(root);
  let currentSession = sessionId;
  let creating: Promise<string> | undefined;
  const ensureSession = () => {
    if (currentSession) return Promise.resolve(currentSession);
    if (!creating) {
      creating = createAiSession({
        client,
        path: { workspaceId },
        body: {},
        throwOnError: true,
      })
        .then(({ data }) => {
          currentSession = data.id;
          return currentSession;
        })
        .finally(() => {
          creating = undefined;
        });
    }
    return creating;
  };
  const sessionUrl = (id: string) =>
    `${root}/workspaces/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(id)}`;
  return new DefaultChatTransport({
    api,
    headers: async () => ({ Authorization: `Bearer ${await fetchAccessTokenClientSide()}` }),
    fetch: (input, init) => {
      init?.signal?.throwIfAborted();
      return fetchAi(input, init);
    },
    prepareSendMessagesRequest: async ({ messages, body }) => {
      if (body?.action === 'continue') {
        const { taskId, token, results, noteId, documentState, toolDefinitions, runId } = body;
        if (
          !currentSession ||
          typeof runId !== 'string' ||
          !runId ||
          body.sessionId !== currentSession
        )
          throw new Error('The live assistant run is missing.');
        return {
          api: `${sessionUrl(currentSession)}/runs/${encodeURIComponent(runId)}/client-results`,
          body: {
            taskId,
            token,
            results,
            noteId,
            documentState,
            toolDefinitions,
          } satisfies SubmitAiClientActionResultData['body'],
        };
      }
      const message = messages.at(-1);
      if (message?.role !== 'user') throw new Error('A new user prompt is required.');
      const parts = message.parts.map((part) => {
        if (part.type === 'text') return { type: part.type, text: part.text };
        if (
          part.type === 'data-attached-note' &&
          typeof part.data === 'object' &&
          part.data !== null &&
          'noteId' in part.data &&
          typeof part.data.noteId === 'string' &&
          'name' in part.data &&
          typeof part.data.name === 'string'
        )
          return {
            type: 'data-attached-note' as const,
            data: { noteId: part.data.noteId, name: part.data.name },
          };
        throw new Error('This assistant prompt contains an unsupported message part.');
      });
      const id = await ensureSession();
      return {
        api: `${sessionUrl(id)}/runs`,
        body: {
          message: { id: message.id, role: message.role, parts },
          noteId: body?.noteId,
          toolDefinitions: body?.toolDefinitions,
        } satisfies CreateAiSessionRunData['body'],
      };
    },
  });
}

export async function cancelAssistantTask(
  api: string,
  workspaceId: string,
  taskId: string,
  binding: { sessionId: string; runId: string }
) {
  await cancelAiSessionRun({
    client: createAssistantClient(api.replace(/\/$/, '')),
    path: { workspaceId, ...binding },
    body: { taskId },
    keepalive: true,
    throwOnError: true,
  });
}

function createAssistantClient(api: string) {
  return createClient({
    baseUrl: api.replace(/\/ai$/, ''),
    auth: fetchAccessTokenClientSide,
    fetch: fetchAi,
  });
}
