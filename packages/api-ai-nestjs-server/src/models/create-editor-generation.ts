import { StatelessAiChatMessagesInner } from './stateless-ai-chat-messages-inner';
import { AiToolDefinitions } from './ai-tool-definitions';


/**
 * Request-bound editor generation, at most 512000 UTF-8 JSON bytes. Messages carry transient editor context, not authoritative assistant session history. Validate AI SDK UIMessages, reject remote file parts, and require a final user message containing nonblank text. Resolve workspace from the optional workspaceId, noteId and header; reject conflicting contexts. Acting identity comes only from the gateway. Assistant mode, continuation and cancellation fields are not accepted.
 */
export interface CreateEditorGeneration { 
  workspaceId?: string;
  noteId?: string;
  messages: Array<StatelessAiChatMessagesInner>;
  toolDefinitions?: AiToolDefinitions;
}

