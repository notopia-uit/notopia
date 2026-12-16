import { randomUUID } from 'node:crypto';

import { simulateReadableStream, type UIMessage } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';

import type { AssistantTask } from '../src/ai/assistant-task.types';
import { parseAiRequest, parseSessionMessage } from '../src/ai/chat-request.dto';
import { AiRunStatus } from '../src/database/entities/ai-run.entity';
import type { RunBinding } from '../src/sessions/session-runs.service';
import { modelHistory, persistedMessage } from '../src/sessions/session-transcript';
import { createAiServices } from './helpers/ai-services';

const provider = vi.hoisted(() => ({ model: undefined as any }));
vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: () => () => provider.model,
}));
const workspaceId = randomUUID();
const sessionId = randomUUID();
const runId = randomUUID();
const noteId = randomUUID();
const prompt: UIMessage = {
  id: 'new-prompt',
  role: 'user',
  parts: [{ type: 'text', text: 'Please help' }],
};

describe('session content boundary', () => {
  it('accepts only a single new user prompt and rejects replacement history and author spoofing', async () => {
    expect(await parseSessionMessage({ message: prompt })).toEqual({ message: prompt });
    for (const input of [
      { message: prompt, messages: [prompt] },
      { message: { ...prompt, authorUserId: 'other' } },
      { message: { ...prompt, role: 'assistant' } },
      { message: { ...prompt, parts: [{ type: 'text', text: ' ' }] } },
      { message: { ...prompt, parts: [{ type: 'file', url: 'https://example.com' }] } },
      { message: prompt, sessionId: randomUUID() },
    ])
      await expect(parseSessionMessage(input)).rejects.toThrow();
  });

  it('requires paired durable IDs while preserving existing stateless continuation payloads', async () => {
    const cancel = { action: 'cancel', workspaceId, taskId: randomUUID() };
    expect(await parseAiRequest(cancel)).toEqual(cancel);
    await expect(parseAiRequest({ ...cancel, sessionId })).rejects.toThrow();
    await expect(parseAiRequest({ ...cancel, runId })).rejects.toThrow();
    expect(await parseAiRequest({ ...cancel, sessionId, runId })).toMatchObject({
      sessionId,
      runId,
    });
  });

  it('retains public tool outcomes but never task events, metadata or live snapshots', () => {
    const message = persistedMessage({
      id: 'assistant',
      role: 'assistant',
      metadata: { documentState: { secret: true } },
      parts: [
        { type: 'text', text: 'Draft ready' },
        { type: 'data-assistant-continuation', data: { token: 'private' } },
        {
          type: 'tool-applyDocumentOperations',
          toolCallId: 'edit',
          state: 'output-available',
          input: { operations: [], documentState: { snapshot: 'private' } },
          output: { status: 'ok', token: 'private', nested: { api_key: 'private' } },
        },
      ],
    });
    expect(JSON.stringify(message)).not.toContain('private');
    expect(message).not.toHaveProperty('metadata');
    expect(message.parts).toHaveLength(2);
    expect(message.parts[1]).toMatchObject({ output: { status: 'ok', nested: {} } });
  });

  it('uses bounded validated context and omits unresolved saved tools without inventing results', async () => {
    const messages: UIMessage[] = [
      {
        id: 'interrupted',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Unfinished' },
          {
            type: 'tool-openNoteForEditing',
            toolCallId: 'old',
            state: 'input-available',
            input: { noteId },
          },
        ],
      },
      prompt,
    ];
    const context = await modelHistory(messages);
    expect(context[0].parts).toEqual([{ type: 'text', text: 'Unfinished' }]);
    expect(messages[0].parts).toHaveLength(2);
    const large = Array.from({ length: 100 }, (_, index): UIMessage => ({
      id: `old-${index}`,
      role: index % 2 ? 'user' : 'assistant',
      parts: [{ type: 'text', text: 'x'.repeat(10000) }],
    }));
    const bounded = await modelHistory([...large, prompt]);
    expect(bounded.length).toBeLessThan(100);
    expect(Buffer.byteLength(JSON.stringify(bounded))).toBeLessThan(256100);
    expect(bounded.at(-1)?.id).toBe(prompt.id);
    await expect(
      modelHistory([
        {
          ...prompt,
          parts: [{ type: 'data-attached-note', data: { noteId: 'invalid' } }],
        },
      ])
    ).rejects.toThrow();
  });
});

function setup(handoff = false) {
  provider.model = new MockLanguageModelV3({
    doStream: {
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: 'stream-start', warnings: [] },
          ...(handoff
            ? [
                {
                  type: 'tool-call',
                  toolCallId: 'open',
                  toolName: 'openNoteForEditing',
                  input: JSON.stringify({ noteId }),
                },
              ]
            : [
                { type: 'text-start', id: 'text' },
                { type: 'text-delta', id: 'text', delta: 'Answer' },
                { type: 'text-end', id: 'text' },
              ]),
          {
            type: 'finish',
            finishReason: { unified: handoff ? 'tool-calls' : 'stop', raw: 'stop' },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
          },
        ] as any[],
      }),
    },
  });
  const binding: RunBinding = {
    owner: { userId: 'writer', workspaceId, sessionId, runId },
    revision: 1,
    deadline: Date.now() + 60000,
  };
  let status = AiRunStatus.Running;
  const saved: UIMessage[] = [];
  const runs = {
    admit: vi.fn(() => Promise.resolve(binding)),
    history: vi.fn(() => Promise.resolve([prompt])),
    reconcile: vi.fn(() => Promise.resolve()),
    resume: vi.fn((owner) => {
      if (owner.userId !== 'writer') return Promise.reject(new Error('Wrong initiator'));
      return Promise.resolve(binding);
    }),
    checkpoint: vi.fn((_binding, messages: UIMessage[], nextStatus: AiRunStatus) => {
      saved.push(...structuredClone(messages));
      status = nextStatus;
      binding.revision++;
      return Promise.resolve();
    }),
  };
  let task: AssistantTask;
  const tasks = {
    create: vi.fn((owner, promptId, messages, limits, deadline) =>
      Promise.resolve(
        (task = {
          id: randomUUID(),
          owner,
          promptId,
          messages,
          deadline,
          remainingSteps: limits.maxSteps,
          pendingCalls: [],
          state: 'running',
          revision: 0,
        })
      )
    ),
    suspend: vi.fn(() =>
      Promise.resolve({ taskId: task.id, token: 'ticket', expiresAt: task.deadline })
    ),
    finish: vi.fn(() => Promise.resolve()),
    claim: vi.fn(() => Promise.resolve(task)),
  };
  const release = vi.fn((_refund?: boolean) => Promise.resolve());
  const start = vi.fn(() => Promise.resolve());
  const usage = {
    throttle: vi.fn(() => Promise.resolve()),
    reserve: vi.fn(() => Promise.resolve({ start, release })),
    acquireContinuationLease: vi.fn(() => Promise.resolve({ release })),
  };
  const sessions = { authorize: vi.fn(() => Promise.resolve()) };
  const billing = { monthlyCredits: vi.fn(() => Promise.resolve(10)) };
  const service = createAiServices(
    { baseUrl: 'http://unused', apiKey: '', model: 'test' },
    {
      timeoutMs: 60000,
      maxSteps: 3,
      maxOutputTokens: 100,
      concurrentStreams: 2,
      requestsPerMinute: 20,
    },
    {
      getNoteWorkspace: () => Promise.resolve({ id: workspaceId }),
      getNote: () => Promise.resolve({ id: noteId, workspaceId }),
    } as any,
    {} as any,
    {
      permissions: () => Promise.resolve({ canRead: true, canWrite: true }),
      canRead: () => Promise.resolve(true),
    } as any,
    billing as any,
    usage as any,
    tasks as any,
    runs as any,
    sessions as any
  );
  const send = (signal = new AbortController().signal) =>
    service.streamSessionRequest({ message: prompt }, 'writer', workspaceId, sessionId, signal);
  return {
    service,
    send,
    runs,
    tasks,
    usage,
    start,
    release,
    billing,
    binding,
    saved,
    sessions,
    status: () => status,
  };
}

async function consume(stream: ReadableStream | null) {
  const chunks = [];
  for await (const chunk of stream!) chunks.push(chunk);
  return chunks;
}

describe('durable generation orchestration and failure boundaries', () => {
  it('admits before reserving, uses authoritative history and saves completion before stream finish', async () => {
    const harness = setup();
    const stream = await harness.send();
    for await (const chunk of stream!) {
      if (chunk.type === 'finish') expect(harness.status()).toBe(AiRunStatus.Completed);
    }
    expect(harness.runs.admit.mock.invocationCallOrder[0]).toBeLessThan(
      harness.usage.reserve.mock.invocationCallOrder[0]
    );
    expect(harness.tasks.create.mock.calls[0][0]).toEqual(harness.binding.owner);
    expect(harness.tasks.create.mock.calls[0][4]).toBe(harness.binding.deadline);
    expect(
      harness.saved.some((message) =>
        message.parts.some((part) => part.type === 'text' && part.text === 'Answer')
      )
    ).toBe(true);
    expect(harness.release).toHaveBeenCalledWith(false);
  });

  it.each(['history', 'reserve', 'create', 'start'] as const)(
    'records an admitted failure at %s, refunding only a confirmed pre-start reservation',
    async (boundary) => {
      const harness = setup();
      const method =
        boundary === 'history'
          ? harness.runs.history
          : boundary === 'reserve'
            ? harness.usage.reserve
            : boundary === 'create'
              ? harness.tasks.create
              : harness.start;
      method.mockRejectedValueOnce(new Error(boundary));
      await expect(harness.send()).rejects.toThrow(boundary);
      expect(harness.status()).toBe(AiRunStatus.Failed);
      if (boundary === 'create' || boundary === 'start')
        expect(harness.release).toHaveBeenCalledWith(true);
      else expect(harness.release).not.toHaveBeenCalled();
    }
  );

  it('does not reserve or create a task when permission or admission fails', async () => {
    const harness = setup();
    harness.sessions.authorize.mockRejectedValueOnce(new Error('No write'));
    await expect(harness.send()).rejects.toThrow('No write');
    expect(harness.runs.admit).not.toHaveBeenCalled();
    harness.runs.admit.mockRejectedValueOnce(new Error('Active run'));
    await expect(harness.send()).rejects.toThrow('Active run');
    expect(harness.usage.reserve).not.toHaveBeenCalled();
  });

  it.each(['reservation', 'task-creation'] as const)(
    'compensates an admitted run after %s fails without starting generation',
    async (boundary) => {
      const harness = setup();
      if (boundary === 'reservation')
        harness.usage.reserve.mockRejectedValueOnce(new Error('Redis reservation unavailable'));
      else harness.tasks.create.mockRejectedValueOnce(new Error('Redis task unavailable'));

      await expect(harness.send()).rejects.toThrow('Redis');
      expect(harness.runs.admit).toHaveBeenCalledTimes(1);
      expect(harness.status()).toBe(AiRunStatus.Failed);
      expect(harness.start).not.toHaveBeenCalled();
      expect(provider.model.doStreamCalls).toHaveLength(0);
      if (boundary === 'reservation') {
        expect(harness.tasks.create).not.toHaveBeenCalled();
        expect(harness.release).not.toHaveBeenCalled();
      } else expect(harness.release).toHaveBeenCalledExactlyOnceWith(true);
    }
  );

  it.each(['workspace hint', 'missing run', 'wrong initiator'] as const)(
    'rejects a continuation with %s before claiming or acquiring capacity',
    async (boundary) => {
      const harness = setup();
      if (boundary !== 'workspace hint')
        harness.runs.resume.mockRejectedValueOnce(new Error(boundary));
      await expect(
        harness.service.results.resumeRun(
          {
            workspaceId,
            sessionId,
            runId,
            taskId: randomUUID(),
            token: 'ticket',
            results: [
              {
                toolCallId: 'open',
                toolName: 'openNoteForEditing',
                output: { noteId, ready: true },
              },
            ],
          },
          'writer',
          new AbortController().signal,
          boundary === 'workspace hint' ? randomUUID() : undefined
        )
      ).rejects.toThrow();
      expect(harness.tasks.claim).not.toHaveBeenCalled();
      expect(harness.tasks.finish).not.toHaveBeenCalled();
      expect(harness.usage.reserve).not.toHaveBeenCalled();
      expect(harness.usage.acquireContinuationLease).not.toHaveBeenCalled();
      expect(harness.runs.checkpoint).not.toHaveBeenCalled();
      expect(provider.model.doStreamCalls).toHaveLength(0);
    }
  );

  it.each(['partial', 'handoff', 'redis-handoff', 'terminal'] as const)(
    'does not publish a token or saved success after a %s write failure',
    async (boundary) => {
      const harness = setup(boundary.includes('handoff'));
      const original = harness.runs.checkpoint.getMockImplementation()!;
      let injected = false;
      harness.runs.checkpoint.mockImplementation(async (...args) => {
        const status = args[2];
        if (
          !injected &&
          ((boundary === 'partial' && status === AiRunStatus.Running) ||
            (boundary === 'handoff' && status === AiRunStatus.AwaitingClient) ||
            (boundary === 'terminal' && status === AiRunStatus.Completed))
        ) {
          injected = true;
          throw new Error('Persistence failure');
        }
        await original(...args);
      });
      if (boundary === 'redis-handoff')
        harness.tasks.suspend.mockRejectedValueOnce(new Error('Redis offline'));
      const chunks = await consume(await harness.send());
      expect(chunks.some((chunk) => chunk.type === 'data-assistant-continuation')).toBe(false);
      expect(chunks.some((chunk) => chunk.type === 'finish')).toBe(false);
      expect(chunks.some((chunk) => chunk.type === 'error')).toBe(true);
      expect(harness.status()).toBe(AiRunStatus.Failed);
      expect(harness.tasks.finish).toHaveBeenCalled();
      expect(harness.release).toHaveBeenCalledWith(false);
      if (boundary === 'handoff') expect(harness.tasks.suspend).not.toHaveBeenCalled();
    }
  );

  it('persists a handoff before issuing its token and preserves the original deadline', async () => {
    const harness = setup(true);
    for await (const chunk of (await harness.send())!) {
      if (chunk.type === 'data-assistant-continuation') {
        expect(chunk.data).toMatchObject({
          sessionId,
          runId,
          expiresAt: harness.binding.deadline,
        });
        expect(harness.status()).toBe(AiRunStatus.AwaitingClient);
        expect(harness.saved.at(-1)?.parts).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ type: 'tool-openNoteForEditing', state: 'input-available' }),
          ])
        );
      }
    }
    await expect(harness.tasks.suspend.mock.results[0].value).resolves.toMatchObject({
      expiresAt: harness.binding.deadline,
    });
  });

  it('rejects another initiator before claiming a token or acquiring capacity', async () => {
    const harness = setup();
    await expect(
      harness.service.streamRequest(
        {
          action: 'continue',
          workspaceId,
          sessionId,
          runId,
          taskId: randomUUID(),
          token: 'ticket',
          results: [
            { toolCallId: 'open', toolName: 'openNoteForEditing', output: { noteId, ready: true } },
          ],
        },
        'other-writer',
        new AbortController().signal
      )
    ).rejects.toThrow('Wrong initiator');
    expect(harness.tasks.claim).not.toHaveBeenCalled();
    expect(harness.usage.acquireContinuationLease).not.toHaveBeenCalled();
    expect(harness.runs.checkpoint).not.toHaveBeenCalled();
  });

  it('retains a bounded partial answer on disconnect and keeps the started credit', async () => {
    const harness = setup();
    provider.model = new MockLanguageModelV3({
      doStream: ({ abortSignal }) =>
        Promise.resolve({
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: 'stream-start', warnings: [] });
              controller.enqueue({ type: 'text-start', id: 'partial' });
              controller.enqueue({ type: 'text-delta', id: 'partial', delta: 'x'.repeat(9000) });
              abortSignal!.addEventListener('abort', () => controller.error(abortSignal!.reason), {
                once: true,
              });
            },
          }),
        }),
    });
    const abort = new AbortController();
    const chunks = consume(await harness.send(abort.signal));
    await vi.waitFor(() =>
      expect(
        harness.saved.some((message) =>
          message.parts.some((part) => part.type === 'text' && part.text.length === 9000)
        )
      ).toBe(true)
    );
    abort.abort();
    await chunks;
    expect(harness.status()).toBe(AiRunStatus.Cancelled);
    expect(harness.release).toHaveBeenCalledWith(false);
  });

  it('marks an expired task interrupted without starting another model request', async () => {
    const harness = setup();
    harness.binding.deadline = Date.now() - 1;
    const chunks = await consume(await harness.send());
    expect(harness.status()).toBe(AiRunStatus.Interrupted);
    expect(provider.model.doStreamCalls).toHaveLength(0);
    expect(chunks.some((chunk) => chunk.type === 'finish')).toBe(false);
  });

  it('checkpoints a completed server tool before the final answer', async () => {
    const harness = setup();
    const finish = {
      type: 'finish',
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
    };
    provider.model = new MockLanguageModelV3({
      doStream: [
        {
          stream: simulateReadableStream({
            initialDelayInMs: null,
            chunkDelayInMs: null,
            chunks: [
              { type: 'stream-start', warnings: [] },
              {
                type: 'tool-call',
                toolCallId: 'read',
                toolName: 'getNote',
                input: JSON.stringify({ noteId }),
              },
              { ...finish, finishReason: { unified: 'tool-calls', raw: 'tool_calls' } },
            ] as any[],
          }),
        },
        {
          stream: simulateReadableStream({
            initialDelayInMs: null,
            chunkDelayInMs: null,
            chunks: [
              { type: 'stream-start', warnings: [] },
              { type: 'text-start', id: 'answer' },
              { type: 'text-delta', id: 'answer', delta: 'Found note' },
              { type: 'text-end', id: 'answer' },
              finish,
            ] as any[],
          }),
        },
      ],
    });
    await consume(await harness.send());
    expect(
      harness.saved.some((message) =>
        message.parts.some(
          (part) =>
            part.type === 'tool-getNote' && 'state' in part && part.state === 'output-available'
        )
      )
    ).toBe(true);
    expect(harness.status()).toBe(AiRunStatus.Completed);
  });
});
