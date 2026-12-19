import { cancelAiSessionRun, createAiSession } from '@notopia-uit/api-gen';
import type { CreateAiSessionRunData, SubmitAiClientActionResultData } from '@notopia-uit/api-gen';
import { createClient } from '@notopia-uit/api-gen/client';
import { DefaultChatTransport, type UIMessage } from 'ai';

import { fetchAi } from '../ai-transport';
import { fetchAccessTokenClientSide } from '../get-access-token-client-side';
import type { ApprovalDecision } from './approvals/approval-response';

export function createAssistantTransport(
  api: string,
  workspaceId: string,
  sessionId?: string,
  approvalRequest?: (
    messages: UIMessage[],
    sessionId: string | undefined
  ) => ApprovalDecision | undefined
) {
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
  const transport = new DefaultChatTransport({
    api,
    headers: async () => ({ Authorization: `Bearer ${await fetchAccessTokenClientSide()}` }),
    fetch: (input, init) => {
      init?.signal?.throwIfAborted();
      return fetchAi(input, init);
    },
    prepareSendMessagesRequest: async ({ messages, body }) => {
      if (body?.action !== 'continue') {
        const decision = approvalRequest?.(messages, currentSession);
        if (decision) {
          if (!currentSession) throw new Error('The live assistant session is missing.');
          return {
            api: `${sessionUrl(currentSession)}/runs`,
            body: {
              runId: decision.runId,
              taskId: decision.taskId,
              approvalId: decision.approvalId,
              approved: decision.approved,
            } satisfies CreateAiSessionRunData['body'],
          };
        }
      }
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
  return {
    // Reconnection is display-only via run observations/history, never executable SDK replay.
    reconnectToStream: () => Promise.resolve(null),
    async sendMessages(options: Parameters<typeof transport.sendMessages>[0]) {
      const signal = options.abortSignal;
      if (!signal) return transport.sendMessages(options);
      signal.throwIfAborted();
      const stopped = Promise.withResolvers<never>();
      const onAbort = () => stopped.reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        // Auth preparation may outlive Stop; settle the SDK request without allowing a late fetch.
        return await Promise.race([transport.sendMessages(options), stopped.promise]);
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    },
  };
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
