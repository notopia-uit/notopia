import { AiToolDefinitions } from './ai-tool-definitions';
import { AiClientActionResult } from './ai-client-action-result';


/**
 * Submit the complete pending batch, at most 512000 UTF-8 JSON bytes. The one-shot token identifies the current server-recorded continuation; every pending call must appear exactly once, with no extra or duplicate toolCallId. Partial submissions are rejected, not accumulated. Path workspace/session/run, initiating user, task, current pending state and one-shot token must all match. Replayed/stale claims return 409 without another model call or debit. No messages/history, acting identity, action discriminator or body workspace/session/run overrides are accepted. The existing task/token proof is temporary until the Stage 05 runtime cutover.
 */
export interface SubmitAiClientActionResult { 
  taskId: string;
  token: string;
  /**
   * Exact complete pending batch; toolCallId uniqueness is checked at runtime
   */
  results: Array<AiClientActionResult>;
  /**
   * Must match the recorded target, including absence when no target is recorded
   */
  noteId?: string;
  /**
   * Transient editor context; not retained as durable history
   */
  documentState?: { [key: string]: any; };
  toolDefinitions?: AiToolDefinitions;
}

