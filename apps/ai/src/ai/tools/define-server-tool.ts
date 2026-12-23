import type { z } from 'zod';

import type { ToolContext } from './tool-context';

export function defineServerTool<Schema extends z.ZodObject, Result>(
  inputSchema: Schema,
  create: (context: ToolContext, inputSchema: Schema) => Result
) {
  return Object.assign((context: ToolContext) => create(context, inputSchema), {
    inputSchema,
  });
}
