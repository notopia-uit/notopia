import { SendAiSessionMessageMessage } from './send-ai-session-message-message';
import { AiToolDefinitions } from './ai-tool-definitions';


/**
 * At most 512000 UTF-8 JSON bytes for the entire request. Only one new user message is accepted; messages/history, author IDs, workspace IDs and role overrides are rejected. The server loads authoritative history. A message ID is unique per session; duplicate IDs return 409, never debit or generate again. File parts, model/tool output and arbitrary custom parts are rejected.
 */
export interface SendAiSessionMessage { 
  message: SendAiSessionMessageMessage;
  /**
   * Optional editor target, reauthorized by server; never establishes workspace access
   */
  noteId?: string;
  toolDefinitions?: AiToolDefinitions;
}

