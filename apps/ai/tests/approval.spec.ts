import { createHash, randomUUID } from 'node:crypto';

import { type UIMessage, type UIMessageChunk } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';

import { migrations } from '../database/migrations';
import { applyApprovalDecision } from '../src/ai/approval/approval-response';
import type { AssistantTask } from '../src/ai/assistant-task.types';
import { AiError } from '../src/common/ai-error';
import { AiMessageEntity } from '../src/database/entities/ai-message.entity';
import { AiRunEntity } from '../src/database/entities/ai-run.entity';
import { AiRunStatus } from '../src/database/entities/ai-run.entity';
import { AiSessionEntity } from '../src/database/entities/ai-session.entity';
import { SessionRunsService } from '../src/sessions/session-runs.service';
import { persistedMessage, modelHistory } from '../src/sessions/session-transcript';
import { SessionsService } from '../src/sessions/sessions.service';
import { AssistantTaskService } from '../src/usage/assistant-task.service';
import { UsageService } from '../src/usage/usage.service';
import { sensitiveProof } from './fixtures/sensitive-tool';
import { createAiServices } from './helpers/ai-services';

const provider = vi.hoisted(() => ({
  model: undefined as any,
  execute: undefined as any,
}));
vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: () => () => provider.model,
}));
vi.mock('../src/ai/tools/create-tools', async (original) => ({
  ...(await original<typeof import('../src/ai/tools/create-tools')>()),
  createAssistantTools: () => ({ sensitiveProof: sensitiveProof(provider.execute) }),
}));

const finish = (toolCall: boolean) => ({
  type: 'finish' as const,
  finishReason: { unified: toolCall ? ('tool-calls' as const) : ('stop' as const), raw: undefined },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
});

function setup(
  options: {
    calls?: number;
    repeat?: boolean;
    providerFailure?: boolean;
    dependencies?: {
      usage: UsageService;
      tasks: AssistantTaskService;
      runs: SessionRunsService;
      sessions: SessionsService;
      workspaceId: string;
      sessionId: string;
      config: any;
    };
  } = {}
) {
  const workspaceId = randomUUID();
  const sessionId = randomUUID();
  const runId = randomUUID();
  const owner = { userId: 'writer', workspaceId, sessionId, runId };
  const binding = { owner, revision: 0, deadline: Date.now() + 60000 };
  const prompt: UIMessage = {
    id: randomUUID(),
    role: 'user',
    parts: [{ type: 'text', text: 'Run the test action' }],
  };
  let task: AssistantTask;
  let status = AiRunStatus.Running;
  let revoked = false;
  const denied = () => new AiError(409, 'approvalNotPending', 'No approval is pending.');
  const tasks = {
    create: vi.fn((scope, promptId, messages, limits, deadline) => {
      task = {
        id: randomUUID(),
        owner: scope,
        promptId,
        messages,
        deadline,
        remainingSteps: limits.maxSteps,
        pendingCalls: [],
        state: 'running',
        revision: 0,
      };
      return Promise.resolve(structuredClone(task));
    }),
    registerApproval: vi.fn((_id, revision, messages, pending, steps) => {
      if (task.state !== 'running' || task.revision !== revision) throw denied();
      task = {
        ...task,
        messages: structuredClone(messages),
        pendingApproval: pending,
        state: 'awaiting-approval',
        remainingSteps: task.remainingSteps - steps,
        revision: revision + 1,
      };
      return Promise.resolve(structuredClone(task));
    }),
    pendingApproval: vi.fn((scope, _id, decision) => {
      if (scope.userId !== owner.userId || scope.workspaceId !== workspaceId) throw denied();
      const previous = task.approvalDecisions?.[decision.approvalId];
      if (previous !== undefined)
        throw new AiError(
          409,
          previous === decision.approved ? 'approvalAlreadyApplied' : 'approvalDecisionConflict',
          'Consumed'
        );
      if (task.state !== 'awaiting-approval') throw denied();
      return Promise.resolve(structuredClone(task));
    }),
    claimApproval: vi.fn((_scope, _id, revision, id, approved) => {
      if (
        task.state !== 'awaiting-approval' ||
        task.revision !== revision ||
        task.pendingApproval?.approvalId !== id
      )
        throw denied();
      task = {
        ...task,
        state: 'running',
        revision: revision + 1,
        approvalDecisions: { ...task.approvalDecisions, [id]: approved },
      };
      return Promise.resolve(structuredClone(task));
    }),
    assertApprovalExecution: vi.fn((claimed, callId) => {
      if (
        task.state !== 'running' ||
        task.revision !== claimed.revision ||
        task.pendingApproval?.toolCallId !== callId
      )
        throw denied();
      return Promise.resolve();
    }),
    finish: vi.fn((_owner, _id, outcome) => {
      task = { ...task, state: outcome, revision: task.revision + 1, pendingApproval: undefined };
      return Promise.resolve();
    }),
  };
  const runs = {
    admit: vi.fn(() => Promise.resolve(binding)),
    history: vi.fn(() => Promise.resolve([prompt])),
    reconcile: vi.fn(() => Promise.resolve()),
    controlBinding: vi.fn((scope) => {
      if (scope.userId !== owner.userId) throw new AiError(403, 'forbidden', 'Initiator only');
      return Promise.resolve(binding);
    }),
    resume: vi.fn(() => Promise.resolve(binding)),
    checkpoint: vi.fn((_binding, _messages, next) => {
      status = next;
      binding.revision++;
      return Promise.resolve();
    }),
  };
  const release = vi.fn(() => Promise.resolve());
  const usage = {
    throttle: vi.fn(() => Promise.resolve()),
    reserve: vi.fn(() => Promise.resolve({ start: vi.fn(() => Promise.resolve()), release })),
    acquireContinuationLease: vi.fn(() => Promise.resolve({ release })),
  };
  const permissions = vi.fn(() => Promise.resolve({ canRead: !revoked, canWrite: !revoked }));
  const sessions = {
    authorize: vi.fn(() => {
      if (revoked) throw new AiError(403, 'forbidden', 'Access revoked');
      return Promise.resolve();
    }),
  };
  const billing = { monthlyCredits: vi.fn(() => Promise.resolve(10)) };
  const execute = vi.fn((input) => Promise.resolve(input));
  provider.execute = execute;
  const model = new MockLanguageModelV3({
    doStream: () => {
      if (options.providerFailure && model.doStreamCalls.length > 1)
        return Promise.reject(new Error('Provider unavailable after decision consumption'));
      const requested =
        model.doStreamCalls.length === 1 || (options.repeat && model.doStreamCalls.length === 2);
      const round = model.doStreamCalls.length;
      return Promise.resolve({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            if (requested) {
              for (let index = 0; index < (options.calls ?? 1); index++) {
                controller.enqueue({
                  type: 'tool-call',
                  toolName: 'sensitiveProof',
                  toolCallId: `call-${round}-${index}`,
                  input: JSON.stringify({ value: ` exact-input-${round} ` }),
                });
              }
            } else {
              controller.enqueue({ type: 'text-start', id: 'answer' });
              controller.enqueue({ type: 'text-delta', id: 'answer', delta: 'Done' });
              controller.enqueue({ type: 'text-end', id: 'answer' });
            }
            controller.enqueue(finish(Boolean(requested)));
            controller.close();
          },
        }),
      });
    },
  });
  provider.model = model;
  const service = createAiServices(
    { baseUrl: 'http://unused', apiKey: '', model: 'test' },
    options.dependencies?.config ?? {
      timeoutMs: 60000,
      maxSteps: 5,
      maxOutputTokens: 100,
      concurrentStreams: 2,
      requestsPerMinute: 20,
    },
    {} as any,
    {} as any,
    { permissions, canRead: () => Promise.resolve(!revoked) } as any,
    billing as any,
    options.dependencies?.usage ?? (usage as any),
    options.dependencies?.tasks ?? (tasks as any),
    options.dependencies?.runs ?? (runs as any),
    options.dependencies?.sessions ?? (sessions as any)
  );
  const send = () =>
    service.admission.createRun(
      { message: prompt },
      owner.userId,
      workspaceId,
      sessionId,
      new AbortController().signal
    );
  const decide = (
    approved: boolean,
    userId = owner.userId,
    signal = new AbortController().signal
  ) =>
    service.approval!.resumeRun(
      {
        workspaceId,
        sessionId,
        runId,
        taskId: task.id,
        approvalId: task.pendingApproval!.approvalId,
        approved,
      },
      userId,
      signal
    );
  return {
    service,
    send,
    decide,
    tasks,
    runs,
    usage,
    billing,
    execute,
    model,
    release,
    task: () => task,
    status: () => status,
    revoke: () => {
      revoked = true;
    },
    owner,
  };
}

const drain = (stream: ReadableStream<UIMessageChunk>) => Array.fromAsync(stream);

describe('native backend approval orchestration', () => {
  it('supports successive single approvals while retaining cumulative steps and the original deadline', async () => {
    const h = setup({ repeat: true });
    await drain(await h.send());
    const first = h.task().pendingApproval!.approvalId;
    const deadline = h.task().deadline;
    await drain(await h.decide(true));
    expect(h.task().state).toBe('awaiting-approval');
    expect(h.task().pendingApproval!.approvalId).not.toBe(first);
    expect(h.task().approvalDecisions?.[first]).toBe(true);
    expect(h.task().remainingSteps).toBe(3);
    await drain(await h.decide(false));
    expect(h.status()).toBe(AiRunStatus.Completed);
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.model.doStreamCalls).toHaveLength(3);
    expect(h.task().deadline).toBe(deadline);
    expect(h.usage.reserve).toHaveBeenCalledTimes(1);
  });

  it('fences execution when Stop wins after claim but before the approved executor starts', async () => {
    const h = setup();
    await drain(await h.send());
    h.usage.acquireContinuationLease.mockImplementationOnce(async () => {
      await h.tasks.finish(h.owner, h.task().id, 'cancelled');
      return { release: h.release };
    });
    await drain(await h.decide(true));
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('terminates after provider failure without replaying the consumed approved execution', async () => {
    const h = setup({ providerFailure: true });
    await drain(await h.send());
    const chunks = await drain(await h.decide(true));
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(true);
    expect(h.task().state).toBe('failed');
    expect(h.execute).toHaveBeenCalledTimes(1);
    expect(h.usage.reserve).toHaveBeenCalledTimes(1);
    expect(h.usage.acquireContinuationLease).toHaveBeenCalledTimes(1);
  });

  it
    .skipIf(!process.env.AI_TEST_POSTGRES_URL || !process.env.AI_TEST_REDIS_URL)
    .each([true, false])(
    'continues approved=%s across service instances with real Redis/Postgres and one credit',
    async (approved) => {
      const database = `ai_approval_${randomUUID().replaceAll('-', '')}`;
      const admin = new DataSource({ type: 'postgres', url: process.env.AI_TEST_POSTGRES_URL });
      const redis = new Redis(process.env.AI_TEST_REDIS_URL!);
      const workspaceId = randomUUID();
      const config = {
        redisUrl: process.env.AI_TEST_REDIS_URL!,
        timeoutMs: 60000,
        maxSteps: 5,
        maxOutputTokens: 100,
        requestsPerMinute: 100,
        concurrentStreams: 2,
      };
      const usage = new UsageService(config);
      let datasource: DataSource | undefined;
      let taskId: string | undefined;
      let created = false;
      try {
        await admin.initialize();
        await admin.query(`CREATE DATABASE "${database}"`);
        created = true;
        const url = new URL(process.env.AI_TEST_POSTGRES_URL!);
        url.pathname = `/${database}`;
        datasource = new DataSource({
          type: 'postgres',
          url: url.toString(),
          entities: [AiSessionEntity, AiRunEntity, AiMessageEntity],
          migrations,
        });
        await datasource.initialize();
        await datasource.runMigrations();
        await vi.waitFor(() => usage.pingRedis());
        const permissions = {
          permissions: () => Promise.resolve({ canRead: true, canWrite: true, canDelete: true }),
        };
        const runs = new SessionRunsService(datasource);
        const sessions = new SessionsService(datasource, permissions as any, runs);
        const session = await sessions.create('writer', workspaceId, {});
        const tasks = new AssistantTaskService(usage);
        const h = setup({
          dependencies: {
            usage,
            tasks,
            runs,
            sessions,
            workspaceId,
            sessionId: session.id,
            config,
          },
        });
        const chunks = await drain(
          await h.service.admission.createRun(
            {
              message: {
                id: randomUUID(),
                role: 'user',
                parts: [{ type: 'text', text: 'Test sensitive action' }],
              },
            },
            'writer',
            workspaceId,
            session.id,
            new AbortController().signal
          )
        );
        const meta = chunks.find((chunk) => chunk.type === 'data-assistant-task')!.data as {
          taskId: string;
          runId: string;
        };
        taskId = meta.taskId;
        const request = chunks.find((chunk) => chunk.type === 'tool-approval-request');
        expect(request?.type).toBe('tool-approval-request');
        if (request?.type !== 'tool-approval-request') throw new Error('Missing native approval');
        expect((await sessions.get('writer', workspaceId, session.id)).activeRun?.status).toBe(
          'awaiting-approval'
        );
        const body = {
          workspaceId,
          sessionId: session.id,
          runId: meta.runId,
          taskId,
          approvalId: request.approvalId,
          approved,
        };
        // A fresh owner/task-service instance reads persisted state, not the first stream's memory.
        const other = new (
          await import('../src/ai/approval/approval.service')
        ).AssistantApprovalService(
          h.service.runtime,
          new AssistantTaskService(usage),
          usage,
          h.service.context,
          new SessionRunsService(datasource),
          new SessionsService(datasource, permissions as any, runs)
        );
        for (const invalid of [
          { body, userId: 'other' },
          { body: { ...body, workspaceId: randomUUID() }, userId: 'writer' },
          { body: { ...body, sessionId: randomUUID() }, userId: 'writer' },
          { body: { ...body, runId: randomUUID() }, userId: 'writer' },
          { body: { ...body, taskId: randomUUID() }, userId: 'writer' },
          { body: { ...body, approvalId: 'forged' }, userId: 'writer' },
        ]) {
          await expect(
            other.resumeRun(invalid.body, invalid.userId, new AbortController().signal)
          ).rejects.toThrow();
        }
        expect(h.execute).not.toHaveBeenCalled();
        expect(h.model.doStreamCalls).toHaveLength(1);
        expect((await sessions.get('writer', workspaceId, session.id)).activeRun?.status).toBe(
          'awaiting-approval'
        );
        const submissions = await Promise.allSettled([
          other.resumeRun(body, 'writer', new AbortController().signal),
          other.resumeRun(body, 'writer', new AbortController().signal),
        ]);
        const winners = submissions.filter((result) => result.status === 'fulfilled');
        expect(winners).toHaveLength(1);
        expect(submissions.filter((result) => result.status === 'rejected')).toHaveLength(1);
        const continued = await drain(winners[0].value);
        expect(continued.some((chunk) => chunk.type === 'error')).toBe(false);
        expect(h.execute).toHaveBeenCalledTimes(approved ? 1 : 0);
        const history = await sessions.messages('writer', workspaceId, session.id);
        expect(history.data.every((message) => message.run.status === 'completed')).toBe(true);
        expect(JSON.stringify(history)).toContain(request.approvalId);
        const keys = await redis.keys(`ai:usage:${workspaceId}:*`);
        expect(keys).toHaveLength(1);
        expect(await redis.get(keys[0])).toBe('1');
        await expect(
          other.resumeRun(body, 'writer', new AbortController().signal)
        ).rejects.toMatchObject({
          response: { code: 'approvalAlreadyApplied' },
        });
        await expect(
          other.resumeRun({ ...body, approved: !approved }, 'writer', new AbortController().signal)
        ).rejects.toMatchObject({
          response: { code: 'approvalDecisionConflict' },
        });
        expect(h.model.doStreamCalls).toHaveLength(2);
        expect(h.execute).toHaveBeenCalledTimes(approved ? 1 : 0);
      } finally {
        if (datasource?.isInitialized) await datasource.destroy();
        if (created) await admin.query(`DROP DATABASE "${database}"`);
        if (admin.isInitialized) await admin.destroy();
        const digest = createHash('sha256').update('writer').digest('hex');
        const keys = await redis.keys(`ai:*:${workspaceId}:*`);
        await redis.del(
          `ai:streams:${digest}`,
          `ai:rate:${digest}`,
          `ai:attempts:${digest}`,
          ...(taskId ? [`ai:task:${taskId}`] : []),
          ...keys
        );
        await redis.quit();
        usage.onModuleDestroy();
      }
    },
    30000
  );

  it.each([false, true])(
    'persists before publication and resumes approved=%s without another admission/debit',
    async (approved) => {
      const h = setup();
      const stream = await h.send();
      for await (const chunk of stream) {
        if (chunk.type === 'tool-approval-request') {
          expect(h.status()).toBe(AiRunStatus.AwaitingApproval);
          expect(h.task().state).toBe('awaiting-approval');
          expect(h.execute).not.toHaveBeenCalled();
        }
      }
      expect(h.task().remainingSteps).toBe(4);
      const deadline = h.task().deadline;
      const chunks = await drain(await h.decide(approved));
      expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
      expect(
        chunks.some(
          (chunk) => chunk.type === (approved ? 'tool-output-available' : 'tool-output-denied')
        )
      ).toBe(true);
      expect(h.execute).toHaveBeenCalledTimes(approved ? 1 : 0);
      expect(h.model.doStreamCalls).toHaveLength(2);
      expect(h.status()).toBe(AiRunStatus.Completed);
      expect(h.task().deadline).toBe(deadline);
      expect(h.runs.admit).toHaveBeenCalledTimes(1);
      expect(h.billing.monthlyCredits).toHaveBeenCalledTimes(1);
      expect(h.usage.reserve).toHaveBeenCalledTimes(1);
      expect(h.usage.acquireContinuationLease).toHaveBeenCalledTimes(1);
      expect(h.release).toHaveBeenCalledTimes(2);
      expect(h.model.doStreamCalls[1].prompt).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            role: 'tool',
            content: expect.arrayContaining([
              expect.objectContaining({
                type: 'tool-result',
                toolCallId: 'call-1-0',
                output: approved
                  ? { type: 'json', value: { value: ' exact-input-1 ' } }
                  : expect.objectContaining({ type: 'execution-denied' }),
              }),
            ]),
          }),
        ])
      );
    }
  );

  it('rejects multiple pending approvals before publishing any actionable input/card', async () => {
    const h = setup({ calls: 2 });
    const chunks = await drain(await h.send());
    expect(
      chunks.filter((chunk) =>
        ['tool-input-available', 'tool-approval-request', 'data-assistant-approval'].includes(
          chunk.type
        )
      )
    ).toEqual([]);
    expect(h.tasks.registerApproval).not.toHaveBeenCalled();
    expect(h.execute).not.toHaveBeenCalled();
    expect(h.status()).toBe(AiRunStatus.Failed);
  });

  it.each(['registration', 'projection'])(
    'publishes no approval when %s persistence fails',
    async (failure) => {
      const h = setup();
      if (failure === 'registration')
        h.tasks.registerApproval.mockRejectedValueOnce(new Error('Redis unavailable'));
      else
        h.runs.checkpoint.mockImplementation((_, _messages, status) => {
          if (status === AiRunStatus.AwaitingApproval) throw new Error('Projection failed');
          return Promise.resolve();
        });
      const chunks = await drain(await h.send());
      expect(chunks.some((chunk) => chunk.type === 'tool-approval-request')).toBe(false);
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.task().state).toBe('failed');
      expect(h.release).toHaveBeenCalledTimes(1);
    }
  );

  it.each(['checkpoint', 'lease'])(
    'terminates a claimed decision after %s failure without executing or refunding',
    async (failure) => {
      const h = setup();
      await drain(await h.send());
      if (failure === 'checkpoint')
        h.runs.checkpoint.mockRejectedValueOnce(new Error('Projection failed'));
      else h.usage.acquireContinuationLease.mockRejectedValueOnce(new Error('No capacity'));
      await expect(h.decide(true)).rejects.toThrow();
      expect(h.task().state).toBe('failed');
      expect(h.execute).not.toHaveBeenCalled();
      expect(h.usage.reserve).toHaveBeenCalledTimes(1);
      expect(h.model.doStreamCalls).toHaveLength(1);
    }
  );

  it('rejects revoked access and wrong initiator before the decision claim, leaving the legitimate wait intact', async () => {
    const h = setup();
    await drain(await h.send());
    await expect(h.decide(true, 'other')).rejects.toMatchObject({ status: 403 });
    h.revoke();
    await expect(h.decide(true)).rejects.toMatchObject({ status: 403 });
    expect(h.tasks.claimApproval).not.toHaveBeenCalled();
    expect(h.task().state).toBe('awaiting-approval');
    expect(h.usage.acquireContinuationLease).not.toHaveBeenCalled();
  });

  it('rechecks access immediately before execution even after a winning claim', async () => {
    const h = setup();
    await drain(await h.send());
    h.usage.acquireContinuationLease.mockImplementationOnce(() => {
      h.revoke();
      return Promise.resolve({ release: h.release });
    });
    await drain(await h.decide(true));
    expect(h.execute).not.toHaveBeenCalled();
  });

  it('retains sanitized native approval history as display-only context', async () => {
    const h = setup();
    await drain(await h.send());
    const waiting = h.task();
    const message = persistedMessage(waiting.messages.at(-1)!);
    expect(message.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          state: 'approval-requested',
          approval: { id: waiting.pendingApproval!.approvalId },
        }),
      ])
    );
    const decided = applyApprovalDecision(waiting, false).assistantMessage;
    expect(persistedMessage(decided).parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          approval: { id: waiting.pendingApproval!.approvalId, approved: false },
        }),
      ])
    );
    const nextPrompt: UIMessage = {
      id: 'next',
      role: 'user',
      parts: [{ type: 'text', text: 'Next' }],
    };
    const history = await modelHistory([message, nextPrompt]);
    expect(history).toEqual([nextPrompt]);
    const sanitized = persistedMessage({ ...decided, metadata: { token: 'private' } });
    expect(JSON.stringify(sanitized)).not.toContain('private');
  });

  it('prepares only the current assistant approval without mutating or searching older responses', async () => {
    const h = setup();
    await drain(await h.send());
    const task = h.task();
    const before = structuredClone(task.messages);
    const prepared = applyApprovalDecision(task, true);
    expect(prepared.assistantMessage).toBe(prepared.messages.at(-1));
    expect(task.messages).toEqual(before);

    const older = structuredClone(task);
    older.messages.push({
      id: 'later',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Another response' }],
    });
    expect(() => applyApprovalDecision(older, true)).toThrow('No exact approval');

    const ambiguous = structuredClone(task);
    const response = ambiguous.messages.at(-1)!;
    const pending = response.parts.find((part) => 'toolCallId' in part)!;
    response.parts.push(structuredClone(pending));
    expect(() => applyApprovalDecision(ambiguous, true)).toThrow('No exact approval');

    const mismatched = structuredClone(task);
    mismatched.pendingApproval!.input = { value: 'Different action' };
    expect(() => applyApprovalDecision(mismatched, true)).toThrow(
      'Stored approval context does not match'
    );
    for (const pending of [
      { ...task.pendingApproval!, approvalId: 'another-native-id' },
      { ...task.pendingApproval!, toolCallId: 'another-call' },
      { ...task.pendingApproval!, toolName: 'another-tool' },
    ]) {
      expect(() => applyApprovalDecision({ ...task, pendingApproval: pending }, true)).toThrow();
    }
  });
});
