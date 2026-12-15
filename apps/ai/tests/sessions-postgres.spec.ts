import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';

import { simulateReadableStream } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migrations } from '../database/migrations';
import type { AuthorizationService } from '../src/authorization/authorization.service';
import { AiMessageEntity, AiMessageRole } from '../src/database/entities/ai-message.entity';
import { AiRunEntity, AiRunStatus } from '../src/database/entities/ai-run.entity';
import { AiSessionEntity } from '../src/database/entities/ai-session.entity';
import { lockSessionForAppend } from '../src/database/lock-session-for-append';
import { SessionRunsService } from '../src/sessions/session-runs.service';
import { AssistantTaskService } from '../src/usage/assistant-task.service';
import { UsageService } from '../src/usage/usage.service';
import { createAiServices } from './helpers/ai-services';

const provider = vi.hoisted(() => ({ model: undefined as any }));
vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: () => () => provider.model,
}));
import { SessionsService } from '../src/sessions/sessions.service';
import { WorkspaceDeletedController } from '../src/sessions/workspace-deleted.controller';

describe.skipIf(!process.env.AI_TEST_POSTGRES_URL)(
  'PostgreSQL authorized session lifecycle',
  () => {
    const database = `ai_test_${randomUUID().replaceAll('-', '')}`;
    let admin: DataSource;
    let datasource: DataSource;
    let second: DataSource;
    let service: SessionsService;
    let otherReplica: SessionsService;
    let runs: SessionRunsService;
    let otherRuns: SessionRunsService;
    let created = false;
    const authorization = {
      permissions: (userId: string) =>
        Promise.resolve({
          canRead: ['reader', 'writer'].includes(userId),
          canWrite: userId === 'writer',
          canDelete: userId === 'deleter',
        }),
    } as AuthorizationService;

    beforeAll(async () => {
      admin = new DataSource({ type: 'postgres', url: process.env.AI_TEST_POSTGRES_URL });
      await admin.initialize();
      await admin.query(`CREATE DATABASE "${database}"`);
      created = true;
      const url = new URL(process.env.AI_TEST_POSTGRES_URL!);
      url.pathname = `/${database}`;
      const options = {
        type: 'postgres' as const,
        url: url.toString(),
        entities: [AiSessionEntity, AiRunEntity, AiMessageEntity],
        migrations,
        synchronize: false,
        migrationsRun: false,
      };
      datasource = new DataSource(options);
      second = new DataSource(options);
      await datasource.initialize();
      await datasource.runMigrations();
      await second.initialize();
      service = new SessionsService(datasource, authorization);
      otherReplica = new SessionsService(second, authorization);
      runs = new SessionRunsService(datasource);
      otherRuns = new SessionRunsService(second);
    }, 15000);

    afterAll(async () => {
      try {
        if (second?.isInitialized) await second.destroy();
        if (datasource?.isInitialized) await datasource.destroy();
        if (created) await admin.query(`DROP DATABASE "${database}"`);
      } finally {
        if (admin?.isInitialized) await admin.destroy();
      }
    });

    async function seedRun(sessionId: string, active = false) {
      return datasource.manager.save(AiRunEntity, {
        id: randomUUID(),
        sessionId,
        requestedBy: 'writer',
        promptMessageId: randomUUID(),
        status: active ? AiRunStatus.AwaitingClient : AiRunStatus.Completed,
        startedAt: new Date(),
        leaseExpiresAt: new Date(Date.now() + 120000),
        finishedAt: active ? null : new Date(),
      });
    }

    const message = (sessionId: string, runId: string, sequence: number) => ({
      id: randomUUID(),
      sessionId,
      runId,
      sequence,
      messageId: randomUUID(),
      role: AiMessageRole.User,
      authorId: 'writer',
      parts: [{ type: 'text', text: `Message ${sequence}` }],
    });

    it('shares history across users and scopes reads/mutations by workspace', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const run = await seedRun(session.id);
      await datasource.manager.insert(AiMessageEntity, message(session.id, run.id, 1));
      expect(await otherReplica.get('reader', workspaceId, session.id)).toEqual(session);
      const history = await otherReplica.messages('reader', workspaceId, session.id);
      expect(history.data).toHaveLength(1);
      expect(history.data[0]).toMatchObject({
        authorUserId: 'writer',
        run: { status: 'completed' },
      });
      const wrongWorkspace = randomUUID();
      for (const request of [
        () => service.get('reader', wrongWorkspace, session.id),
        () => service.messages('reader', wrongWorkspace, session.id),
        () => service.rename('writer', wrongWorkspace, session.id, { title: 'Wrong', version: 1 }),
        () => service.delete('deleter', wrongWorkspace, session.id),
      ]) {
        await expect(request()).rejects.toMatchObject({ status: 404 });
      }
      await service.delete('deleter', workspaceId, session.id);
      expect(await datasource.manager.countBy(AiMessageEntity, { sessionId: session.id })).toBe(0);
      expect(await datasource.manager.countBy(AiRunEntity, { sessionId: session.id })).toBe(0);
    });

    it('paginates tied and microsecond activity times without gaps and keeps message pages chronological', async () => {
      const workspaceId = randomUUID();
      const sessions = [];
      for (let index = 0; index < 5; index += 1) {
        const session = await service.create('writer', workspaceId, { title: `Session ${index}` });
        sessions.push(session);
        await datasource.query('UPDATE ai_sessions SET "lastActivityAt" = $1 WHERE id = $2', [
          index < 3 ? '2026-12-08T01:00:00.123456Z' : '2026-12-08T01:00:00.123455Z',
          session.id,
        ]);
      }
      const expected = [
        ...sessions
          .slice(0, 3)
          .map((session) => session.id)
          .sort((left, right) => right.localeCompare(left)),
        ...sessions
          .slice(3)
          .map((session) => session.id)
          .sort((left, right) => right.localeCompare(left)),
      ];
      const ids: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await service.list('reader', workspaceId, cursor, '2');
        ids.push(...page.data.map((session) => session.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids).toEqual(expected);
      const target = sessions[0];
      const run = await seedRun(target.id);
      await datasource.manager.insert(
        AiMessageEntity,
        [1, 2, 3, 4, 5].map((sequence) => message(target.id, run.id, sequence))
      );
      const first = await service.messages('reader', workspaceId, target.id, undefined, 2);
      expect(first.data.map((entry) => entry.sequence)).toEqual([4, 5]);
      await datasource.manager.insert(AiMessageEntity, message(target.id, run.id, 6));
      const older = await service.messages('reader', workspaceId, target.id, first.nextCursor, 2);
      expect(older.data.map((entry) => entry.sequence)).toEqual([2, 3]);
      const oldest = await service.messages('reader', workspaceId, target.id, older.nextCursor, 2);
      expect(oldest.data.map((entry) => entry.sequence)).toEqual([1]);
      expect(oldest.nextCursor).toBeUndefined();
    });

    it('serializes concurrent renames and refuses deletion while a live run exists', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const results = await Promise.allSettled([
        service.rename('writer', workspaceId, session.id, { title: 'First', version: 1 }),
        otherReplica.rename('writer', workspaceId, session.id, { title: 'Second', version: 1 }),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const failure = results.find((result) => result.status === 'rejected');
      expect(failure).toMatchObject({ reason: { status: 409 } });
      expect((await service.get('reader', workspaceId, session.id)).version).toBe(2);
      const run = await seedRun(session.id, true);
      await expect(service.delete('deleter', workspaceId, session.id)).rejects.toMatchObject({
        status: 409,
      });
      expect((await service.get('reader', workspaceId, session.id)).activeRun?.id).toBe(run.id);
    });

    it('purges live sessions idempotently, preserving another workspace', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const untouched = await service.create('writer', randomUUID(), {});
      const run = await seedRun(session.id, true);
      await datasource.manager.insert(AiMessageEntity, message(session.id, run.id, 1));
      const consumer = new WorkspaceDeletedController(service);
      await consumer.onWorkspaceDeleted({ id: workspaceId });
      await consumer.onWorkspaceDeleted({ id: workspaceId });
      expect(await datasource.manager.countBy(AiSessionEntity, { workspaceId })).toBe(0);
      expect(await datasource.manager.countBy(AiRunEntity, { sessionId: session.id })).toBe(0);
      expect(await datasource.manager.countBy(AiMessageEntity, { sessionId: session.id })).toBe(0);
      expect(await service.get('reader', untouched.workspaceId, untouched.id)).toEqual(untouched);
    });

    it('purges an in-flight checkpoint and fences late browser-result writes on another connection', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const run = await seedRun(session.id, true);
      const checkpoint = second.createQueryRunner();
      await checkpoint.connect();
      await checkpoint.startTransaction();
      try {
        const locked = await lockSessionForAppend(checkpoint.manager, workspaceId, session.id);
        expect(locked?.nextSequence).toBe(1);
        const purge = service.purgeWorkspace(workspaceId);
        await checkpoint.manager.insert(AiMessageEntity, message(session.id, run.id, 1));
        await checkpoint.commitTransaction();
        await purge;
      } finally {
        if (checkpoint.isTransactionActive) await checkpoint.rollbackTransaction();
        await checkpoint.release();
      }
      await second.transaction(async (manager) => {
        expect(await lockSessionForAppend(manager, workspaceId, session.id)).toBeNull();
      });
      await expect(
        second.manager.insert(AiMessageEntity, message(session.id, run.id, 2))
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
      expect(
        (await second.manager.update(AiRunEntity, { id: run.id }, { revision: 2 })).affected
      ).toBe(0);
      expect(await datasource.manager.countBy(AiMessageEntity, { sessionId: session.id })).toBe(0);
      expect(await datasource.manager.countBy(AiSessionEntity, { workspaceId })).toBe(0);
    });

    it('admits exactly one concurrent sender and rolls back the rejected prompt', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const results = await Promise.allSettled(
        [runs, otherRuns].map((replica, index) =>
          replica.admit(
            'writer',
            workspaceId,
            session.id,
            {
              id: `sender-${index}`,
              role: 'user',
              parts: [{ type: 'text', text: 'First title' }],
            },
            60000
          )
        )
      );
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((result) => result.status === 'rejected')).toMatchObject({
        reason: { status: 409 },
      });
      expect(await datasource.manager.countBy(AiRunEntity, { sessionId: session.id })).toBe(1);
      expect(await datasource.manager.countBy(AiMessageEntity, { sessionId: session.id })).toBe(1);
      const saved = await service.get('reader', workspaceId, session.id);
      expect(saved.title).toBe('First title');
      expect(saved.version).toBe(2);
    });

    it('updates one partial message, saves browser results and fences writes after cancellation', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const binding = await runs.admit(
        'writer',
        workspaceId,
        session.id,
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Edit' }],
        },
        60000
      );
      const pending = [
        {
          id: randomUUID(),
          role: 'assistant' as const,
          parts: [
            {
              type: 'tool-openNoteForEditing' as const,
              toolCallId: 'open',
              state: 'input-available' as const,
              input: { noteId: randomUUID() },
            },
          ],
        },
      ];
      await runs.checkpoint(binding, pending, AiRunStatus.Running);
      await runs.checkpoint(binding, pending, AiRunStatus.AwaitingClient);
      const resumed = await otherRuns.resume(binding.owner);
      const completed = structuredClone(pending);
      Object.assign(completed[0].parts[0], { state: 'output-available', output: { ready: true } });
      await otherRuns.checkpoint(resumed, completed, AiRunStatus.Running);
      const stale = { ...resumed };
      await otherRuns.checkpoint(resumed, [], AiRunStatus.Cancelled);
      await expect(runs.checkpoint(stale, pending, AiRunStatus.Running)).rejects.toMatchObject({
        status: 409,
      });
      const history = await service.messages('reader', workspaceId, session.id);
      expect(history.data).toHaveLength(2);
      expect(history.data[1].parts).toMatchObject([{ state: 'output-available' }]);
      expect(history.data[1].run.status).toBe('cancelled');
      await expect(
        runs.admit(
          'writer',
          workspaceId,
          session.id,
          {
            id: randomUUID(),
            role: 'user',
            parts: [{ type: 'text', text: 'New' }],
          },
          60000
        )
      ).resolves.toBeDefined();
    });

    it('keeps approval waits active, scoped and cancellable across replicas', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const binding = await runs.admit(
        'writer',
        workspaceId,
        session.id,
        { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Proof' }] },
        120000
      );
      await runs.checkpoint(binding, [], AiRunStatus.AwaitingApproval);
      expect((await otherReplica.get('reader', workspaceId, session.id)).activeRun?.status).toBe(
        'awaiting-approval'
      );
      await expect(
        otherRuns.admit(
          'writer',
          workspaceId,
          session.id,
          { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Other' }] },
          120000
        )
      ).rejects.toMatchObject({ status: 409 });
      await expect(service.delete('deleter', workspaceId, session.id)).rejects.toMatchObject({
        status: 409,
      });
      await expect(otherRuns.resume(binding.owner)).rejects.toMatchObject({ status: 409 });
      await expect(
        otherRuns.resume({ ...binding.owner, userId: 'other' }, false, AiRunStatus.AwaitingApproval)
      ).rejects.toMatchObject({ status: 403 });
      const resumed = await otherRuns.resume(binding.owner, false, AiRunStatus.AwaitingApproval);
      expect(resumed.deadline).toBe(binding.deadline);
      const cancelling = await runs.cancellationBinding(binding.owner);
      await runs.checkpoint(cancelling!, [], AiRunStatus.Cancelled);
      await expect(otherRuns.checkpoint(resumed, [], AiRunStatus.Running)).rejects.toMatchObject({
        status: 409,
      });
      expect(await otherRuns.cancellationBinding(binding.owner)).toBeUndefined();
    });

    it('expires approval waits without extending the deadline or admitting stale checkpoints', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const binding = await runs.admit(
        'writer',
        workspaceId,
        session.id,
        { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Proof' }] },
        120000
      );
      await runs.checkpoint(binding, [], AiRunStatus.AwaitingApproval);
      await datasource.query(
        `UPDATE "ai_runs" SET "startedAt" = now() - interval '2 minutes',
        "leaseExpiresAt" = now() - interval '1 minute' WHERE id = $1`,
        [binding.owner.runId]
      );
      await Promise.all([runs.reconcile(workspaceId, session.id), otherRuns.sweep()]);
      const saved = await datasource.manager.findOneByOrFail(AiRunEntity, {
        id: binding.owner.runId,
      });
      expect(saved.status).toBe(AiRunStatus.Interrupted);
      expect(saved.errorCode).toBe('runExpired');
      await expect(
        otherRuns.resume(binding.owner, false, AiRunStatus.AwaitingApproval)
      ).rejects.toMatchObject({ status: 409 });
      await expect(runs.checkpoint(binding, [], AiRunStatus.Running)).rejects.toMatchObject({
        status: 409,
      });
    });

    it('reconciles expired runs across replicas without extending the original lease', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const binding = await runs.admit(
        'writer',
        workspaceId,
        session.id,
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Crash' }],
        },
        60000
      );
      await datasource.query(
        `UPDATE ai_runs SET "startedAt" = CURRENT_TIMESTAMP - INTERVAL '2 minutes', "leaseExpiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 minute' WHERE id = $1`,
        [binding.owner.runId]
      );
      await Promise.all([runs.reconcile(workspaceId, session.id), otherRuns.sweep()]);
      const saved = await datasource.manager.findOneByOrFail(AiRunEntity, {
        id: binding.owner.runId,
      });
      expect(saved.status).toBe(AiRunStatus.Interrupted);
      expect(saved.revision).toBe(2);
      await expect(runs.checkpoint(binding, [], AiRunStatus.Completed)).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        runs.admit(
          'writer',
          workspaceId,
          session.id,
          {
            id: randomUUID(),
            role: 'user',
            parts: [{ type: 'text', text: 'Try again' }],
          },
          60000
        )
      ).resolves.toBeDefined();
    });

    it('binds cancellation to the workspace, session and initiator without rewriting terminal runs', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const run = await seedRun(session.id);
      const owner = { userId: 'writer', workspaceId, sessionId: session.id, runId: run.id };
      await expect(runs.cancellationBinding(owner)).resolves.toBeUndefined();
      await expect(
        runs.cancellationBinding({ ...owner, userId: 'another-writer' })
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        runs.cancellationBinding({ ...owner, workspaceId: randomUUID() })
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        runs.cancellationBinding({ ...owner, runId: randomUUID() })
      ).rejects.toMatchObject({ status: 404 });
      const saved = await datasource.manager.findOneBy(AiRunEntity, { id: run.id });
      expect(saved?.status).toBe(AiRunStatus.Completed);
      expect(saved?.revision).toBe(run.revision);
    });

    it('rejects a duplicate prompt after completion and never resurrects a deleted session', async () => {
      const workspaceId = randomUUID();
      const session = await service.create('writer', workspaceId, {});
      const prompt = {
        id: randomUUID(),
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: 'Prompt' }],
      };
      const binding = await runs.admit('writer', workspaceId, session.id, prompt, 60000);
      await runs.checkpoint(binding, [], AiRunStatus.Completed);
      await expect(
        runs.admit('writer', workspaceId, session.id, prompt, 60000)
      ).rejects.toMatchObject({ status: 409 });
      await service.purgeWorkspace(workspaceId);
      await expect(otherRuns.checkpoint(binding, [], AiRunStatus.Running)).rejects.toMatchObject({
        status: 409,
      });
      expect(await datasource.manager.countBy(AiSessionEntity, { id: session.id })).toBe(0);
    });

    it.skipIf(!process.env.AI_TEST_REDIS_URL)(
      'continues a durable handoff with real Redis and one credit',
      async () => {
        const workspaceId = randomUUID();
        const userId = randomUUID();
        const noteId = randomUUID();
        const redis = new Redis(process.env.AI_TEST_REDIS_URL!);
        const config = {
          redisUrl: process.env.AI_TEST_REDIS_URL!,
          timeoutMs: 60000,
          maxSteps: 3,
          maxOutputTokens: 100,
          requestsPerMinute: 100,
          concurrentStreams: 2,
        };
        const usage = new UsageService(config);
        let taskId: string | undefined;
        const digest = createHash('sha256').update(userId).digest('hex');
        try {
          await vi.waitFor(() => usage.pingRedis());
          const permissions = {
            permissions: () => Promise.resolve({ canRead: true, canWrite: true, canDelete: true }),
          } as unknown as AuthorizationService;
          const sessions = new SessionsService(datasource, permissions, runs);
          const session = await sessions.create(userId, workspaceId, {});
          const response = (open: boolean) => ({
            stream: simulateReadableStream({
              initialDelayInMs: null,
              chunkDelayInMs: null,
              chunks: [
                { type: 'stream-start', warnings: [] },
                ...(open
                  ? [
                      {
                        type: 'tool-call',
                        toolCallId: 'open',
                        toolName: 'openNoteForEditing',
                        input: JSON.stringify({ noteId }),
                      },
                    ]
                  : [
                      { type: 'text-start', id: 'answer' },
                      { type: 'text-delta', id: 'answer', delta: 'Opened' },
                      { type: 'text-end', id: 'answer' },
                    ]),
                {
                  type: 'finish',
                  finishReason: { unified: open ? 'tool-calls' : 'stop', raw: 'stop' },
                  usage: {
                    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 1, text: 1, reasoning: 0 },
                  },
                },
              ] as any[],
            }),
          });
          provider.model = new MockLanguageModelV3({ doStream: [response(true), response(false)] });
          const monthlyCredits = vi.fn(() => Promise.resolve(1));
          const tasks = new AssistantTaskService(usage);
          const ai = createAiServices(
            { baseUrl: 'http://unused', apiKey: '', model: 'test' },
            config,
            {
              getNoteWorkspace: () => Promise.resolve({ id: workspaceId }),
              getNote: () => Promise.resolve({ id: noteId, workspaceId }),
            } as any,
            {} as any,
            permissions,
            { monthlyCredits } as any,
            usage,
            tasks,
            runs,
            sessions
          );
          const initial = await ai.streamSessionRequest(
            {
              message: {
                id: randomUUID(),
                role: 'user',
                parts: [{ type: 'text', text: 'Open note' }],
              },
            },
            userId,
            workspaceId,
            session.id,
            new AbortController().signal
          );
          let ticket: { taskId: string; token: string } | undefined;
          for await (const chunk of initial!) {
            if (chunk.type === 'data-assistant-task')
              taskId = (chunk.data as { taskId: string }).taskId;
            if (chunk.type === 'data-assistant-continuation') ticket = chunk.data as typeof ticket;
          }
          expect(ticket).toBeDefined();
          const activeRun = (await sessions.get(userId, workspaceId, session.id)).activeRun!;
          const continuation = await ai.streamRequest(
            {
              action: 'continue',
              workspaceId,
              sessionId: session.id,
              runId: activeRun.id,
              taskId: ticket!.taskId,
              token: ticket!.token,
              noteId,
              results: [
                {
                  toolCallId: 'open',
                  toolName: 'openNoteForEditing',
                  output: { noteId, ready: true },
                },
              ],
            },
            userId,
            new AbortController().signal
          );
          for await (const _chunk of continuation!) {
            /* Drain the model stream. */
          }
          const history = await sessions.messages(userId, workspaceId, session.id);
          expect(history.data).toHaveLength(3);
          expect(history.data.every((message) => message.run.status === 'completed')).toBe(true);
          expect(JSON.stringify(history)).not.toContain(ticket!.token);
          expect(monthlyCredits).toHaveBeenCalledTimes(1);
          const cancel = {
            action: 'cancel' as const,
            workspaceId,
            sessionId: session.id,
            runId: activeRun.id,
            taskId: ticket!.taskId,
          };
          await ai.cancellation.cancelRun(cancel, userId);
          await ai.cancellation.cancelRun(cancel, userId);
          await expect(
            ai.cancellation.cancelRun({ ...cancel, taskId: randomUUID() }, userId)
          ).rejects.toMatchObject({ status: 409 });
          const afterCancellation = await sessions.messages(userId, workspaceId, session.id);
          expect(
            afterCancellation.data.every((message) => message.run.status === 'completed')
          ).toBe(true);
          expect(monthlyCredits).toHaveBeenCalledTimes(1);
          const keys = await redis.keys(`ai:usage:${workspaceId}:*`);
          expect(await redis.get(keys[0])).toBe('1');
        } finally {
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
      }
    );
  }
);
