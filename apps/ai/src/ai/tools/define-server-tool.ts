import type { Tool } from 'ai';
import type { z } from 'zod';

import type { ToolContext } from './tool-context';

type ServerTool<Input, Output> = Tool<Input, Output> & {
  execute: NonNullable<Tool<Input, Output>['execute']>;
};

export type ServerToolFactory<Schema extends z.ZodObject, Output> = ((
  context: ToolContext
) => ServerTool<z.output<Schema>, Output>) & { inputSchema: Schema };

export function defineServerTool<Schema extends z.ZodObject, Output>(
  inputSchema: Schema,
  create: (context: ToolContext, inputSchema: Schema) => ServerTool<z.output<Schema>, Output>
): ServerToolFactory<Schema, Output> {
  return Object.assign((context: ToolContext) => create(context, inputSchema), {
    inputSchema,
  });
}
