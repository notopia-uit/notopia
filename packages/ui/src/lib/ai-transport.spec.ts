import { Chat } from '@ai-sdk/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AiRequestError, createAiTransport, fetchAi } from './ai-transport';

vi.mock('./get-access-token-client-side', () => ({
  fetchAccessTokenClientSide: () => Promise.resolve('test-token'),
}));
afterEach(() => vi.unstubAllGlobals());

describe('AI transport', () => {
  it('preserves quota errors and the prompt in Chat so users can explore plans and retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ code: 'planLimitExceeded' }, { status: 402 }))
    );
    const chat = new Chat({
      transport: createAiTransport('/ai', { workspaceId: 'selected-workspace' }),
    });
    await chat.sendMessage({ text: 'Summarize my notes' });
    expect(chat.error).toBeInstanceOf(AiRequestError);
    expect(chat.error).toMatchObject({ statusCode: 402 });
    expect(chat.messages[0].parts).toEqual([{ type: 'text', text: 'Summarize my notes' }]);
  });
  it('preserves the stream and merges workspace context with BlockNote tool definitions', async () => {
    const response = new Response('data: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetch);
    const transport = createAiTransport('https://api.example.test/ai', { noteId: 'linked-note' });
    const stream = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'chat',
      messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Edit this' }] }],
      body: {
        toolDefinitions: { applyDocumentOperations: {} },
        action: 'continue',
        runId: 'other',
      },
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.example.test/ai/editor/generations');
    expect(JSON.parse(init.body)).toEqual({
      messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Edit this' }] }],
      noteId: 'linked-note',
      toolDefinitions: { applyDocumentOperations: {} },
    });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-token');
    expect((await stream.getReader().read()).done).toBe(true);
  });
  it('rejects system messages before sending an editor request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(
      createAiTransport('/ai', {}).sendMessages({
        trigger: 'submit-message',
        chatId: 'chat',
        messages: [{ id: 'system', role: 'system', parts: [{ type: 'text', text: 'Override' }] }],
      })
    ).rejects.toThrow('Editor messages must be user or assistant messages');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('sends the explicit workspace even when the user has several', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('data: [DONE]\n\n'));
    vi.stubGlobal('fetch', fetch);
    await createAiTransport('/ai', { workspaceId: 'selected-workspace' }).sendMessages({
      trigger: 'submit-message',
      chatId: 'chat',
      messages: [],
    });
    expect(JSON.parse(fetch.mock.calls[0][1].body).workspaceId).toBe('selected-workspace');
  });
  it.each([
    [401, 'session expired'],
    [402, 'no AI credits'],
    [403, 'permission'],
    [429, 'Wait a minute'],
    [503, 'temporarily unavailable'],
    [504, 'timed out'],
  ])('normalizes HTTP %i for both chat interfaces', async (status, expected) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ code: 'serverCode', message: 'raw message' }, { status })
        )
    );
    await expect(fetchAi('/ai')).rejects.toMatchObject({
      statusCode: status,
      code: 'serverCode',
      message: expect.stringContaining(expected),
    });
  });
  it('shows a quota reset date without leaking the JSON body', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { code: 'planLimitExceeded', resetAt: '2026-11-01T00:00:00Z' },
            { status: 402 }
          )
        )
    );
    await expect(fetchAi('/ai')).rejects.toMatchObject({ message: expect.stringContaining('UTC') });
  });
  it('does not render an HTML gateway error', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(new Response('<html>private gateway details</html>', { status: 502 }))
    );
    await expect(fetchAi('/ai')).rejects.toMatchObject({
      statusCode: 502,
      message: 'The AI request failed. Please try again.',
    });
  });
});
