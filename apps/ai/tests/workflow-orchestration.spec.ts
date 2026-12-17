import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  streams: new Map<string, unknown[]>(),
  resume: vi.fn(),
}));
vi.mock('workflow/api', () => ({
  getRun: () => ({
    getReadable: ({ namespace = 'public', startIndex = 0 } = {}) =>
      new ReadableStream({
        start(controller) {
          for (const chunk of (sdk.streams.get(namespace) ?? []).slice(startIndex))
            controller.enqueue(chunk);
          controller.close();
        },
      }),
  }),
  resumeHook: (...args: unknown[]) => sdk.resume(...args),
}));

import { AssistantApprovalService } from '../src/ai/approval/approval.service';
import { AssistantCancellationService } from '../src/ai/assistant-cancellation.service';
import { AssistantResultsService } from '../src/ai/assistant-results.service';
import type { AssistantApprovalBody } from '../src/ai/chat-request.dto';
import { AiRunStatus, WorkflowBindingPhase } from '../src/database/entities/ai-run.entity';
import { AssistantOrchestrationService } from '../src/workflow/assistant-orchestration.service';
import {
  assistantBoundaryNamespace,
  assistantDecisionNamespace,
  assistantWaitNamespace,
  type AssistantWait,
} from '../src/workflow/assistant-state';

function setup() {
  sdk.streams.clear();
  sdk.resume.mockReset().mockResolvedValue(undefined);
  const owner = {
    userId: 'writer',
    workspaceId: randomUUID(),
    sessionId: randomUUID(),
    runId: randomUUID(),
  };
  const deadline = Date.now() + 60000;
  const approval = {
    approvalId: 'native-approval',
    toolCallId: 'exact-call',
    toolName: 'sensitiveProof',
    input: { value: 'original' },
    preview: { title: 'Proof', description: 'Original input' },
  };
  const wait: AssistantWait = {
    state: {
      owner,
      deadline,
      remainingSteps: 9,
      promptId: 'prompt',
      messages: [
        { id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Proof' }] },
        {
          id: 'response',
          role: 'assistant',
          parts: [
            {
              type: 'tool-sensitiveProof',
              toolCallId: approval.toolCallId,
              input: approval.input,
              state: 'approval-requested',
              approval: { id: approval.approvalId },
            },
          ],
        },
      ],
    },
    calls: [],
    approval,
    hookToken: 'private-only',
  };
  const run = {
    workflowRunId: 'world-run',
    workflowPhase: WorkflowBindingPhase.Bound,
    workflowPending: {
      kind: 'approval',
      toolCallId: approval.toolCallId,
      approvalId: approval.approvalId,
    },
    leaseExpiresAt: new Date(deadline),
  };
  sdk.streams.set(assistantWaitNamespace(approval.toolCallId), [wait]);
  sdk.streams.set(assistantBoundaryNamespace(approval.toolCallId), [{ startIndex: 1 }]);
  sdk.streams.set('public', [
    { type: 'finish' },
    { type: 'start', messageId: 'response' },
    { type: 'finish' },
    { type: 'start', messageId: 'must-not-replay-next-segment' },
  ]);
  const database = {
    manager: {
      findOneByOrFail: vi.fn().mockResolvedValue(run),
      findOneBy: vi.fn().mockResolvedValue(run),
    },
  };
  const bindings = {
    requireExecution: vi.fn().mockResolvedValue({ owner, deadline, revision: 1 }),
    markWorkflowManaged: vi
      .fn()
      .mockResolvedValue({ workflowPhase: WorkflowBindingPhase.Admitted, revision: 1 }),
    markReservationStarted: vi
      .fn()
      .mockResolvedValue({ workflowPhase: WorkflowBindingPhase.Reserving, revision: 2 }),
    markReservationConfirmed: vi
      .fn()
      .mockResolvedValue({ workflowPhase: WorkflowBindingPhase.Reserved, revision: 3 }),
    ensureStarted: vi.fn().mockResolvedValue('world-run'),
  };
  const runs = {
    controlBinding: vi.fn().mockResolvedValue({ owner, deadline, revision: 1 }),
    checkpoint: vi.fn().mockResolvedValue(undefined),
    history: vi.fn().mockResolvedValue([wait.state.messages[0]]),
  };
  const sessions = { authorize: vi.fn().mockResolvedValue(undefined) };
  const authorization = {
    permissions: vi.fn().mockResolvedValue({ canRead: true, canWrite: true }),
  };
  const reservation = {
    start: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
  };
  const usage = {
    throttle: vi.fn().mockResolvedValue(undefined),
    reserve: vi.fn().mockResolvedValue(reservation),
  };
  const billing = { monthlyCredits: vi.fn().mockResolvedValue(10) };
  const service = new AssistantOrchestrationService(
    database as any,
    bindings as any,
    runs as any,
    sessions as any,
    authorization as any,
    billing as any,
    usage as any
  );
  const body: AssistantApprovalBody = {
    ...owner,
    taskId: owner.runId,
    approvalId: approval.approvalId,
    approved: true,
  };
  return {
    service,
    owner,
    body,
    run,
    bindings,
    runs,
    sessions,
    authorization,
    usage,
    wait,
    reservation,
    deadline,
  };
}

describe('authenticated durable continuation boundary', () => {
  it('reserves only the initial prompt, uses server history, and never repeats an uncertain debit', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    try {
      const { service, owner, bindings, usage, wait, reservation, deadline } = setup();
      const binding = { owner, revision: 1, deadline };
      await service.start(binding, { ...wait.state, messages: [] }, new AbortController().signal);
      expect(usage.reserve).toHaveBeenCalledExactlyOnceWith(
        owner.workspaceId,
        owner.userId,
        'prompt',
        10
      );
      expect(reservation.start).toHaveBeenCalledOnce();
      expect(reservation.release).toHaveBeenCalledExactlyOnceWith(false);
      expect(bindings.ensureStarted).toHaveBeenCalledWith(owner, expect.any(Function), [
        expect.objectContaining({ messages: [wait.state.messages[0]], deadline, streamOffset: 0 }),
      ]);
      bindings.markWorkflowManaged.mockResolvedValue({
        workflowPhase: WorkflowBindingPhase.Bound,
        revision: 4,
      });
      await service.start(binding, wait.state, new AbortController().signal);
      expect(usage.reserve).toHaveBeenCalledOnce();
      bindings.markWorkflowManaged.mockResolvedValue({
        workflowPhase: WorkflowBindingPhase.Reserving,
        revision: 2,
      });
      await expect(
        service.start(binding, wait.state, new AbortController().signal)
      ).rejects.toThrow('requires reconciliation');
      expect(usage.reserve).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('delivers only a validated private decision and tails only its next HTTP segment', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    try {
      const { service, body, owner, usage } = setup();
      const stream = await service.approvalResponse(
        body,
        owner.userId,
        new AbortController().signal
      );
      const chunks = [];
      for await (const chunk of stream) chunks.push(chunk);
      expect(chunks).toEqual([{ type: 'start', messageId: 'response' }, { type: 'finish' }]);
      expect(sdk.resume).toHaveBeenCalledExactlyOnceWith('private-only', {
        kind: 'approval',
        approvalId: 'native-approval',
        approved: true,
      });
      expect(usage.reserve).not.toHaveBeenCalled();
      expect(JSON.stringify(chunks)).not.toContain('private-only');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('checks live access, exact identity and the original execution fence before delivery', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    try {
      const { service, body, owner, bindings, authorization, wait } = setup();
      await expect(
        service.approve({ ...body, taskId: randomUUID() }, owner.userId)
      ).rejects.toThrow();
      wait.state.deadline--;
      await expect(service.approve(body, owner.userId)).rejects.toThrow('does not match');
      wait.state.deadline++;
      bindings.requireExecution.mockRejectedValueOnce(new Error('Expired or cancelled'));
      await expect(service.approve(body, owner.userId)).rejects.toThrow('Expired or cancelled');
      authorization.permissions.mockResolvedValue({ canRead: true, canWrite: false });
      await expect(service.approve(body, owner.userId)).rejects.toThrow('write access');
      expect(sdk.resume).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('rejects consumed identical/opposite decisions without another model or reservation', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    try {
      const { service, body, owner, run, usage } = setup();
      run.workflowPending = null as any;
      sdk.streams.set(assistantDecisionNamespace(body.approvalId), [{ approved: false }]);
      await expect(
        service.approve({ ...body, approved: false }, owner.userId)
      ).rejects.toMatchObject({
        response: { code: 'approvalAlreadyApplied' },
      });
      await expect(service.approve(body, owner.userId)).rejects.toMatchObject({
        response: { code: 'approvalDecisionConflict' },
      });
      expect(sdk.resume).not.toHaveBeenCalled();
      expect(usage.reserve).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('persists Stop before notification and never interprets it as a new generation', async () => {
    vi.stubEnv('NOTOPIA_AI_WORKFLOW_ENABLED', 'true');
    try {
      const { service, owner, runs, usage } = setup();
      sdk.resume.mockImplementation(() => {
        expect(runs.checkpoint).toHaveBeenCalledWith(expect.anything(), [], AiRunStatus.Cancelled);
        return Promise.resolve();
      });
      await service.cancel(owner);
      expect(sdk.resume).toHaveBeenCalledExactlyOnceWith(`ai:stop:${owner.runId}`, undefined);
      expect(usage.reserve).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('existing approval/results/Stop owners dispatch only managed runs and preserve header fences', async () => {
    const { body, owner } = setup();
    const stream = () => new ReadableStream();
    const orchestration = {
      handles: vi.fn().mockResolvedValue(true),
      approvalResponse: vi.fn().mockResolvedValue(stream()),
      browserResponse: vi.fn().mockResolvedValue(stream()),
      cancel: vi.fn().mockResolvedValue(undefined),
    };
    const tasks = { claim: vi.fn(), pendingApproval: vi.fn(), finish: vi.fn() };
    const approval = new AssistantApprovalService(
      {} as any,
      tasks as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      orchestration as any
    );
    const results = new AssistantResultsService(
      {} as any,
      tasks as any,
      {} as any,
      {} as any,
      undefined,
      undefined,
      orchestration as any
    );
    const cancel = new AssistantCancellationService(
      tasks as any,
      undefined,
      undefined,
      orchestration as any
    );
    const signal = new AbortController().signal;
    await approval.resumeRun(body, owner.userId, signal);
    await results.resumeRun(
      { ...body, token: 'compatibility-field-not-private-hook', results: [] },
      owner.userId,
      signal
    );
    await cancel.cancelRun({ ...body, action: 'cancel' }, owner.userId);
    expect(orchestration.approvalResponse).toHaveBeenCalledOnce();
    expect(orchestration.browserResponse).toHaveBeenCalledOnce();
    expect(orchestration.cancel).toHaveBeenCalledExactlyOnceWith(owner);
    await expect(approval.resumeRun(body, owner.userId, signal, randomUUID())).rejects.toThrow(
      'do not match'
    );
    expect(tasks.claim).not.toHaveBeenCalled();
    expect(tasks.pendingApproval).not.toHaveBeenCalled();
    expect(tasks.finish).not.toHaveBeenCalled();
  });
});
