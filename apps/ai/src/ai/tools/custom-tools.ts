import { createToolContext, type CustomToolDeps } from './tool-context';
import { createRegisteredTools, type RegisteredTools } from './tool-registry';

export type { CustomToolDeps } from './tool-context';

export function createCustomTools(deps: CustomToolDeps): RegisteredTools<'editor'> {
  return createRegisteredTools('editor', createToolContext(deps));
}

export type CustomTools = ReturnType<typeof createCustomTools>;
