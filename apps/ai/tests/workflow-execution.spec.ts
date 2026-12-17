import 'reflect-metadata';
import { beforeEach, expect, it, vi } from 'vitest';
import { HookConflictError, HookNotFoundError } from 'workflow/errors';

const sdk = vi.hoisted(() => ({
  start: vi.fn(),
  getHookByToken: vi.fn(),
  getRun: vi.fn(),
}));
vi.mock('workflow/api', () => sdk);

import {
  WorkflowExecutionService,
  workflowStartToken,
} from '../src/workflow/workflow-execution.service';

beforeEach(() => vi.resetAllMocks());

it('uses the application run identity and retains deduplication beyond its fixed deadline', async () => {
  const service = new WorkflowExecutionService();
  const workflow = () => Promise.resolve();
  const deadline = Date.now() + 120000;
  sdk.start.mockResolvedValue({ runId: 'wrun-original' });
  expect(await service.startOnce('run', deadline, workflow, [])).toBe('wrun-original');
  expect(sdk.start).toHaveBeenCalledWith(workflow, [], {
    hook: { token: workflowStartToken('run'), minRetention: new Date(deadline + 86400000) },
  });
  sdk.start.mockRejectedValue(new HookConflictError(workflowStartToken('run'), 'wrun-original'));
  expect(await service.startOnce('run', deadline, workflow, [])).toBe('wrun-original');
  sdk.start.mockRejectedValue(new Error('unknown admission outcome'));
  await expect(service.startOnce('run', deadline, workflow, [])).rejects.toThrow(
    'unknown admission'
  );
  const attempts = sdk.start.mock.calls.length;
  await expect(service.startOnce('run', Date.now() - 1, workflow, [])).rejects.toMatchObject({
    status: 409,
  });
  expect(sdk.start.mock.calls.length).toBe(attempts);
});

it('does not treat World outages as missing runs or restart them', async () => {
  const service = new WorkflowExecutionService();
  sdk.getHookByToken.mockRejectedValue(new HookNotFoundError('absent'));
  expect(await service.find('absent')).toBeUndefined();
  sdk.getHookByToken.mockRejectedValue(new Error('World unavailable'));
  await expect(service.find('run')).rejects.toThrow('World unavailable');
  sdk.getHookByToken.mockResolvedValue({ runId: 'original' });
  sdk.getRun.mockReturnValue({
    exists: Promise.resolve(true),
    status: Promise.resolve('completed'),
  });
  expect(await service.find('run')).toEqual({
    id: 'original',
    status: 'completed',
    completedAt: undefined,
    exists: true,
  });
  expect(sdk.start).not.toHaveBeenCalled();
});

it('retains a reserved start candidate for cancellation without claiming that its run exists', async () => {
  const service = new WorkflowExecutionService();
  const cancel = vi.fn().mockResolvedValue(undefined);
  sdk.getHookByToken.mockResolvedValue({ runId: 'candidate' });
  sdk.getRun.mockReturnValue({ exists: Promise.resolve(false), cancel });
  expect(await service.find('run')).toEqual({
    id: 'candidate',
    status: 'pending',
    exists: false,
    completedAt: undefined,
  });
  expect(await service.find('run', 'missing-bound-run')).toBeUndefined();
  await service.cancel('candidate');
  expect(cancel).toHaveBeenCalledOnce();
});
