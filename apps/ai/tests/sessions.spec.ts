import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthorizationService } from '../src/authorization/authorization.service';
import { AiExceptionFilter } from '../src/common/ai-error';
import { AiRunStatus } from '../src/database/entities/ai-run.entity';
import { AiSessionEntity } from '../src/database/entities/ai-session.entity';
import { getKafkaConfig } from '../src/kafka.config';
import {
  createSessionSchema,
  encodeCursor,
  messageCursor,
  pageLimit,
  parseSessionInput,
  renameSessionSchema,
  sessionCursor,
  validateSessionIds,
} from '../src/sessions/session-request';
import { runResponse } from '../src/sessions/session-response';
import { SessionsController } from '../src/sessions/sessions.controller';
import { SessionsService } from '../src/sessions/sessions.service';
import { WorkspaceDeletedController } from '../src/sessions/workspace-deleted.controller';

const workspaceId = randomUUID();
const sessionId = randomUUID();
const otherWorkspace = randomUUID();
const now = new Date('2026-12-08T01:00:00.000Z');

describe('session input and cursor boundaries', () => {
  it('validates path IDs without fetching or transforming them', () => {
    expect(() => validateSessionIds(workspaceId, sessionId)).not.toThrow();
    expect(() => validateSessionIds('invalid', sessionId)).toThrow();
    expect(() => validateSessionIds(workspaceId, 'invalid')).toThrow();
  });

  it('trims bounded titles and rejects authorship, unknown fields and invalid rename versions', () => {
    expect(parseSessionInput(createSessionSchema, { title: '  Shared  ' })).toEqual({
      title: 'Shared',
    });
    for (const input of [{ title: ' ' }, { title: 'x'.repeat(201) }, { createdBy: 'spoof' }]) {
      expect(() => parseSessionInput(createSessionSchema, input)).toThrow();
    }
    for (const input of [
      { title: 'New' },
      { title: 'New', version: 0 },
      { title: 'New', version: 1.2 },
    ]) {
      expect(() => parseSessionInput(renameSessionSchema, input)).toThrow();
    }
  });

  it('validates actual HTTP limits without accepting coercion surprises', () => {
    expect(pageLimit(undefined)).toBe(20);
    expect(pageLimit('100')).toBe(100);
    for (const limit of ['', '1.5', '1e2', ' 2', ['2'], 0, 101, null]) {
      expect(() => pageLimit(limit)).toThrow();
    }
  });

  it('preserves microseconds and binds cursors to their resource and ordering kind', () => {
    const cursor = encodeCursor({
      kind: 'sessions',
      workspaceId,
      id: sessionId,
      activity: '2026-12-08T01:00:00.123456Z',
    });
    expect(sessionCursor(cursor, workspaceId)?.activity).toBe('2026-12-08T01:00:00.123456Z');
    expect(() => sessionCursor(cursor, otherWorkspace)).toThrow();
    expect(() => messageCursor(cursor, workspaceId, sessionId)).toThrow();
    const history = encodeCursor({ kind: 'messages', workspaceId, sessionId, sequence: 10 });
    expect(messageCursor(history, workspaceId, sessionId)?.sequence).toBe(10);
    expect(() => messageCursor(history, workspaceId, randomUUID())).toThrow();
    for (const value of ['', '!', 'x'.repeat(2001), encodeCursor({}), ['abc']]) {
      expect(() => sessionCursor(value, workspaceId)).toThrow();
    }
  });

  it('maps only public run fields, excluding lease, revision and unknown credentials', () => {
    const result = runResponse({
      id: randomUUID(),
      requestedBy: 'writer',
      promptMessageId: 'prompt',
      status: AiRunStatus.AwaitingClient,
      startedAt: now,
      leaseExpiresAt: now,
      revision: 10,
      token: 'secret',
      documentState: 'snapshot',
    } as never);
    expect(result).toEqual({
      id: expect.any(String),
      initiatedBy: 'writer',
      promptMessageId: 'prompt',
      status: 'awaiting-client',
      startedAt: now.toISOString(),
    });
  });
});

describe('authorized CRUD HTTP boundary', () => {
  let app: NestExpressApplication;
  let base: string;
  const permissions = vi.fn((userId: string) =>
    Promise.resolve({
      canRead: ['reader', 'writer'].includes(userId),
      canWrite: userId === 'writer',
      canDelete: userId === 'deleter',
    })
  );
  const manager = {
    create: vi.fn((_entity, input) => Object.assign(new AiSessionEntity(), input)),
    save: vi.fn((...args: unknown[]) =>
      Promise.resolve(
        Object.assign(args.at(-1) as object, {
          createdAt: now,
          updatedAt: now,
          lastActivityAt: now,
          version: (args.at(-1) as AiSessionEntity).version ?? 1,
        })
      )
    ),
    findOne: vi.fn(),
    findOneBy: vi.fn(),
    findBy: vi.fn().mockResolvedValue([]),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  const datasource = {
    manager,
    transaction: vi.fn((callback) => callback(manager)),
  };
  const request = (path = `/${sessionId}`, user = 'reader', init: RequestInit = {}) =>
    fetch(`${base}/ai/workspaces/${workspaceId}/sessions${path}`, {
      ...init,
      headers: { 'x-forwarded-id': user, 'content-type': 'application/json' },
    });

  beforeAll(async () => {
    const service = new SessionsService(
      datasource as unknown as DataSource,
      { permissions } as unknown as AuthorizationService
    );
    const module = await Test.createTestingModule({
      controllers: [SessionsController],
      providers: [{ provide: SessionsService, useValue: service }],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
    app.useBodyParser('json', { limit: 512000 });
    app.useGlobalFilters(new AiExceptionFilter());
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    permissions.mockImplementation((userId) =>
      Promise.resolve({
        canRead: ['reader', 'writer'].includes(userId),
        canWrite: userId === 'writer',
        canDelete: userId === 'deleter',
      })
    );
    manager.findOne.mockImplementation((_entity, options) =>
      Promise.resolve(
        options.where.workspaceId === workspaceId && options.where.id === sessionId
          ? Object.assign(new AiSessionEntity(), {
              id: sessionId,
              workspaceId,
              createdBy: 'writer',
              title: 'Shared',
              version: 1,
              createdAt: now,
              updatedAt: now,
              lastActivityAt: now,
            })
          : null
      )
    );
    manager.findOneBy.mockResolvedValue(null);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('requires gateway identity and derives creation authorship from it', async () => {
    expect((await request('', '')).status).toBe(401);
    expect(manager.findOne).not.toHaveBeenCalled();
    const created = await request('', 'writer', { method: 'POST', body: '{}' });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      createdBy: 'writer',
      workspaceId,
      title: 'New conversation',
    });
    expect(
      (await request('', 'writer', { method: 'POST', body: '{"createdBy":"reader"}' })).status
    ).toBe(400);
  });

  it('shares read responses but independently requires write and delete capabilities', async () => {
    const reader = await request();
    const writer = await request(`/${sessionId}`, 'writer');
    expect(reader.status).toBe(200);
    expect(await reader.json()).toEqual(await writer.json());
    for (const user of ['reader', 'deleter']) {
      expect((await request('', user, { method: 'POST', body: '{}' })).status).toBe(403);
      expect(
        (
          await request(`/${sessionId}`, user, {
            method: 'PATCH',
            body: '{"title":"New","version":1}',
          })
        ).status
      ).toBe(403);
    }
    expect((await request(`/${sessionId}`, 'writer', { method: 'DELETE' })).status).toBe(403);
    const deleted = await request(`/${sessionId}`, 'deleter', { method: 'DELETE' });
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe('');
  });

  it('rechecks lost membership, fails closed on authorization outage and does no DB work', async () => {
    expect((await request()).status).toBe(200);
    permissions.mockResolvedValue({ canRead: false, canWrite: false, canDelete: false });
    manager.findOne.mockClear();
    expect((await request()).status).toBe(404);
    expect(manager.findOne).not.toHaveBeenCalled();
    permissions.mockRejectedValue(new Error('private backend details'));
    const result = await request();
    expect(result.status).toBe(503);
    expect(await result.json()).toEqual({
      code: 'authorizationServiceUnavailable',
      message: 'Authorization is unavailable.',
    });
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it('scopes reads and mutations and returns 404 for unknown or cross-workspace IDs', async () => {
    expect((await request(`/${randomUUID()}`)).status).toBe(404);
    const response = await fetch(`${base}/ai/workspaces/${otherWorkspace}/sessions/${sessionId}`, {
      headers: { 'x-forwarded-id': 'reader' },
    });
    expect(response.status).toBe(404);
    for (const method of ['PATCH', 'DELETE']) {
      const result = await fetch(`${base}/ai/workspaces/${otherWorkspace}/sessions/${sessionId}`, {
        method,
        headers: {
          'x-forwarded-id': method === 'PATCH' ? 'writer' : 'deleter',
          'content-type': 'application/json',
        },
        ...(method === 'PATCH' && { body: '{"title":"New","version":1}' }),
      });
      expect(result.status).toBe(404);
    }
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('validates path/query/body and the production body size limit before database work', async () => {
    expect((await request('/bad-id')).status).toBe(400);
    for (const query of ['?limit=0', '?limit=101', '?limit=1&limit=2', '?cursor=bad']) {
      expect((await request(query)).status).toBe(400);
    }
    for (const body of [
      { title: ' ', version: 1 },
      { title: 'New', version: 0 },
      { title: 'New', version: 1, createdBy: 'spoof' },
    ]) {
      expect(
        (
          await request(`/${sessionId}`, 'writer', {
            method: 'PATCH',
            body: JSON.stringify(body),
          })
        ).status
      ).toBe(400);
    }
    expect(
      (
        await request('', 'writer', {
          method: 'POST',
          body: JSON.stringify({ title: 'x'.repeat(512000) }),
        })
      ).status
    ).toBe(413);
    expect(manager.findOne).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('renames with an optimistic version and rejects a stale update', async () => {
    const updated = await request(`/${sessionId}`, 'writer', {
      method: 'PATCH',
      body: '{"title":"  Renamed  ","version":1}',
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ title: 'Renamed', version: 2 });
    const stale = await request(`/${sessionId}`, 'writer', {
      method: 'PATCH',
      body: '{"title":"Lost update","version":2}',
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'staleSessionVersion' });
    expect(manager.findOne.mock.calls.at(-1)?.[1].lock).toEqual({ mode: 'pessimistic_write' });
  });

  it.each([AiRunStatus.Running, AiRunStatus.AwaitingClient])(
    'rejects deletion during %s without granting cancellation takeover',
    async (status) => {
      manager.findOneBy.mockResolvedValue({
        id: randomUUID(),
        requestedBy: 'writer',
        promptMessageId: 'prompt',
        status,
        startedAt: now,
        leaseExpiresAt: now,
        revision: 1,
        token: 'secret',
      });
      const response = await request(`/${sessionId}`, 'deleter', { method: 'DELETE' });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: 'activeRunConflict',
        activeRun: { initiatedBy: 'writer', status },
      });
      expect(manager.delete).not.toHaveBeenCalled();
    }
  );
});

describe('workspace deletion consumer', () => {
  it('uses the generated payload, tolerates replay and propagates cleanup failure for retry', async () => {
    const purgeWorkspace = vi.fn().mockResolvedValue(undefined);
    const consumer = new WorkspaceDeletedController({
      purgeWorkspace,
    } as unknown as SessionsService);
    await consumer.onWorkspaceDeleted({ id: workspaceId });
    await consumer.onWorkspaceDeleted({ id: workspaceId });
    expect(purgeWorkspace).toHaveBeenCalledTimes(2);
    expect(purgeWorkspace).toHaveBeenLastCalledWith(workspaceId);
    await consumer.onWorkspaceDeleted({ id: 'invalid' });
    expect(purgeWorkspace).toHaveBeenCalledTimes(2);
    purgeWorkspace.mockRejectedValue(new Error('DB offline'));
    await expect(consumer.onWorkspaceDeleted({ id: workspaceId })).rejects.toThrow('DB offline');
  });

  it('configures a stable consumer group with retained-event replay', () => {
    const result = getKafkaConfig({
      get: () => ({
        brokers: ['localhost:19092'],
        clientId: 'ai',
        groupId: 'ai-workspace-cleanup',
      }),
    } as never);
    expect(result.options?.consumer).toMatchObject({ groupId: 'ai-workspace-cleanup' });
    expect(result.options?.subscribe).toEqual({ fromBeginning: true });
  });
});
