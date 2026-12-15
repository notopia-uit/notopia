import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from '../tool-context';
import { executeTool } from '../tool-execution';

export function createListWorkspaces(context: ToolContext) {
  return tool({
    description:
      'List accessible workspace IDs and roles. Other tools remain scoped to the current workspace.',
    inputSchema: z.object({}),
    execute: () =>
      executeTool(context, () =>
        context.authorization.getUserWorkspaces({ userId: context.userId })
      ),
  });
}
