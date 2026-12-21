import { tool } from 'ai';
import { z } from 'zod';

import type { ToolContext } from './tool-context';

export function createListWorkspaces({ deps, execute }: ToolContext) {
  return tool({
    description:
      'List accessible workspace IDs and roles. Other tools remain scoped to the current workspace.',
    inputSchema: z.object({}),
    execute: execute(() => deps.authorization.getUserWorkspaces({ userId: deps.userId })),
  });
}
