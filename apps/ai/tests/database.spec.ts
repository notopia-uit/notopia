import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrations } from '../database/migrations';
import { databaseConfigSchema } from '../src/config';
import { getDatabaseConfig } from '../src/config.factory';
import { createDatasourceOptions } from '../src/database/database.provider';
import { AiMessageEntity, AiMessageRole } from '../src/database/entities/ai-message.entity';
import {
  AiRunEntity,
  AiRunStatus,
  WorkflowBindingPhase,
} from '../src/database/entities/ai-run.entity';
import { AiSessionEntity } from '../src/database/entities/ai-session.entity';
import { AiWorkflowCleanupEntity } from '../src/database/entities/ai-workflow-cleanup.entity';
import { lockSessionForAppend } from '../src/database/lock-session-for-append';

it('requires explicit AI-owned database configuration and disables startup schema writes', () => {
  expect(() => databaseConfigSchema.parse({})).toThrow();
  const databaseCfg = {
    host: 'localhost',
    port: 5436,
    username: 'ai',
    password: '',
    database: 'ai',
  };
  const options = createDatasourceOptions({ databaseCfg });
  expect(options.synchronize).toBe(false);
  expect(options.migrationsRun).toBe(false);
  expect(options.entities).toEqual([
    AiSessionEntity,
    AiRunEntity,
    AiMessageEntity,
    AiWorkflowCleanupEntity,
  ]);
});

it('reads database configuration without requiring model or Redis credentials', () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, {
      NOTOPIA_AI_DB_HOST: 'localhost',
      NOTOPIA_AI_DB_PORT: '5436',
      NOTOPIA_AI_DB_USER: 'ai',
      NOTOPIA_AI_DB_PASSWORD: '',
      NOTOPIA_AI_DB_NAME: 'ai',
    });
    expect(getDatabaseConfig()).toMatchObject({ database: 'ai', port: 5436 });
  } finally {
    process.env = saved;
  }
});

describe.skipIf(!process.env.AI_TEST_POSTGRES_URL)('PostgreSQL AI session invariants', () => {
  const database = `ai_test_${randomUUID().replaceAll('-', '')}`;
  let admin: DataSource;
  let datasource: DataSource;
  let second: DataSource;
  let created = false;
  const session = () => ({
    id: randomUUID(),
    workspaceId: randomUUID(),
    title: 'Shared conversation',
    createdBy: 'user-1',
  });
  const run = (sessionId: string) => ({
    id: randomUUID(),
    sessionId,
    requestedBy: 'user-1',
    promptMessageId: randomUUID(),
    status: AiRunStatus.Running,
    startedAt: new Date(),
    leaseExpiresAt: new Date(Date.now() + 120000),
  });
  const message = (sessionId: string, runId: string, sequence = 1) => ({
    id: randomUUID(),
    sessionId,
    runId,
    sequence,
    messageId: randomUUID(),
    role: AiMessageRole.User,
    authorId: 'user-1',
    parts: [{ type: 'text', text: 'Hello' }],
  });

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
      entities: [AiSessionEntity, AiRunEntity, AiMessageEntity, AiWorkflowCleanupEntity],
      migrations,
      synchronize: false,
      migrationsRun: false,
    };
    datasource = new DataSource(options);
    second = new DataSource(options);
    await datasource.initialize();
    await second.initialize();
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

  it('applies to an empty database, reverts and reapplies with indexes and constraints', async () => {
    expect(await datasource.runMigrations()).toHaveLength(migrations.length);
    expect(await datasource.showMigrations()).toBe(false);
    const runner = datasource.createQueryRunner();
    try {
      const table = await runner.getTable('ai_messages');
      expect(
        table?.foreignKeys.find((key) => key.name === 'FK_ai_messages_run')?.columnNames
      ).toEqual(['sessionId', 'runId']);
    } finally {
      await runner.release();
    }
    const indexes = await datasource.query(
      `SELECT indexdef FROM pg_indexes WHERE indexname IN ('UQ_ai_runs_active', 'IDX_ai_sessions_workspace_activity')`
    );
    expect(indexes).toHaveLength(2);
    expect(indexes.map((row: { indexdef: string }) => row.indexdef).join(' ')).toContain('DESC');
    for (const _migration of migrations) await datasource.undoLastMigration();
    expect(await datasource.query(`SELECT to_regclass('ai_sessions') AS name`)).toEqual([
      { name: null },
    ]);
    expect(await datasource.runMigrations()).toHaveLength(migrations.length);
    expect(await datasource.driver.createSchemaBuilder().log()).toMatchObject({ upQueries: [] });
  });

  it('refuses binding-schema rollback while a managed approval wait is active', async () => {
    const parent = session();
    await datasource.manager.insert(AiSessionEntity, parent);
    const waiting = {
      ...run(parent.id),
      status: AiRunStatus.AwaitingApproval,
      workflowPhase: WorkflowBindingPhase.Admitted,
    };
    await datasource.manager.insert(AiRunEntity, waiting);
    await expect(datasource.undoLastMigration()).rejects.toThrow();
    expect((await datasource.manager.findOneByOrFail(AiRunEntity, { id: waiting.id })).status).toBe(
      AiRunStatus.AwaitingApproval
    );
    await datasource.manager.update(AiRunEntity, waiting.id, {
      status: AiRunStatus.Interrupted,
      finishedAt: new Date(),
    });
    await datasource.undoLastMigration();
    expect(await datasource.runMigrations()).toHaveLength(1);
    expect(await datasource.driver.createSchemaBuilder().log()).toMatchObject({ upQueries: [] });
  });

  it('admits only one of two concurrent senders across separate connections', async () => {
    const parent = session();
    await datasource.manager.insert(AiSessionEntity, parent);
    const admit = (source: DataSource) =>
      source.transaction(async (manager) => {
        const locked = await lockSessionForAppend(manager, parent.workspaceId, parent.id);
        if (!locked) throw new Error('Missing test session');
        const accepted = run(parent.id);
        await manager.insert(AiRunEntity, accepted);
        await manager.insert(AiMessageEntity, {
          ...message(parent.id, accepted.id, locked.nextSequence),
          messageId: accepted.promptMessageId,
        });
      });
    const results = await Promise.allSettled([admit(datasource), admit(second)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toMatchObject({
      reason: { driverError: { code: '23505', constraint: 'UQ_ai_runs_active' } },
    });
    expect(await datasource.manager.countBy(AiRunEntity, { sessionId: parent.id })).toBe(1);
    expect(await datasource.manager.countBy(AiMessageEntity, { sessionId: parent.id })).toBe(1);
  });

  it('serializes sequence allocation and refuses append outside a transaction or workspace', async () => {
    const parent = session();
    const accepted = run(parent.id);
    await datasource.manager.insert(AiSessionEntity, parent);
    await datasource.manager.insert(AiRunEntity, accepted);
    const append = (source: DataSource) =>
      source.transaction(async (manager) => {
        const locked = await lockSessionForAppend(manager, parent.workspaceId, parent.id);
        if (!locked) throw new Error('Missing test session');
        await manager.insert(AiMessageEntity, message(parent.id, accepted.id, locked.nextSequence));
      });
    await Promise.all([append(datasource), append(second)]);
    const stored = await datasource.manager.find(AiMessageEntity, {
      where: { sessionId: parent.id },
      order: { sequence: 'ASC' },
    });
    expect(stored.map((row) => row.sequence)).toEqual([1, 2]);
    await expect(
      lockSessionForAppend(datasource.manager, parent.workspaceId, parent.id)
    ).rejects.toThrow('active transaction');
    await datasource.transaction(async (manager) => {
      expect(await lockSessionForAppend(manager, randomUUID(), parent.id)).toBeNull();
    });
  });

  it('enforces duplicate identity, same-session run binding, authorship and bounded fields', async () => {
    const parent = session();
    const other = session();
    const accepted = run(parent.id);
    await datasource.manager.insert(AiSessionEntity, [parent, other]);
    await datasource.manager.insert(AiRunEntity, accepted);
    const prompt = message(parent.id, accepted.id);
    await datasource.manager.insert(AiMessageEntity, prompt);
    for (const [input, constraint] of [
      [{ ...prompt, id: randomUUID(), sequence: 2 }, 'UQ_ai_messages_message_id'],
      [{ ...message(parent.id, accepted.id), sequence: 1 }, 'UQ_ai_messages_sequence'],
      [{ ...message(other.id, accepted.id) }, 'FK_ai_messages_run'],
      [{ ...message(parent.id, accepted.id, 2), authorId: null }, 'CHK_ai_messages_author'],
      [{ ...message(parent.id, accepted.id, 2), sequence: 0 }, 'CHK_ai_messages_sequence'],
    ] as const) {
      await expect(datasource.manager.insert(AiMessageEntity, input)).rejects.toMatchObject({
        driverError: { constraint },
      });
    }
    await expect(
      datasource.manager.insert(AiSessionEntity, { ...session(), title: ' '.repeat(3) })
    ).rejects.toMatchObject({ driverError: { constraint: 'CHK_ai_sessions_title' } });
    await expect(
      datasource.manager.insert(AiSessionEntity, { ...session(), title: 'x'.repeat(201) })
    ).rejects.toMatchObject({ driverError: { code: '22001' } });
  });

  it('keeps awaiting-client runs exclusive, allows a new terminal successor and cascades deletion', async () => {
    const parent = session();
    const accepted = run(parent.id);
    await datasource.manager.insert(AiSessionEntity, parent);
    await datasource.manager.insert(AiRunEntity, {
      ...accepted,
      status: AiRunStatus.AwaitingClient,
    });
    await datasource.manager.insert(AiMessageEntity, message(parent.id, accepted.id));
    await expect(datasource.manager.insert(AiRunEntity, run(parent.id))).rejects.toMatchObject({
      driverError: { constraint: 'UQ_ai_runs_active' },
    });
    await datasource.manager.update(AiRunEntity, accepted.id, {
      status: AiRunStatus.Completed,
      finishedAt: new Date(),
    });
    await expect(
      datasource.manager.insert(AiRunEntity, {
        ...run(parent.id),
        promptMessageId: accepted.promptMessageId,
      })
    ).rejects.toMatchObject({ driverError: { constraint: 'UQ_ai_runs_prompt' } });
    await datasource.manager.insert(AiRunEntity, run(parent.id));
    await datasource.manager.delete(AiSessionEntity, parent.id);
    expect(await datasource.manager.countBy(AiRunEntity, { sessionId: parent.id })).toBe(0);
    expect(await datasource.manager.countBy(AiMessageEntity, { sessionId: parent.id })).toBe(0);
  });
});
