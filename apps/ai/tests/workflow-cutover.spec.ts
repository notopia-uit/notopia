import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migrations } from '../database/migrations';
import { RunObservationService } from '../src/ai/run-observation.service';
import type { AuthorizationService } from '../src/authorization/authorization.service';
import { AiMessageEntity } from '../src/database/entities/ai-message.entity';
import { AiRunEntity, AiRunStatus } from '../src/database/entities/ai-run.entity';
import { AiSessionEntity } from '../src/database/entities/ai-session.entity';
import { AiWorkflowCleanupEntity } from '../src/database/entities/ai-workflow-cleanup.entity';
import { SessionRunsService } from '../src/sessions/session-runs.service';
import { SessionsService } from '../src/sessions/sessions.service';
import { drainLegacy } from '../src/workflow/legacy-drain';
import { LegacyDrainGuard } from '../src/workflow/legacy-drain.guard';

describe.skipIf(!process.env.AI_TEST_POSTGRES_URL || !process.env.AI_TEST_REDIS_URL)(
  'Workflow cutover and display-only observation',
  () => {
    let admin: DataSource;
    let database: DataSource;
    let redis: Redis;
    let sessions: SessionsService;
    let runs: SessionRunsService;
    const name = `ai_cutover_${randomUUID().replaceAll('-', '')}`;
    const permissions = vi.fn(() =>
      Promise.resolve({ canRead: true, canWrite: true, canDelete: true })
    );
    const keys: string[] = [];
    beforeAll(async () => {
      admin = new DataSource({ type: 'postgres', url: process.env.AI_TEST_POSTGRES_URL });
      await admin.initialize();
      await admin.query(`CREATE DATABASE "${name}"`);
      const url = new URL(process.env.AI_TEST_POSTGRES_URL!);
      url.pathname = `/${name}`;
      database = new DataSource({
        type: 'postgres',
        url: url.toString(),
        entities: [AiSessionEntity, AiRunEntity, AiMessageEntity, AiWorkflowCleanupEntity],
        migrations,
      });
      await database.initialize();
      await database.runMigrations();
      redis = new Redis(process.env.AI_TEST_REDIS_URL!);
      sessions = new SessionsService(database, { permissions } as unknown as AuthorizationService);
      runs = new SessionRunsService(database);
    });
    afterAll(async () => {
      if (redis) {
        if (keys.length) await redis.del(...keys);
        redis.disconnect();
      }
      if (database?.isInitialized) await database.destroy();
      if (admin?.isInitialized) {
        await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
        await admin.destroy();
      }
    });

    it('observes scoped sanitized history without exposing execution handles or changing revision', async () => {
      const workspaceId = randomUUID();
      const session = await sessions.create('writer', workspaceId, {});
      const binding = await runs.admit(
        'writer',
        workspaceId,
        session.id,
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Prompt' }],
        },
        120000
      );
      await runs.checkpoint(
        binding,
        [
          {
            id: 'response',
            role: 'assistant',
            parts: [
              {
                type: 'tool-openNoteForEditing',
                toolCallId: 'call',
                state: 'input-available',
                input: { noteId: randomUUID() },
              },
            ],
          },
        ],
        AiRunStatus.AwaitingClient
      );
      const observation = new RunObservationService(database, sessions);
      const before = await database.manager.findOneByOrFail(AiRunEntity, {
        id: binding.owner.runId,
      });
      permissions.mockResolvedValue({ canRead: true, canWrite: false, canDelete: false });
      const snapshot = await observation.snapshot(
        'reader',
        workspaceId,
        session.id,
        binding.owner.runId!
      );
      expect(snapshot.displayOnly).toBe(true);
      expect(snapshot.run.status).toBe(AiRunStatus.AwaitingClient);
      expect(snapshot.messages.length).toBeGreaterThan(0);
      expect(snapshot.run).not.toHaveProperty('workflowRunId');
      expect(snapshot.run).not.toHaveProperty('workflowPending');
      expect(snapshot.run).not.toHaveProperty('workflowPhase');
      await expect(
        observation.snapshot('reader', randomUUID(), session.id, binding.owner.runId!)
      ).rejects.toMatchObject({ response: { code: 'notFound' } });
      await expect(
        observation.snapshot('reader', workspaceId, session.id, randomUUID())
      ).rejects.toMatchObject({ response: { code: 'notFound' } });
      permissions.mockResolvedValue({ canRead: false, canWrite: false, canDelete: false });
      await expect(
        observation.snapshot('reader', workspaceId, session.id, binding.owner.runId!)
      ).rejects.toMatchObject({ response: { code: 'notFound' } });
      expect(
        (await database.manager.findOneByOrFail(AiRunEntity, { id: before.id })).revision
      ).toBe(before.revision);
      permissions.mockResolvedValue({ canRead: true, canWrite: true, canDelete: true });
    });

    it('inventories without mutation, fences only legacy execution and preserves accounting/TTL', async () => {
      const workspaceId = randomUUID();
      const session = await sessions.create('writer', workspaceId, {});
      const binding = await runs.admit(
        'writer',
        workspaceId,
        session.id,
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Legacy' }],
        },
        120000
      );
      const task = `ai:task:${randomUUID()}`;
      const accounting = `ai:usage:${randomUUID()}:proof`;
      keys.push(task, accounting);
      await redis.set(
        task,
        JSON.stringify({
          state: 'awaiting-client',
          revision: 3,
          tokenHash: 'old-token',
          pendingCalls: '[{"toolCallId":"old"}]',
        }),
        'PX',
        60000
      );
      await redis.set(accounting, '7');
      const inspected = await drainLegacy(database, redis);
      expect(inspected.legacyTasks).toBeGreaterThanOrEqual(1);
      expect(inspected.legacyRuns).toBeGreaterThanOrEqual(1);
      expect(JSON.parse((await redis.get(task))!).state).toBe('awaiting-client');
      expect(
        (await database.manager.findOneByOrFail(AiRunEntity, { id: binding.owner.runId })).status
      ).toBe(AiRunStatus.Running);
      const ttl = await redis.pttl(task);
      await drainLegacy(database, redis, true);
      expect(JSON.parse((await redis.get(task))!)).toMatchObject({
        state: 'cancelled',
        revision: 4,
      });
      expect(JSON.parse((await redis.get(task))!)).not.toHaveProperty('tokenHash');
      expect(await redis.pttl(task)).toBeLessThanOrEqual(ttl);
      expect(await redis.pttl(task)).toBeGreaterThan(0);
      expect(await redis.get(accounting)).toBe('7');
      const ended = await database.manager.findOneByOrFail(AiRunEntity, {
        id: binding.owner.runId,
      });
      expect(ended.status).toBe(AiRunStatus.Interrupted);
      expect(ended.errorCode).toBe('legacyDrained');
      await drainLegacy(database, redis, true);
      expect((await database.manager.findOneByOrFail(AiRunEntity, { id: ended.id })).revision).toBe(
        ended.revision
      );
    });

    it('refuses enabled admission when a legacy run exists, without fencing it automatically', async () => {
      const session = await sessions.create('writer', randomUUID(), {});
      const saved = await database.manager.findOneByOrFail(AiSessionEntity, { id: session.id });
      const binding = await runs.admit(
        'writer',
        saved.workspaceId,
        session.id,
        {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: 'Old worker' }],
        },
        120000
      );
      vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
      vi.stubEnv('NOTOPIA_AI_WORKFLOW_ADMISSIONS', 'true');
      vi.stubEnv('NOTOPIA_AI_REDIS_URL', process.env.AI_TEST_REDIS_URL!);
      try {
        await expect(new LegacyDrainGuard(database).onApplicationBootstrap()).rejects.toThrow(
          /legacy/i
        );
        expect(
          (await database.manager.findOneByOrFail(AiRunEntity, { id: binding.owner.runId })).status
        ).toBe(AiRunStatus.Running);
        await drainLegacy(database, redis, true);
        await expect(
          new LegacyDrainGuard(database).onApplicationBootstrap()
        ).resolves.toBeUndefined();
      } finally {
        vi.unstubAllEnvs();
      }
    });
  }
);
