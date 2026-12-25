import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { UIMessageChunk } from 'ai';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiController } from '../src/ai/ai.controller';
import { AiService } from '../src/ai/ai.service';
import { usageConfig } from '../src/config.factory';

const workspaceId = '00000000-0000-4000-8000-000000000110';
const taskId = '00000000-0000-4000-8000-000000000111';
const sessionId = '00000000-0000-4000-8000-000000000112';
const prompt = {
  id: 'prompt',
  role: 'user',
  parts: [{ type: 'text', text: 'Hello' }],
};
const continuation = {
  action: 'continue',
  workspaceId,
  taskId,
  token: 'a'.repeat(43),
  results: [
    {
      toolCallId: 'open',
      toolName: 'openNoteForEditing',
      output: { noteId: '00000000-0000-4000-8000-000000000113', ready: true },
    },
  ],
};
const cancellation = { action: 'cancel', workspaceId, taskId };
const approval = {
  workspaceId,
  taskId,
  token: 'a'.repeat(43),
  decisions: [{ id: 'approval', approved: true }],
};

function stream() {
  return Promise.resolve(
    new ReadableStream<UIMessageChunk>({
      start(controller) {
        controller.enqueue({ type: 'start', messageId: 'assistant' });
        controller.enqueue({ type: 'finish' });
        controller.close();
      },
    })
  );
}

const service = {
  streamBlockNoteChat: vi.fn(stream),
  streamAssistantChat: vi.fn(stream),
  continueAssistantTask: vi.fn(stream),
  submitAssistantApproval: vi.fn(stream),
  cancelAssistantTask: vi.fn().mockResolvedValue(undefined),
  streamSessionRequest: vi.fn(stream),
};

@Module({
  controllers: [AiController],
  providers: [
    { provide: AiService, useValue: service },
    { provide: usageConfig.KEY, useValue: { timeoutMs: 10000 } },
  ],
})
class TestModule {}

describe('explicit AI HTTP endpoints', () => {
  let app: INestApplication;
  let origin: string;

  beforeAll(async () => {
    app = await NestFactory.create(TestModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => vi.clearAllMocks());

  function post(path: string, body: unknown, authenticated = true) {
    return fetch(`${origin}/ai${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authenticated && { 'x-forwarded-id': 'user' }),
        'x-workspace-id': workspaceId,
      },
      body: JSON.stringify(body),
    });
  }

  it.each([
    ['/editor/chat', 'streamBlockNoteChat'],
    ['/assistant/chat', 'streamAssistantChat'],
  ] as const)('dispatches %s without a mode flag and streams SSE', async (path, method) => {
    const response = await post(path, { workspaceId, messages: [prompt] });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(await response.text()).toContain('data: [DONE]');
    expect(service[method]).toHaveBeenCalledWith(
      { workspaceId, messages: [prompt] },
      'user',
      expect.any(AbortSignal),
      workspaceId
    );
    expect(service.continueAssistantTask).not.toHaveBeenCalled();
    expect(service.cancelAssistantTask).not.toHaveBeenCalled();
    expect(
      service[method === 'streamBlockNoteChat' ? 'streamAssistantChat' : 'streamBlockNoteChat']
    ).not.toHaveBeenCalled();
  });

  it('continues only through the continuation handler', async () => {
    const response = await post('/assistant/continue', continuation);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    await response.text();
    expect(service.continueAssistantTask).toHaveBeenCalledWith(
      continuation,
      'user',
      expect.any(AbortSignal),
      workspaceId
    );
    expect(service.streamAssistantChat).not.toHaveBeenCalled();
  });

  it('cancels without opening an SSE response', async () => {
    const response = await post('/assistant/cancel', cancellation);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(service.cancelAssistantTask).toHaveBeenCalledWith(cancellation, 'user', workspaceId);
  });

  it('submits decisions only through the approval handler', async () => {
    const response = await post('/assistant/approval', approval);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    await response.text();
    expect(service.submitAssistantApproval).toHaveBeenCalledWith(
      approval,
      'user',
      expect.any(AbortSignal),
      workspaceId
    );
    expect(service.continueAssistantTask).not.toHaveBeenCalled();
    expect(service.streamAssistantChat).not.toHaveBeenCalled();
  });

  it('preserves the saved-session prompt route', async () => {
    const response = await post(`/workspaces/${workspaceId}/sessions/${sessionId}/messages`, {
      message: prompt,
    });
    await response.text();
    expect(service.streamSessionRequest).toHaveBeenCalledWith(
      { message: prompt },
      'user',
      workspaceId,
      sessionId,
      expect.any(AbortSignal),
      workspaceId
    );
  });

  it.each([
    ['/editor/chat', continuation],
    ['/assistant/chat', continuation],
    ['/assistant/chat', { messages: [prompt], assistantMode: true }],
    ['/assistant/continue', cancellation],
    ['/assistant/cancel', continuation],
    ['/assistant/approval', continuation],
    ['/assistant/approval', { ...approval, messages: [prompt] }],
    [
      '/assistant/approval',
      { ...approval, decisions: [...approval.decisions, ...approval.decisions] },
    ],
    ['/assistant/approval', { ...approval, sessionId }],
  ])('rejects a mismatched request on %s', async (path, body) => {
    const response = await post(path, body);
    expect(response.status).toBe(400);
    await response.text();
    for (const handler of Object.values(service)) expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    '/editor/chat',
    '/assistant/chat',
    '/assistant/continue',
    '/assistant/cancel',
    '/assistant/approval',
  ])('requires gateway identity on %s', async (path) => {
    const response = await post(path, {}, false);
    expect(response.status).toBe(401);
    await response.text();
    for (const handler of Object.values(service)) expect(handler).not.toHaveBeenCalled();
  });

  it('removes the multiplexed root route', async () => {
    const response = await post('', { messages: [prompt] });
    expect(response.status).toBe(404);
    await response.text();
  });
});
