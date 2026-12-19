import { MessagesInner } from './messages-inner';
import { AiToolDefinitions } from './ai-tool-definitions';


/**
 * Request-bound editor messages with a final nonblank user prompt. Remote files and conflicting workspace/note context are rejected.
 */
export interface CreateEditorGeneration { 
  workspaceId?: string;
  noteId?: string;
  messages: Array<MessagesInner>;
  toolDefinitions?: AiToolDefinitions;
}

