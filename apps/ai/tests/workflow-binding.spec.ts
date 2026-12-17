import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { migrations } from '../database/migrations';
import type { AuthorizationService } from '../src/authorization/authorization.service';
import { AiMessageEntity } from '../src/database/entities/ai-message.entity';
import {
  AiRunEntity,
  AiRunStatus,
  WorkflowBindingPhase as Phase,
} from '../src/database/entities/ai-run.entity';
import { AiSessionEntity } from '../src/database/entities/ai-session.entity';
import { AiWorkflowCleanupEntity } from '../src/database/entities/ai-workflow-cleanup.entity';
import { SessionRunsService } from '../src/sessions/session-runs.service';
import { SessionsService } from '../src/sessions/sessions.service';
import { RunBindingService } from '../src/workflow/run-binding.service';
import { RunReconciliationService } from '../src/workflow/run-reconciliation.service';
import type { WorkflowExecutionService } from '../src/workflow/workflow-execution.service';

describe.skipIf(!process.env.AI_TEST_POSTGRES_URL)('Workflow application binding', () => {
  let admin: DataSource;
  let database: DataSource;
  let second: DataSource;
  let sessions: SessionsService;
  let runs: SessionRunsService;
  let bindings: RunBindingService;
  const name = `ai_binding_${randomUUID().replaceAll('-', '')}`;
  const runtime = new Map<
    string,
    {
      id: string;
      status: string;
      completedAt?: Date;
      exists?: boolean;
    }
  >();
  const executions = {
    startOnce: vi.fn((id: string) => {
      if (!runtime.has(id)) runtime.set(id, { id: `wrun_${id}`, status: 'running' });
      return Promise.resolve(runtime.get(id)!.id);
    }),
    find: vi.fn((id: string) => Promise.resolve(runtime.get(id))),
    cancel: vi.fn((id: string) => {
      for (const run of runtime.values()) if (run.id === id) run.status = 'cancelled';
      return Promise.resolve();
    }),
  };
  const executionService = executions as unknown as WorkflowExecutionService;
  const authorization = {
    permissions: () => Promise.resolve({ canRead: true, canWrite: true, canDelete: true }),
  } as unknown as AuthorizationService;
  const workflow = () => Promise.resolve();

  beforeAll(async () => {
    admin = new DataSource({ type: 'postgres', url: process.env.AI_TEST_POSTGRES_URL });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(process.env.AI_TEST_POSTGRES_URL!);
    url.pathname = `/${name}`;
    const options = {
      type: 'postgres' as const,
      url: url.toString(),
      entities: [AiSessionEntity, AiRunEntity, AiMessageEntity, AiWorkflowCleanupEntity],
      migrations,
      synchronize: false,
    };
    database = new DataSource(options);
    second = new DataSource(options);
    await database.initialize();
    await database.runMigrations();
    await second.initialize();
    sessions = new SessionsService(database, authorization);
    runs = new SessionRunsService(database);
    bindings = new RunBindingService(database, executionService);
  }, 15000);

  afterAll(async () => {
    if (second?.isInitialized) await second.destroy();
    if (database?.isInitialized) await database.destroy();
    if (admin?.isInitialized) {
      await admin.query(`DROP DATABASE IF EXISTS "${name}"`);
      await admin.destroy();
    }
  });

  async function admit() {
    const workspaceId = randomUUID();
    const session = await sessions.create('writer', workspaceId, {});
    return runs.admit(
      'writer',
      workspaceId,
      session.id,
      {
        id: randomUUID(),
        role: 'user',
        parts: [{ type: 'text', text: 'One prompt' }],
      },
      120000
    );
  }

  async function reserved() {
    const binding = await admit();
    let run = await bindings.markWorkflowManaged(binding);
    run = await bindings.markReservationStarted(binding.owner, run.revision);
    run = await bindings.markReservationConfirmed(binding.owner, run.revision);
    return { binding, run };
  }

  const read = (id: string) => database.manager.findOneByOrFail(AiRunEntity, { id });

  it('does not reserve, refund or start work while recovering unconfirmed admission', async () => {
    for (const phase of [Phase.Admitted, Phase.Reserving, Phase.Reserved]) {
      const binding = await admit();
      let run = await bindings.markWorkflowManaged(binding);
      if (phase !== Phase.Admitted)
        run = await bindings.markReservationStarted(binding.owner, run.revision);
      if (phase === Phase.Reserved)
        run = await bindings.markReservationConfirmed(binding.owner, run.revision);
      const before = executions.startOnce.mock.calls.length;
      await new RunReconciliationService(second, executionService).reconcile(run);
      expect(executions.startOnce.mock.calls.length).toBe(before);
      expect(await read(run.id)).toMatchObject({
        workflowPhase: phase,
        status: AiRunStatus.Running,
        revision: run.revision,
        leaseExpiresAt: new Date(binding.deadline),
      });
    }
  });

  it('binds one execution across concurrent replicas without replacing the prompt or deadline', async () => {
    const { binding, run } = await reserved();
    const replica = new RunBindingService(second, executionService);
    const ids = await Promise.all([
      bindings.ensureStarted(binding.owner, workflow, []),
      replica.ensureStarted(binding.owner, workflow, []),
    ]);
    expect(new Set(ids).size).toBe(1);
    const saved = await read(run.id);
    expect(saved).toMatchObject({
      workflowPhase: Phase.Bound,
      workflowRunId: ids[0],
      requestedBy: 'writer',
      leaseExpiresAt: new Date(binding.deadline),
    });
    expect(await bindings.requireExecution(binding.owner, ids[0])).toMatchObject({
      owner: binding.owner,
      deadline: binding.deadline,
      revision: saved.revision,
    });
    await expect(
      bindings.requireExecution(binding.owner, 'foreign-execution')
    ).rejects.toMatchObject({ status: 409 });
    expect(await database.manager.countBy(AiMessageEntity, { runId: run.id })).toBe(1);
    expect(await replica.ensureStarted(binding.owner, workflow, [])).toBe(ids[0]);
  });

  it('recovers a successful start with a lost response and projects a missed terminal write', async () => {
    const { binding, run } = await reserved();
    executions.startOnce.mockImplementationOnce((id) => {
      runtime.set(id, { id: `wrun_${id}`, status: 'running' });
      return Promise.reject(new Error('response lost after admission'));
    });
    await expect(bindings.ensureStarted(binding.owner, workflow, [])).rejects.toThrow(
      'response lost'
    );
    expect((await read(run.id)).workflowPhase).toBe(Phase.Starting);
    await new RunReconciliationService(second, executionService).reconcile(await read(run.id));
    const recovered = await read(run.id);
    expect(recovered.workflowRunId).toBe(runtime.get(run.id)!.id);
    runtime.get(run.id)!.status = 'completed';
    await new RunReconciliationService(second, executionService).reconcile(recovered);
    expect(await read(run.id)).toMatchObject({
      status: AiRunStatus.Completed,
      leaseExpiresAt: new Date(binding.deadline),
    });
    expect(await database.manager.countBy(AiMessageEntity, { runId: run.id })).toBe(1);
  });

  it('keeps an uncreated start candidate uncertain, then fences it at the original deadline', async () => {
    const { binding, run } = await reserved();
    executions.startOnce.mockImplementationOnce((id) => {
      runtime.set(id, { id: `candidate_${id}`, status: 'pending', exists: false });
      return Promise.reject(new Error('candidate creation outcome uncertain'));
    });
    await expect(bindings.ensureStarted(binding.owner, workflow, [])).rejects.toThrow('uncertain');
    const reconciliation = new RunReconciliationService(second, executionService);
    await reconciliation.reconcile(await read(run.id));
    expect(await read(run.id)).toMatchObject({
      workflowPhase: Phase.Starting,
      workflowRunId: null,
    });
    await database.query(
      `UPDATE ai_runs SET "startedAt" = now() - interval '2 minutes',
      "leaseExpiresAt" = now() - interval '1 second' WHERE id = $1`,
      [run.id]
    );
    await reconciliation.reconcile(await read(run.id));
    await reconciliation.sweep();
    expect(runtime.get(run.id)!.status).toBe('cancelled');
    expect((await read(run.id)).status).toBe(AiRunStatus.Interrupted);
  });

  it('requires confirmed reservation and rejects owner/scope/revision changes', async () => {
    const binding = await admit();
    const run = await bindings.markWorkflowManaged(binding);
    await expect(bindings.ensureStarted(binding.owner, workflow, [])).rejects.toMatchObject({
      status: 409,
    });
    for (const owner of [
      { ...binding.owner, workspaceId: randomUUID() },
      { ...binding.owner, sessionId: randomUUID() },
      { ...binding.owner, runId: randomUUID() },
    ])
      await expect(bindings.markWorkflowManaged({ ...binding, owner })).rejects.toMatchObject({
        status: 404,
      });
    await expect(
      bindings.markWorkflowManaged({
        ...binding,
        owner: { ...binding.owner, userId: 'other' },
      })
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      bindings.markWorkflowManaged({
        ...binding,
        owner: { ...binding.owner, runId: undefined },
      })
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      bindings.markReservationStarted(binding.owner, run.revision - 1)
    ).rejects.toMatchObject({ status: 409 });
  });

  it('keeps approval/browser waits active, private and fenced against late writes', async () => {
    const { binding, run } = await reserved();
    const id = await bindings.ensureStarted(binding.owner, workflow, []);
    let current = await read(run.id);
    for (const kind of ['approval', 'browser'] as const) {
      current = await bindings.pending(binding.owner, current.revision, id, {
        kind,
        toolCallId: 'exact-call',
        ...(kind === 'approval' && { approvalId: 'native-id' }),
      });
      await expect(
        sessions.delete('writer', binding.owner.workspaceId, run.sessionId)
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        runs.admit(
          'writer',
          binding.owner.workspaceId,
          run.sessionId,
          {
            id: randomUUID(),
            role: 'user',
            parts: [{ type: 'text', text: 'Duplicate' }],
          },
          120000
        )
      ).rejects.toMatchObject({ status: 409 });
      await new RunReconciliationService(second, executionService).reconcile(current);
      expect((await read(run.id)).status).toBe(current.status);
    }
    await expect(
      bindings.pending(binding.owner, current.revision, id, {
        kind: 'approval',
        toolCallId: 'call',
        approvalId: 'id',
        token: 'secret',
      } as any)
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      bindings.pending(binding.owner, current.revision - 1, id, null)
    ).rejects.toMatchObject({ status: 409 });
    expect(
      JSON.stringify(await sessions.get('writer', binding.owner.workspaceId, run.sessionId))
    ).not.toContain('wrun_');
  });

  it('uses runtime-aware expiry without the legacy sweep overriding a bound execution', async () => {
    const { binding, run } = await reserved();
    await bindings.ensureStarted(binding.owner, workflow, []);
    await database.query(
      `UPDATE ai_runs SET "startedAt" = now() - interval '2 minutes',
      "leaseExpiresAt" = now() - interval '1 second' WHERE id = $1`,
      [run.id]
    );
    await runs.sweep();
    expect((await read(run.id)).status).toBe(AiRunStatus.Running);
    const reconciliation = new RunReconciliationService(second, executionService);
    await reconciliation.reconcile(await read(run.id));
    expect(await read(run.id)).toMatchObject({
      status: AiRunStatus.Interrupted,
      errorCode: 'runExpired',
    });
    await reconciliation.sweep();
    expect(runtime.get(run.id)!.status).toBe('cancelled');
    await expect(bindings.ensureStarted(binding.owner, workflow, [])).rejects.toMatchObject({
      status: 409,
    });
  });

  it.each([
    ['failed', AiRunStatus.Failed, 'workflowFailed'],
    ['cancelled', AiRunStatus.Cancelled, null],
    ['missing', AiRunStatus.Interrupted, 'workflowMissing'],
  ])(
    'projects a %s execution without admitting a replacement',
    async (outcome, status, errorCode) => {
      const { binding, run } = await reserved();
      await bindings.ensureStarted(binding.owner, workflow, []);
      if (outcome === 'missing') runtime.delete(run.id);
      else runtime.get(run.id)!.status = outcome;
      const starts = executions.startOnce.mock.calls.length;
      await new RunReconciliationService(second, executionService).reconcile(await read(run.id));
      expect(await read(run.id)).toMatchObject({ status, errorCode });
      expect(executions.startOnce.mock.calls.length).toBe(starts);
      await sessions.delete('writer', binding.owner.workspaceId, run.sessionId);
      expect(
        await database.manager.findOneBy(AiWorkflowCleanupEntity, { runId: run.id })
      ).not.toBeNull();
    }
  );

  it('preserves completion before the deadline even when reconciliation arrives after it', async () => {
    const { binding, run } = await reserved();
    await bindings.ensureStarted(binding.owner, workflow, []);
    const completedAt = new Date(Date.now() - 2000);
    Object.assign(runtime.get(run.id)!, { status: 'completed', completedAt });
    await database.query(
      `UPDATE ai_runs SET "startedAt" = now() - interval '2 minutes',
      "leaseExpiresAt" = now() - interval '1 second' WHERE id = $1`,
      [run.id]
    );
    await new RunReconciliationService(second, executionService).reconcile(await read(run.id));
    expect(await read(run.id)).toMatchObject({
      status: AiRunStatus.Completed,
      finishedAt: completedAt,
    });
  });

  it('retains deletion cleanup during a racing start and never resurrects deleted records', async () => {
    const { binding, run } = await reserved();
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    executions.startOnce.mockImplementationOnce(async (id) => {
      entered.resolve();
      await release.promise;
      runtime.set(id, { id: `wrun_${id}`, status: 'running' });
      return runtime.get(id)!.id;
    });
    const starting = bindings.ensureStarted(binding.owner, workflow, []);
    await entered.promise;
    await sessions.purgeWorkspace(binding.owner.workspaceId);
    expect(
      await database.manager.findOneBy(AiWorkflowCleanupEntity, { runId: run.id })
    ).not.toBeNull();
    // An early scan sees no execution; the tombstone must remain for the late admission.
    await new RunReconciliationService(second, executionService).sweep();
    release.resolve();
    await expect(starting).rejects.toMatchObject({ status: 404 });
    await new RunReconciliationService(second, executionService).sweep();
    expect(runtime.get(run.id)!.status).toBe('cancelled');
    expect(await database.manager.countBy(AiRunEntity, { id: run.id })).toBe(0);
    expect(await database.manager.countBy(AiSessionEntity, { id: run.sessionId })).toBe(0);
    await expect(
      bindings.requireExecution(binding.owner, runtime.get(run.id)!.id)
    ).rejects.toMatchObject({ status: 404 });
  });

  it('leaves projections unchanged on runtime outages and ignores stale snapshots', async () => {
    const { binding, run } = await reserved();
    await bindings.ensureStarted(binding.owner, workflow, []);
    const snapshot = await read(run.id);
    const reconciliation = new RunReconciliationService(second, executionService);
    executions.find.mockRejectedValueOnce(new Error('World unavailable'));
    await expect(reconciliation.reconcile(snapshot)).rejects.toThrow('World unavailable');
    expect(await read(run.id)).toMatchObject({
      revision: snapshot.revision,
      status: snapshot.status,
    });
    await bindings.pending(binding.owner, snapshot.revision, snapshot.workflowRunId!, {
      kind: 'browser',
      toolCallId: 'call',
    });
    runtime.get(run.id)!.status = 'completed';
    await reconciliation.reconcile(snapshot);
    expect((await read(run.id)).status).toBe(AiRunStatus.AwaitingClient);
    await reconciliation.reconcile(await read(run.id));
    expect((await read(run.id)).status).toBe(AiRunStatus.Completed);
  });

  it('rotates bounded scans instead of starving runs behind a long-lived wait', async () => {
    const parents = Array.from({ length: 101 }, () => ({
      id: randomUUID(),
      workspaceId: randomUUID(),
      title: 'Scan fixture',
      createdBy: 'writer',
    }));
    await database.manager.insert(AiSessionEntity, parents);
    const pending = parents.map((parent) => ({
      id: randomUUID(),
      sessionId: parent.id,
      requestedBy: 'writer',
      promptMessageId: randomUUID(),
      status: AiRunStatus.Running,
      workflowPhase: Phase.Reserving,
      startedAt: new Date(),
      leaseExpiresAt: new Date(Date.now() + 120000),
    }));
    await database.manager.insert(AiRunEntity, pending);
    const before = executions.find.mock.calls.length;
    const reconciliation = new RunReconciliationService(second, executionService);
    for (let index = 0; index < 3; index += 1) await reconciliation.sweep();
    const inspected = new Set(executions.find.mock.calls.slice(before).map(([id]) => id));
    expect(pending.every((run) => inspected.has(run.id))).toBe(true);
    expect(
      await database.manager.countBy(AiRunEntity, { workflowPhase: Phase.Reserving })
    ).toBeGreaterThanOrEqual(101);
  });
});
