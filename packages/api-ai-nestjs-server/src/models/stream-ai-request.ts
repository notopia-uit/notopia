import { StatelessAiChatMessagesInner } from './stateless-ai-chat-messages-inner';
import { AiCancellation } from './ai-cancellation';
import { AiContinuationResultsInner } from './ai-continuation-results-inner';
import { AiToolDefinitions } from './ai-tool-definitions';
import { StatelessAiChat } from './stateless-ai-chat';
import { AiContinuation } from './ai-continuation';


/**
 * @type StreamAiRequest
 * @export
 */
export type StreamAiRequest = AiCancellation | AiContinuation | StatelessAiChat;

