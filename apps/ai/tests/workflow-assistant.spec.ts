import { randomUUID } from 'node:crypto';

import type { UIMessage, UIMessageChunk } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';

import type { AssistantWorkflowInput } from '../src/workflow/assistant-state';
import { sensitiveProof } from './fixtures/sensitive-tool';

const fixture = vi.hoisted(() => ({
  resources: undefined as any,
  execute: undefined as any,
  chunks: new Map<string, unknown[]>(),
  events: [] as string[],
}));
vi.mock('workflow', () => ({
  FatalError: class extends Error {},
  getWritable: ({ namespace = 'public' } = {}) => ({
    getWriter: () => ({
      write(value: unknown) {
        fixture.events.push(`write:${namespace}`);
        const chunks = fixture.chunks.get(namespace) ?? [];
        chunks.push(structuredClone(value));
        fixture.chunks.set(namespace, chunks);
        return Promise.resolve();
      },
      close: () => Promise.resolve(),
      releaseLock() {},
    }),
    close: () => Promise.resolve(),
  }),
}));
vi.mock('../src/workflow/assistant-resources', () => ({
  assistantResources: () => Promise.resolve(fixture.resources),
}));
vi.mock('../src/ai/tools/create-tools', () => ({
  createAssistantTools: () => ({ sensitiveProof: sensitiveProof(fixture.execute) }),
}));

import { resumeAssistant } from '../src/workflow/steps/checkpoint.workflow';
import { generateAssistant } from '../src/workflow/steps/generate.workflow';

const finish = (tools = false) => ({
  type: 'finish' as const,
  finishReason: { unified: tools ? ('tool-calls' as const) : ('stop' as const), raw: undefined },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
});

function setup(calls = 1) {
  fixture.chunks.clear();
  fixture.events = [];
  fixture.execute = vi.fn((input) => Promise.resolve(input));
  const prompt: UIMessage = {
    id: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text: 'Run the test tool' }],
  };
  const owner = {
    userId: 'writer',
    workspaceId: randomUUID(),
    sessionId: randomUUID(),
    runId: randomUUID(),
  };
  const input: AssistantWorkflowInput = {
    owner,
    promptId: prompt.id,
    messages: [prompt],
    deadline: Date.now() + 60000,
    remainingSteps: 10,
  };
  const binding = { owner, deadline: input.deadline, revision: 0 };
  let modelCalls = 0;
  const model = new MockLanguageModelV3({
    doStream: () =>
      Promise.resolve({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            if (modelCalls++ === 0) {
              for (let i = 0; i < calls; i++)
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: `call-${i}`,
                  toolName: 'sensitiveProof',
                  input: JSON.stringify({ value: 'exact-input' }),
                });
              controller.enqueue(finish(true));
            } else {
              controller.enqueue({ type: 'text-start', id: 'answer' });
              controller.enqueue({ type: 'text-delta', id: 'answer', delta: 'Done' });
              controller.enqueue({ type: 'text-end', id: 'answer' });
              controller.enqueue(finish());
            }
            controller.close();
          },
        }),
      }),
  });
  fixture.resources = {
    config: { maxOutputTokens: 100 },
    model,
    context: {
      ...owner,
      abortSignal: new AbortController().signal,
      authorization: {
        permissions: vi.fn(() => Promise.resolve({ canRead: true, canWrite: true })),
      },
    },
    bindings: {
      requireExecution: vi.fn(() => Promise.resolve({ ...binding })),
      pending: vi.fn((_owner, revision) => {
        fixture.events.push('pending');
        binding.revision = revision + 1;
        return Promise.resolve({ revision: binding.revision });
      }),
    },
    runs: {
      checkpoint: vi.fn((current) => {
        current.revision++;
        binding.revision = current.revision;
        return Promise.resolve();
      }),
    },
    usage: {
      acquireContinuationLease: vi.fn(() =>
        Promise.resolve({
          release: vi.fn(() => {
            fixture.events.push('release');
            return Promise.resolve();
          }),
        })
      ),
    },
    close: vi.fn(() => Promise.resolve()),
  };
  return { input, model, resources: fixture.resources };
}

describe('durable assistant generation segments', () => {
  it.each([false, true])(
    'persists native approval before publishing and resumes approved=%s',
    async (approved) => {
      const { input, model, resources } = setup();
      const first = await generateAssistant(
        input,
        'world-run',
        'private-hook',
        new AbortController().signal
      );
      expect(first).toHaveProperty('wait');
      if (!('wait' in first)) throw new Error('Expected approval');
      expect(fixture.execute).not.toHaveBeenCalled();
      expect(first.wait.state.remainingSteps).toBe(9);
      expect(first.wait.state.deadline).toBe(input.deadline);
      const chunks = fixture.chunks.get('public') as UIMessageChunk[];
      expect(chunks.some((chunk) => chunk.type === 'tool-approval-request')).toBe(true);
      expect(JSON.stringify(chunks)).not.toContain('private-hook');
      const published = fixture.events.findIndex(
        (event, index) =>
          event === 'write:public' && index > fixture.events.indexOf('write:wait:call-0')
      );
      expect(fixture.events.indexOf('pending')).toBeLessThan(published);
      const resumed = await resumeAssistant(first.wait, 'world-run', {
        kind: 'approval',
        approvalId: first.wait.approval!.approvalId,
        approved,
      });
      expect(resumed.consumedCalls).toEqual(['call-0']);
      const second = await generateAssistant(
        resumed,
        'world-run',
        'private-next-hook',
        new AbortController().signal
      );
      expect(second).toMatchObject({ outcome: 'completed', finish: { type: 'finish' } });
      expect(
        (fixture.chunks.get('public') as UIMessageChunk[]).filter(
          (chunk) => chunk.type === 'finish'
        )
      ).toHaveLength(1);
      expect(fixture.execute).toHaveBeenCalledTimes(approved ? 1 : 0);
      expect(model.doStreamCalls).toHaveLength(2);
      expect(resources.usage.acquireContinuationLease).toHaveBeenCalledTimes(2);
      expect(fixture.events.filter((event) => event === 'release')).toHaveLength(2);
    }
  );

  it('fails closed before publishing multiple simultaneous approvals', async () => {
    const { input } = setup(2);
    expect(
      await generateAssistant(input, 'world-run', 'private-hook', new AbortController().signal)
    ).toMatchObject({ outcome: 'failed' });
    expect(
      (fixture.chunks.get('public') as UIMessageChunk[]).some(
        (chunk) => chunk.type === 'tool-approval-request'
      )
    ).toBe(false);
    expect(fixture.execute).not.toHaveBeenCalled();
  });

  it('does not acquire a lease or execute when application binding/access is fenced', async () => {
    const { input, resources } = setup();
    resources.bindings.requireExecution.mockRejectedValue(new Error('Cancelled'));
    await expect(
      generateAssistant(input, 'world-run', 'private-hook', new AbortController().signal)
    ).rejects.toThrow('Cancelled');
    expect(resources.usage.acquireContinuationLease).not.toHaveBeenCalled();
    expect(fixture.execute).not.toHaveBeenCalled();
  });

  it('settles provider I/O before releasing capacity after Stop', async () => {
    const { input, resources } = setup();
    const started = Promise.withResolvers<void>();
    resources.model = new MockLanguageModelV3({
      doStream: ({ abortSignal }) =>
        new Promise((_resolve, reject) => {
          started.resolve();
          abortSignal!.addEventListener(
            'abort',
            () => {
              fixture.events.push('provider-settled');
              reject(new Error('Provider aborted'));
            },
            { once: true }
          );
        }),
    });
    const abort = new AbortController();
    const generation = generateAssistant(input, 'world-run', 'private-hook', abort.signal);
    await started.promise;
    abort.abort();
    expect(await generation).toEqual({ outcome: 'cancelled' });
    expect(fixture.events.indexOf('provider-settled')).toBeLessThan(
      fixture.events.indexOf('release')
    );
  });

  it('rejects stale decisions and exhausted waits without executing', async () => {
    const { input } = setup();
    const first = await generateAssistant(
      input,
      'world-run',
      'private-hook',
      new AbortController().signal
    );
    if (!('wait' in first)) throw new Error('Expected approval');
    await expect(
      resumeAssistant(first.wait, 'world-run', {
        kind: 'approval',
        approvalId: 'forged',
        approved: true,
      })
    ).rejects.toThrow('does not match');
    expect(fixture.execute).not.toHaveBeenCalled();
    expect(
      await generateAssistant(
        { ...input, remainingSteps: 1 },
        'world-run',
        'private-hook',
        new AbortController().signal
      )
    ).toMatchObject({ outcome: 'completed' });
    // A new tool-producing model cannot offer an approval beyond the last allowed step.
    const next = setup();
    expect(
      await generateAssistant(
        { ...next.input, remainingSteps: 1 },
        'world-run',
        'private-hook',
        new AbortController().signal
      )
    ).toMatchObject({ outcome: 'failed' });
  });
});
