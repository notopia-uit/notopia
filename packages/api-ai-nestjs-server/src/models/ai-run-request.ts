import { SendAiSessionMessageMessage } from './send-ai-session-message-message';
import { AiToolDefinitions } from './ai-tool-definitions';
import { SendAiSessionMessage } from './send-ai-session-message';
import { SubmitAiApprovalResponse } from './submit-ai-approval-response';


/**
 * Exactly one purpose: admit a new user prompt, or submit native approval decisions to an existing run. Mixed bodies and unknown fields are rejected. Each variant is closed and the entire request is limited to 512000 UTF-8 JSON bytes.
 */
/**
 * @type AiRunRequest
 * Exactly one purpose: admit a new user prompt, or submit native approval decisions to an existing run. Mixed bodies and unknown fields are rejected. Each variant is closed and the entire request is limited to 512000 UTF-8 JSON bytes.
 * @export
 */
export type AiRunRequest = SendAiSessionMessage | SubmitAiApprovalResponse;

