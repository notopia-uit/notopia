import { StatelessAiChatMessagesInner } from './stateless-ai-chat-messages-inner';
import { AiToolDefinitions } from './ai-tool-definitions';


/**
 * Chat request shared by the explicit editor and browser-memory assistant routes. Maximum request size 512000 UTF-8 JSON bytes. Messages are validated AI SDK v6 UIMessages, limited to 100 messages and 200 parts each, without remote file parts. Last message must be a user message containing nonblank text. This route does not accept session history replacement or create durable conversations.
 */
export interface StatelessAiChat { 
  [key: string]: any | any;


  workspaceId?: string;
  noteId?: string;
  messages: Array<StatelessAiChatMessagesInner>;
  toolDefinitions?: AiToolDefinitions;
}

