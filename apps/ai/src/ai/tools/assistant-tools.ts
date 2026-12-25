import { createToolContext, type CustomToolDeps } from './tool-context';
import { createRegisteredTools } from './tool-registry';

export function createAssistantTools(deps: CustomToolDeps) {
  return createRegisteredTools('assistant', createToolContext(deps));
}
