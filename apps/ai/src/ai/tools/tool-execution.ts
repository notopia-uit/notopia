import { Logger } from '@nestjs/common';

import { AiError, publicError } from '#/common/ai-error';

import type { ToolContext } from './tool-context';

const logger = new Logger('AiTools');

export async function executeTool<T>(context: ToolContext, execute: () => Promise<T>): Promise<T> {
  try {
    context.abortSignal.throwIfAborted();
    if (!(await context.authorization.canRead(context.userId, context.workspaceId))) {
      throw new AiError(403, 'forbidden', 'Workspace access denied.');
    }
    context.abortSignal.throwIfAborted();
    return await execute();
  } catch (error) {
    logger.warn({ err: error }, 'AI tool failed');
    throw new Error(String(publicError(error).body.message));
  }
}
