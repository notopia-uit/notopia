import type { UIMessage } from 'ai';

import type { AssistantContinuationBody, ToolDefinitions } from './chat-request.dto';

export interface AssistantContext {
  workspaceId?: string;
  noteId?: string;
  toolDefinitions?: ToolDefinitions;
}

export interface CreateAssistantRun extends AssistantContext {
  message: UIMessage;
}

export interface AssistantConversation extends AssistantContext {
  messages: UIMessage[];
}

export type ResumeAssistantRun = Omit<AssistantContinuationBody, 'action'>;
