import { createToolContext, type CustomToolDeps } from './tool-context';
import { createRegisteredTools, type RegisteredTools } from './tool-registry';

export function createAssistantTools(deps: CustomToolDeps): RegisteredTools<'assistant'> {
  return createRegisteredTools('assistant', createToolContext(deps));
}
