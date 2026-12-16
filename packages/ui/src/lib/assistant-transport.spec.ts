import { Chat } from '@ai-sdk/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cancelAssistantTask, createAssistantTransport } from './assistant/transport';

vi.mock('./get-access-token-client-side', () => ({
  fetchAccessTokenClientSide: () => Promise.resolve('test-token'),
}));
afterEach(() => vi.unstubAllGlobals());

const api = 'https://api.test/ai';
const prompt = {
  id: 'new-prompt',
  role: 'user' as const,
  parts: [{ type: 'text' as const, text: 'Hello' }],
};
const request = { trigger: 'submit-message' as const, chatId: 'session', messages: [prompt] };
function mockFetch() {
  const calls: { url: string; body: unknown; keepalive: boolean; auth: string | null }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    calls.push({
      url: req.url,
      body: await req.json(),
      keepalive: req.keepalive,
      auth: req.headers.get('Authorization'),
    });
    if (req.url.endsWith('/cancel')) return new Response(null, { status: 204 });
    if (req.url.endsWith('/sessions')) return Response.json({ id: 'created' });
    return new Response('data: [DONE]\n\n');
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

describe('session assistant transport', () => {
  it('rejects an SDK-native approval submission without a live runner fence', async () => {
    const calls = mockFetch();
    await expect(
      createAssistantTransport(api, 'workspace', 'session').sendMessages({
        ...request,
        messages: [
          prompt,
          {
            id: 'pending-approval',
            role: 'assistant',
            parts: [
              {
                type: 'tool-sensitiveProof',
                toolCallId: 'call',
                state: 'approval-responded',
                input: { target: 'note' },
                approval: { id: 'approval', approved: true },
              },
            ],
          },
        ],
      })
    ).rejects.toThrow('A new user prompt is required');
    expect(calls).toHaveLength(0);
  });
  it('validates prompt parts before creating a session and preserves attached-note data', async () => {
    const calls = mockFetch();
    const transport = createAssistantTransport(api, 'workspace');
    await expect(
      transport.sendMessages({
        ...request,
        messages: [
          {
            ...prompt,
            parts: [{ type: 'file', mediaType: 'image/png', url: 'https://example.test/image' }],
          },
        ],
      })
    ).rejects.toThrow('unsupported message part');
    expect(calls).toHaveLength(0);
    const attached = {
      type: 'data-attached-note' as const,
      data: { noteId: 'note', name: 'Note' },
    };
    await transport.sendMessages({
      ...request,
      messages: [{ ...prompt, parts: [...prompt.parts, attached] }],
    });
    expect(calls[1].body).toEqual({ message: { ...prompt, parts: [...prompt.parts, attached] } });
  });
  it('sends only the new prompt to runs, not saved history or editor metadata', async () => {
    const calls = mockFetch();
    await createAssistantTransport(api, 'workspace', 'session').sendMessages({
      ...request,
      messages: [
        { id: 'old', role: 'assistant', parts: [{ type: 'text', text: 'Saved' }] },
        { ...prompt, metadata: { snapshot: 'private' } },
      ],
      body: { createdBy: 'spoof', documentState: 'private', noteId: 'note' },
    });
    expect(calls).toEqual([
      {
        url: `${api}/workspaces/workspace/sessions/session/runs`,
        body: { message: prompt, noteId: 'note' },
        keepalive: false,
        auth: 'Bearer test-token',
      },
    ]);
  });

  it('routes exact continuation results by the original session/run without replacement history', async () => {
    const calls = mockFetch();
    const transport = createAssistantTransport(api, 'workspace', 'session');
    await transport.sendMessages({
      ...request,
      body: {
        action: 'continue',
        taskId: 'task',
        runId: 'run',
        sessionId: 'session',
        token: 'ticket',
        results: [
          {
            toolCallId: 'call',
            toolName: 'openNoteForEditing',
            output: { noteId: 'note', ready: true },
          },
        ],
        documentState: { live: true },
        messages: [prompt],
        workspaceId: 'spoof',
      },
    });
    expect(calls[0].url).toBe(
      `${api}/workspaces/workspace/sessions/session/runs/run/client-results`
    );
    expect(calls[0].body).toEqual({
      taskId: 'task',
      token: 'ticket',
      results: [
        {
          toolCallId: 'call',
          toolName: 'openNoteForEditing',
          output: { noteId: 'note', ready: true },
        },
      ],
      documentState: { live: true },
    });
    for (const body of [
      { action: 'continue', taskId: 'task', token: 'ticket' },
      { action: 'continue', runId: 'run', sessionId: 'other' },
    ]) {
      await expect(transport.sendMessages({ ...request, body })).rejects.toThrow(
        'live assistant run'
      );
    }
    expect(calls).toHaveLength(1);
  });

  it('uses generated cancellation with the live path and keepalive, not a multiplexed body', async () => {
    const calls = mockFetch();
    await cancelAssistantTask(api, 'workspace', 'task', { sessionId: 'session', runId: 'run' });
    expect(calls).toEqual([
      {
        url: `${api}/workspaces/workspace/sessions/session/runs/run/cancel`,
        body: { taskId: 'task' },
        keepalive: true,
        auth: 'Bearer test-token',
      },
    ]);
  });

  it('creates no session during initialization and shares one creation across concurrent first sends', async () => {
    const calls = mockFetch();
    const transport = createAssistantTransport(api, 'workspace');
    expect(calls).toHaveLength(0);
    await Promise.all([transport.sendMessages(request), transport.sendMessages(request)]);
    expect(calls.filter((call) => call.url.endsWith('/sessions'))).toHaveLength(1);
    expect(calls.filter((call) => call.url.endsWith('/created/runs'))).toHaveLength(2);
    await transport.sendMessages(request);
    expect(calls.filter((call) => call.url.endsWith('/sessions'))).toHaveLength(1);
    await transport.sendMessages({
      ...request,
      body: {
        action: 'continue',
        sessionId: 'created',
        runId: 'run',
        taskId: 'task',
        token: 'ticket',
        results: [],
      },
    });
    expect(calls.at(-1)?.url).toBe(
      `${api}/workspaces/workspace/sessions/created/runs/run/client-results`
    );
  });

  it('does not admit a run when session creation fails and permits an explicit retry', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ code: 'forbidden' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ id: 'created' }))
      .mockResolvedValueOnce(new Response('data: [DONE]\n\n'));
    vi.stubGlobal('fetch', fetch);
    const transport = createAssistantTransport(api, 'workspace');
    await expect(transport.sendMessages(request)).rejects.toMatchObject({ statusCode: 403 });
    expect(fetch).toHaveBeenCalledTimes(1);
    await transport.sendMessages(request);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not admit a run after Stop while session creation is still pending', async () => {
    let created!: (response: Response) => void;
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          created = resolve;
        })
    );
    vi.stubGlobal('fetch', fetch);
    const abort = new AbortController();
    const sending = createAssistantTransport(api, 'workspace').sendMessages({
      ...request,
      abortSignal: abort.signal,
    });
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    abort.abort();
    created(Response.json({ id: 'created' }));
    await expect(sending).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses fresh message IDs for explicit retries and preserves normalized errors', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_input, init) => {
        calls.push(JSON.parse(init.body).message.id);
        return Promise.resolve(Response.json({ code: 'planLimitExceeded' }, { status: 402 }));
      })
    );
    const chat = new Chat({ transport: createAssistantTransport(api, 'workspace', 'session') });
    await chat.sendMessage({ text: 'Try once' });
    await chat.sendMessage({ text: 'Try again' });
    expect(calls).toHaveLength(2);
    expect(calls[0]).not.toBe(calls[1]);
    expect(chat.error).toMatchObject({ statusCode: 402 });
  });
});
