import { createToolContext, type CustomToolDeps } from './tool-context';
import { createRegisteredTools } from './tool-registry';

export type { CustomToolDeps } from './tool-context';

export function createCustomTools(deps: CustomToolDeps) {
  return createRegisteredTools('editor', createToolContext(deps));
}

export type CustomTools = ReturnType<typeof createCustomTools>;
