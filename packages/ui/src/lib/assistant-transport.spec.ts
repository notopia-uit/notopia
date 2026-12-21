import { Chat } from '@ai-sdk/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cancelAssistantTask, createAssistantTransport } from './assistant-transport';

vi.mock('./get-access-token-client-side', () => ({
  fetchAccessTokenClientSide: () => Promise.resolve('test-token'),
}));
afterEach(() => vi.unstubAllGlobals());

const prompt = {
  id: 'new-prompt',
  role: 'user' as const,
  parts: [{ type: 'text' as const, text: 'Hello' }],
};
const request = { trigger: 'submit-message' as const, chatId: 'session', messages: [prompt] };
function mockFetch() {
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response('data: [DONE]\n\n')));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('session assistant transport', () => {
  it('routes continuation results and live context without replacement history', async () => {
    const fetch = mockFetch();
    await createAssistantTransport('/ai', 'workspace').sendMessages({
      ...request,
      body: {
        action: 'continue',
        taskId: 'task',
        token: 'one-shot',
        results: [],
        noteId: 'note',
        documentState: { blocks: [] },
        toolDefinitions: {},
      },
    });
    expect(fetch.mock.calls[0][0]).toBe('/ai/assistant/continue');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      action: 'continue',
      workspaceId: 'workspace',
      taskId: 'task',
      token: 'one-shot',
      results: [],
      noteId: 'note',
      documentState: { blocks: [] },
      toolDefinitions: {},
    });
  });
  it('sends only the new prompt to the session endpoint, not saved history or editor metadata', async () => {
    const fetch = mockFetch();
    await createAssistantTransport('https://api.test/ai', 'workspace', 'session').sendMessages({
      ...request,
      messages: [
        { id: 'old', role: 'assistant', parts: [{ type: 'text', text: 'Saved' }] },
        { ...prompt, metadata: { snapshot: 'private' } },
      ],
      body: { createdBy: 'spoof', documentState: 'private', noteId: 'note' },
    });
    expect(fetch.mock.calls[0][0]).toBe(
      'https://api.test/ai/workspaces/workspace/sessions/session/messages'
    );
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ message: prompt, noteId: 'note' });
  });

  it('uses the continuation endpoint with live run binding and without history', async () => {
    const fetch = mockFetch();
    await createAssistantTransport('/ai', 'workspace', 'session').sendMessages({
      ...request,
      body: {
        action: 'continue',
        taskId: 'task',
        runId: 'run',
        sessionId: 'spoof',
        token: 'ticket',
        results: [],
        documentState: { live: true },
        messages: [prompt],
      },
    });
    expect(fetch.mock.calls[0][0]).toBe('/ai/assistant/continue');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      action: 'continue',
      workspaceId: 'workspace',
      sessionId: 'session',
      runId: 'run',
      taskId: 'task',
      token: 'ticket',
      results: [],
      documentState: { live: true },
    });
    await expect(
      createAssistantTransport('/ai', 'workspace', 'session').sendMessages({
        ...request,
        body: { action: 'continue', taskId: 'task', token: 'ticket' },
      })
    ).rejects.toThrow('live assistant run');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('binds cancellation to the live session/run and retains keepalive', async () => {
    const fetch = mockFetch();
    await cancelAssistantTask('/ai', 'workspace', 'task', { sessionId: 'session', runId: 'run' });
    expect(fetch.mock.calls[0][0]).toBe('/ai/assistant/cancel');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      action: 'cancel',
      workspaceId: 'workspace',
      taskId: 'task',
      sessionId: 'session',
      runId: 'run',
    });
    expect(fetch.mock.calls[0][1].keepalive).toBe(true);
  });

  it('uses the assistant chat endpoint without a mode flag for a browser-memory conversation', async () => {
    const fetch = mockFetch();
    await createAssistantTransport('/ai', 'workspace').sendMessages(request);
    expect(fetch.mock.calls[0][0]).toBe('/ai/assistant/chat');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      workspaceId: 'workspace',
      messages: [prompt],
    });
  });

  it('uses a fresh message ID on an explicit retry rather than resubmitting the rejected ID', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(Response.json({ code: 'planLimitExceeded' }, { status: 402 }))
      );
    vi.stubGlobal('fetch', fetch);
    const chat = new Chat({ transport: createAssistantTransport('/ai', 'workspace', 'session') });
    await chat.sendMessage({ text: 'Try once' });
    await chat.sendMessage({ text: 'Try again' });
    const ids = fetch.mock.calls.map(([, init]) => JSON.parse(init.body).message.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });
});
