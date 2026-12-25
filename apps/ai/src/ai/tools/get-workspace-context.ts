import { tool } from 'ai';
import { z } from 'zod';

import { AiError } from '#/common/ai-error';

import { defineServerTool } from './define-server-tool';

export const createGetWorkspaceContext = defineServerTool(
  z.object({}),
  ({ deps, execute }, inputSchema) => {
    return tool({
      description:
        'Read the server-selected active workspace ID and your current note read/write/delete capabilities. Does not list members, expose billing information or switch workspaces.',
      inputSchema,
      execute: () =>
        execute(async () => {
          const permissions = await deps.authorization.permissions(deps.userId, deps.workspaceId);
          if (!permissions.canRead) throw new AiError(403, 'forbidden', 'Workspace access denied.');
          return {
            workspaceId: deps.workspaceId,
            canRead: permissions.canRead,
            canWrite: permissions.canWrite,
            canDelete: permissions.canDelete,
          };
        })(),
    });
  }
);
