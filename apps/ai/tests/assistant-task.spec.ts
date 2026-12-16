import { createHash, randomUUID } from 'node:crypto';

import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AssistantTaskService } from '../src/usage/assistant-task.service';
import { UsageService } from '../src/usage/usage.service';

describe.skipIf(!process.env.AI_TEST_REDIS_URL)('assistant task admission', () => {
  const owner = { userId: randomUUID(), workspaceId: randomUUID() };
  const accountingOwners = [owner];
  const config = {
    redisUrl: process.env.AI_TEST_REDIS_URL!,
    timeoutMs: 120000,
    maxSteps: 10,
    concurrentStreams: 1,
    requestsPerMinute: 20,
  };
  let usage: UsageService;
  let tasks: AssistantTaskService;
  let redis: Redis;
  const owned: string[] = [];
  beforeAll(async () => {
    usage = new UsageService(config);
    tasks = new AssistantTaskService(usage);
    redis = new Redis(config.redisUrl);
    await new Promise<void>((resolve) => redis.once('ready', resolve));
    await vi.waitFor(() => usage.pingRedis());
  });
  afterAll(async () => {
    if (!redis) return;
    if (owned.length) await redis.del(...owned.map((id) => `ai:task:${id}`));
    for (const account of accountingOwners) {
      const user = createHash('sha256').update(account.userId).digest('hex');
      const accounting = await redis.keys(`ai:*:${account.workspaceId}:*`);
      await redis.del(`ai:streams:${user}`, `ai:rate:${user}`, ...accounting);
    }
    await redis.quit();
    usage.onModuleDestroy();
  });
  const create = async (timeoutMs = 120000) => {
    const task = await tasks.create(owner, randomUUID(), [], { timeoutMs, maxSteps: 10 });
    owned.push(task.id);
    return task;
  };
  const pending = [
    { toolCallId: 'open-1', toolName: 'openNoteForEditing', input: { noteId: owner.workspaceId } },
  ];
  const approval = {
    approvalId: 'approval-1',
    toolCallId: 'call-1',
    toolName: 'sensitiveProof',
    input: { values: [], exact: ' unchanged ' },
    preview: { title: 'Proof only', description: 'No product mutation' },
  };
  it.each([true, false])('claims approved=%s once under concurrent decisions', async (approved) => {
    const task = await create();
    const expiry = await redis.pexpiretime(`ai:task:${task.id}`);
    const waiting = await tasks.registerApproval(task.id, 0, [], approval, 1);
    expect(waiting).toMatchObject({
      state: 'awaiting-approval',
      revision: 1,
      remainingSteps: 9,
      deadline: task.deadline,
      pendingApproval: approval,
    });
    expect(await redis.pexpiretime(`ai:task:${task.id}`)).toBe(expiry);
    expect(await tasks.pendingApproval(owner, task.id)).toEqual(waiting);
    const results = await Promise.allSettled([
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, approved),
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, approved),
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, !approved),
    ]);
    const successes = results.filter((result) => result.status === 'fulfilled');
    expect(successes).toHaveLength(1);
    const won = successes[0].value.approvalDecisions![approval.approvalId];
    await expect(
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, won)
    ).rejects.toMatchObject({ response: { code: 'approvalAlreadyApplied' } });
    await expect(
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, !won)
    ).rejects.toMatchObject({ response: { code: 'approvalDecisionConflict' } });
    expect(successes[0].value).toMatchObject({
      state: 'running',
      revision: 2,
      remainingSteps: 9,
      pendingApproval: approval,
    });
  });
  it('fences approval scope, revision, stale IDs and cancellation without consuming a valid decision', async () => {
    const bound = { ...owner, sessionId: randomUUID(), runId: randomUUID() };
    const task = await tasks.create(bound, randomUUID(), [], config);
    owned.push(task.id);
    const waiting = await tasks.registerApproval(task.id, 0, [], approval, 1);
    for (const wrong of [
      owner,
      { ...bound, userId: 'other' },
      { ...bound, workspaceId: randomUUID() },
      { ...bound, sessionId: randomUUID() },
      { ...bound, runId: randomUUID() },
    ]) {
      await expect(tasks.pendingApproval(wrong, task.id)).rejects.toThrow();
      await expect(
        tasks.claimApproval(wrong, task.id, 1, approval.approvalId, true)
      ).rejects.toThrow();
    }
    await expect(
      tasks.claimApproval(bound, task.id, 0, approval.approvalId, true)
    ).rejects.toThrow();
    await expect(tasks.claimApproval(bound, task.id, 1, 'forged', true)).rejects.toThrow();
    await expect(tasks.claim(bound, task.id, 'not-a-browser-token')).rejects.toThrow();
    await expect(
      tasks.registerApproval(task.id, 1, [], { ...approval, approvalId: 'overwrite' }, 1)
    ).rejects.toThrow();
    expect((await tasks.pendingApproval(bound, task.id)).revision).toBe(waiting.revision);
    await tasks.finish(bound, task.id, 'cancelled', waiting.revision);
    await expect(
      tasks.claimApproval(bound, task.id, 1, approval.approvalId, true)
    ).rejects.toThrow();
    await tasks.finish(bound, task.id, 'completed');
    expect(JSON.parse((await redis.get(`ai:task:${task.id}`))!).state).toBe('cancelled');
  });
  it('retains decisions across rounds while rejecting expiry, reused IDs and exhausted steps', async () => {
    const task = await create();
    const waiting = await tasks.registerApproval(task.id, 0, [], approval, 1);
    const claimed = await tasks.claimApproval(
      owner,
      task.id,
      waiting.revision,
      approval.approvalId,
      true
    );
    await expect(
      tasks.registerApproval(task.id, claimed.revision, [], approval, 1)
    ).rejects.toThrow();
    await expect(
      tasks.registerApproval(task.id, claimed.revision, [], { ...approval, approvalId: 'next' }, 9)
    ).rejects.toThrow();
    const next = await tasks.registerApproval(
      task.id,
      claimed.revision,
      [],
      { ...approval, approvalId: 'next' },
      1
    );
    expect(next.remainingSteps).toBe(8);
    await expect(
      tasks.claimApproval(owner, task.id, next.revision, approval.approvalId, true)
    ).rejects.toMatchObject({ response: { code: 'approvalAlreadyApplied' } });
    await redis.pexpireat(`ai:task:${task.id}`, Date.now() - 1);
    await expect(tasks.pendingApproval(owner, task.id)).rejects.toThrow();
    await expect(
      tasks.claimApproval(owner, task.id, next.revision, 'next', false)
    ).rejects.toThrow();
  });
  it('Stop fences concurrent approval consumption and cannot be overwritten by a late decision', async () => {
    const task = await create();
    const waiting = await tasks.registerApproval(task.id, 0, [], approval, 1);
    await Promise.allSettled([
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, true),
      tasks.finish(owner, task.id, 'cancelled'),
    ]);
    expect(JSON.parse((await redis.get(`ai:task:${task.id}`))!).state).toBe('cancelled');
    await expect(
      tasks.claimApproval(owner, task.id, waiting.revision, approval.approvalId, true)
    ).rejects.toThrow();
  });
  it.each([true, false])(
    'execution fencing requires a live exact approved claim (approved=%s)',
    async (approved) => {
      const bound = { ...owner, sessionId: randomUUID(), runId: randomUUID() };
      const task = await tasks.create(bound, randomUUID(), [], config);
      owned.push(task.id);
      const waiting = await tasks.registerApproval(task.id, 0, [], approval, 1);
      await expect(tasks.assertApprovalExecution(waiting, approval.toolCallId)).rejects.toThrow();
      const claimed = await tasks.claimApproval(
        bound,
        task.id,
        waiting.revision,
        approval.approvalId,
        approved
      );
      if (!approved) {
        await expect(tasks.assertApprovalExecution(claimed, approval.toolCallId)).rejects.toThrow();
        return;
      }
      await expect(
        tasks.assertApprovalExecution(claimed, approval.toolCallId)
      ).resolves.toBeUndefined();
      for (const changed of [
        { ...claimed, id: randomUUID() },
        { ...claimed, revision: claimed.revision - 1 },
        { ...claimed, pendingApproval: { ...approval, approvalId: 'forged' } },
        ...[
          { ...bound, userId: 'other' },
          { ...bound, workspaceId: randomUUID() },
          { ...bound, sessionId: randomUUID() },
          { ...bound, runId: randomUUID() },
        ].map((scope) => ({ ...claimed, owner: scope })),
      ]) {
        await expect(tasks.assertApprovalExecution(changed, approval.toolCallId)).rejects.toThrow();
      }
      await expect(tasks.assertApprovalExecution(claimed, 'forged-call')).rejects.toThrow();
      await tasks.finish(bound, task.id, 'cancelled');
      await expect(tasks.assertApprovalExecution(claimed, approval.toolCallId)).rejects.toThrow();
    }
  );
  it('releases waiting capacity and reacquires continuation capacity without another debit', async () => {
    const account = { userId: randomUUID(), workspaceId: randomUUID() };
    accountingOwners.push(account);
    const reservation = await usage.reserve(account.workspaceId, account.userId, randomUUID(), 10);
    await reservation.start();
    const task = await tasks.create(account, randomUUID(), [], config);
    owned.push(task.id);
    const waiting = await tasks.registerApproval(task.id, 0, [], approval, 1);
    await reservation.release();
    const keys = await redis.keys(`ai:usage:${account.workspaceId}:*`);
    expect(keys).toHaveLength(1);
    const before = await Promise.all(keys.map((key) => redis.get(key)));
    expect(before).toEqual(['1']);
    await tasks.claimApproval(account, task.id, waiting.revision, approval.approvalId, true);
    const lease = await usage.acquireContinuationLease(account.userId);
    try {
      expect(await Promise.all(keys.map((key) => redis.get(key)))).toEqual(before);
    } finally {
      await lease.release();
      await tasks.finish(account, task.id, 'completed');
    }
  });
  it('claimIsSingleUse: parallel claims execute once', async () => {
    const task = await create();
    const ticket = await tasks.suspend(task.id, task.revision, [], pending, owner.workspaceId, 1);
    const results = await Promise.allSettled([
      tasks.claim(owner, task.id, ticket.token),
      tasks.claim(owner, task.id, ticket.token),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const result = results.find((result) => result.status === 'fulfilled');
    expect(result?.value).toMatchObject({
      remainingSteps: 9,
      targetNoteId: owner.workspaceId,
      deadline: task.deadline,
    });
    expect(await redis.get(`ai:task:${task.id}`)).not.toContain(ticket.token);
  });
  it('ownerCannotBeChanged and forged tokens do not consume the real token', async () => {
    const task = await create();
    const ticket = await tasks.suspend(task.id, 0, [], pending, undefined, 1);
    await expect(
      tasks.claim({ ...owner, userId: 'other' }, task.id, ticket.token)
    ).rejects.toThrow();
    await expect(
      tasks.claim({ ...owner, workspaceId: 'other' }, task.id, ticket.token)
    ).rejects.toThrow();
    await expect(tasks.claim(owner, task.id, 'forged')).rejects.toThrow();
    await expect(tasks.claim(owner, task.id, ticket.token)).resolves.toMatchObject({
      state: 'running',
    });
  });
  it('expiredTaskCannotResume and suspension never extends expiry', async () => {
    const task = await create();
    const expiry = await redis.pexpiretime(`ai:task:${task.id}`);
    const ticket = await tasks.suspend(task.id, 0, [], pending, undefined, 1);
    expect(await redis.pexpiretime(`ai:task:${task.id}`)).toBe(expiry);
    await redis.pexpireat(`ai:task:${task.id}`, Date.now() - 1);
    await expect(tasks.claim(owner, task.id, ticket.token)).rejects.toThrow();
  });
  it.each(['completed', 'cancelled', 'failed'] as const)(
    'terminalTaskCannotResume: %s',
    async (outcome) => {
      const task = await create();
      const ticket = await tasks.suspend(task.id, 0, [], pending, undefined, 1);
      await tasks.finish(owner, task.id, outcome);
      await expect(tasks.claim(owner, task.id, ticket.token)).rejects.toThrow();
    }
  );
  it('preserves empty arrays inside recorded tool inputs and metadata', async () => {
    const task = await create();
    const messages = [
      {
        id: 'prompt',
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: 'edit' }],
        metadata: { blocks: [] },
      },
    ];
    const calls = [
      { toolCallId: 'edit', toolName: 'applyDocumentOperations', input: { operations: [] } },
    ];
    const ticket = await tasks.suspend(task.id, 0, messages, calls, undefined, 1);
    const claimed = await tasks.claim(owner, task.id, ticket.token);
    expect(claimed.messages).toEqual(messages);
    expect(claimed.pendingCalls).toEqual(calls);
  });
  it('suspendCannotOverwriteCancelledTask', async () => {
    const task = await create();
    await tasks.finish(owner, task.id, 'cancelled');
    await expect(tasks.suspend(task.id, 0, [], pending, undefined, 1)).rejects.toThrow();
  });
  it('binds session/run IDs without consuming the ticket on a claim or cancel mismatch', async () => {
    const bound = { ...owner, sessionId: randomUUID(), runId: randomUUID() };
    const task = await tasks.create(bound, randomUUID(), [], { timeoutMs: 120000, maxSteps: 10 });
    owned.push(task.id);
    const ticket = await tasks.suspend(task.id, 0, [], pending, undefined, 1);
    for (const wrong of [
      owner,
      { ...bound, sessionId: randomUUID() },
      { ...bound, runId: randomUUID() },
    ]) {
      await expect(tasks.claim(wrong, task.id, ticket.token)).rejects.toThrow();
      await expect(tasks.finish(wrong, task.id, 'cancelled')).rejects.toThrow();
    }
    expect((await tasks.claim(bound, task.id, ticket.token)).owner).toEqual(bound);
    await expect(tasks.claim(bound, task.id, ticket.token)).rejects.toThrow();
  });
  it('fences a late finish after a continuation claimed a newer revision', async () => {
    const task = await create();
    const ticket = await tasks.suspend(task.id, 0, [], pending, undefined, 1);
    const claimed = await tasks.claim(owner, task.id, ticket.token);
    await expect(tasks.finish(owner, task.id, 'failed', 0)).rejects.toThrow();
    expect(JSON.parse((await redis.get(`ai:task:${task.id}`))!).state).toBe('running');
    await tasks.finish(owner, task.id, 'completed', claimed.revision);
  });
  it('rejects exhausted steps and oversized transcripts', async () => {
    const task = await create();
    await expect(tasks.suspend(task.id, 0, [], pending, undefined, 10)).rejects.toThrow();
    await expect(
      tasks.suspend(
        task.id,
        0,
        [{ id: 'x', role: 'user', parts: [{ type: 'text', text: 'x'.repeat(512000) }] }],
        pending,
        undefined,
        1
      )
    ).rejects.toThrow();
  });
  it('continuationLeaseDoesNotDebit and shares initial admission capacity', async () => {
    const reservation = await usage.reserve(owner.workspaceId, owner.userId, 'prompt', 2);
    await reservation.start();
    await expect(usage.acquireContinuationLease(owner.userId)).rejects.toThrow();
    await reservation.release();
    const before = await redis.keys(`ai:usage:${owner.workspaceId}:*`);
    const lease = await usage.acquireContinuationLease(owner.userId);
    await expect(usage.reserve(owner.workspaceId, owner.userId, 'second', 2)).rejects.toThrow();
    expect(await redis.get(before[0])).toBe('1');
    await lease.release();
    await lease.release();
    const next = await usage.acquireContinuationLease(owner.userId);
    await next.release();
  });
  it('continuations and initial reservations share the rate limit', async () => {
    const user = createHash('sha256').update(owner.userId).digest('hex');
    await redis.set(`ai:rate:${user}`, 19, 'EX', 60);
    const lease = await usage.acquireContinuationLease(owner.userId);
    await lease.release();
    await expect(usage.acquireContinuationLease(owner.userId)).rejects.toThrow();
    await expect(
      usage.reserve(owner.workspaceId, owner.userId, 'rate-rejected', 2)
    ).rejects.toThrow();
  });
});
