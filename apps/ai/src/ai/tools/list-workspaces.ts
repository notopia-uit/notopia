import { tool } from 'ai';
import { z } from 'zod';

import { defineServerTool } from './define-server-tool';

export const createListWorkspaces = defineServerTool(
  z.object({}),
  ({ deps, execute }, inputSchema) => {
    return tool({
      description:
        'List accessible workspace IDs and roles. Other tools remain scoped to the current workspace.',
      inputSchema,
      execute: execute(() => deps.authorization.getUserWorkspaces({ userId: deps.userId })),
    });
  }
);
