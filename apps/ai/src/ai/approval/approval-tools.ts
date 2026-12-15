import type { ToolSet } from 'ai';

import { AiError } from '#/common/ai-error';
import type { AssistantTaskService } from '#/usage/assistant-task.service';

import type { AssistantTask } from '../assistant-task.types';
import type { ToolContext } from '../tools/tool-context';
import { resolveToolExecutionPolicy } from './approval-policy';

export function guardApprovalTools(
  tools: ToolSet,
  task: AssistantTask,
  context: ToolContext,
  tasks: AssistantTaskService
): ToolSet {
  const sensitive = new Set(
    Object.entries(tools)
      .filter(([, definition]) => definition.needsApproval === true)
      .map(([name]) => name)
  );
  return Object.fromEntries(
    Object.entries(tools).map(([name, definition]) => {
      if (resolveToolExecutionPolicy(name, sensitive) !== 'approval') return [name, definition];
      const execute = definition.execute;
      if (!execute) throw new Error('Approval tools must have a backend executor');
      return [
        name,
        {
          ...definition,
          execute: async (input, options) => {
            if (
              task.pendingApproval?.toolName !== name ||
              JSON.stringify(task.pendingApproval.input) !== JSON.stringify(input)
            )
              throw new AiError(409, 'approvalNotPending', 'Approved tool input does not match.');
            options.abortSignal?.throwIfAborted();
            context.abortSignal.throwIfAborted();
            const permissions = await context.authorization.permissions(
              context.userId,
              context.workspaceId
            );
            if (!permissions.canRead || !permissions.canWrite)
              throw new AiError(
                403,
                'workspaceAccessDenied',
                'Workspace write access is required.'
              );
            await tasks.assertApprovalExecution(task, options.toolCallId);
            options.abortSignal?.throwIfAborted();
            context.abortSignal.throwIfAborted();
            return execute(input, options);
          },
        },
      ];
    })
  );
}
