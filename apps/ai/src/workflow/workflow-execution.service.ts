import { Injectable } from '@nestjs/common';
import { getHookByToken, getRun, start } from 'workflow/api';
import { HookConflictError, HookNotFoundError } from 'workflow/errors';

import { AiError } from '../common/ai-error';

export function workflowStartToken(runId: string) {
  return `ai:run:${runId}`;
}

@Injectable()
export class WorkflowExecutionService {
  async startOnce<T extends unknown[], R>(
    runId: string,
    deadline: number,
    workflow: (...args: T) => Promise<R>,
    args: T
  ): Promise<string> {
    if (!Number.isFinite(deadline) || deadline <= Date.now())
      throw new AiError(409, 'invalidTaskState', 'The admission deadline has expired.');
    try {
      const run = await start(workflow, args, {
        hook: {
          token: workflowStartToken(runId),
          minRetention: new Date(deadline + 86400000),
        },
      });
      return run.runId;
    } catch (error) {
      if (HookConflictError.is(error) && error.conflictingRunId) return error.conflictingRunId;
      throw error;
    }
  }

  async find(runId: string, workflowRunId?: string | null) {
    const lookupByStartIdentity = !workflowRunId;
    if (!workflowRunId) {
      try {
        workflowRunId = (await getHookByToken(workflowStartToken(runId))).runId;
      } catch (error) {
        if (HookNotFoundError.is(error)) return undefined;
        throw error;
      }
    }
    const run = getRun(workflowRunId);
    if (!(await run.exists))
      return lookupByStartIdentity
        ? {
            id: workflowRunId,
            status: 'pending' as const,
            exists: false as const,
            completedAt: undefined,
          }
        : undefined;
    const [status, completedAt] = await Promise.all([run.status, run.completedAt]);
    return { id: workflowRunId, status, completedAt, exists: true as const };
  }

  async cancel(workflowRunId: string) {
    const run = getRun(workflowRunId);
    await run.cancel();
  }
}
