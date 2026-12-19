import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';

import { AssistantAdmissionService } from '../src/ai/assistant-admission.service';

vi.mock('../src/workflow/assistant-stream', () => ({
  assistantSegmentStream: vi.fn(
    () => new ReadableStream({ start: (controller) => controller.close() })
  ),
}));

const workspace = '00000000-0000-4000-8000-000000000110';
const session = '00000000-0000-4000-8000-000000000111';
const runId = '00000000-0000-4000-8000-000000000112';
const body = {
  message: {
    id: 'prompt',
    role: 'user' as const,
    parts: [{ type: 'text' as const, text: 'Explain' }],
  },
};

function setup() {
  const binding = {
    owner: { userId: 'user', workspaceId: workspace, sessionId: session, runId },
    deadline: Date.now() + 120000,
    revision: 1,
  };
  const runs = { admit: vi.fn().mockResolvedValue(binding) };
  const sessions = { authorize: vi.fn().mockResolvedValue(undefined) };
  const context = { resolveWorkspace: vi.fn().mockResolvedValue(workspace) };
  const orchestration = {
    requireAdmissions: vi.fn(),
    start: vi.fn().mockResolvedValue('workflow-id'),
    admissionFailed: vi.fn().mockResolvedValue(undefined),
  };
  const service = new AssistantAdmissionService(
    { timeoutMs: 120000, maxSteps: 10 } as any,
    context as any,
    runs as any,
    sessions as any,
    orchestration as any
  );
  const send = () =>
    service.createRun(body, 'user', workspace, session, new AbortController().signal);
  return { send, binding, runs, sessions, context, orchestration };
}

describe('durable public admission', () => {
  it('refuses paused admission and revoked access before creating or charging a run', async () => {
    const test = setup();
    test.orchestration.requireAdmissions.mockImplementationOnce(() => {
      throw new Error('paused');
    });
    await expect(test.send()).rejects.toThrow('paused');
    expect(test.sessions.authorize).not.toHaveBeenCalled();
    test.sessions.authorize.mockRejectedValueOnce(new Error('revoked'));
    await expect(test.send()).rejects.toThrow('revoked');
    expect(test.runs.admit).not.toHaveBeenCalled();
    expect(test.orchestration.start).not.toHaveBeenCalled();
  });

  it('passes the admitted owner, original deadline and server budget, not replacement history', async () => {
    const test = setup();
    await test.send();
    expect(test.orchestration.start).toHaveBeenCalledWith(
      test.binding,
      {
        owner: test.binding.owner,
        promptId: 'prompt',
        messages: [],
        deadline: test.binding.deadline,
        remainingSteps: 10,
        targetNoteId: undefined,
        toolDefinitions: undefined,
      },
      expect.any(AbortSignal)
    );
    expect(test.orchestration.admissionFailed).not.toHaveBeenCalled();
  });

  it('compensates a failed start without replacing its original error', async () => {
    const test = setup();
    const failure = new Error('uncertain start');
    test.orchestration.start.mockRejectedValue(failure);
    await expect(test.send()).rejects.toBe(failure);
    expect(test.orchestration.admissionFailed).toHaveBeenCalledWith(test.binding);
    test.orchestration.admissionFailed.mockRejectedValue(new Error('database unavailable'));
    await expect(test.send()).rejects.toBe(failure);
  });
});
