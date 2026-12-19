import { AiToolDefinitions } from './ai-tool-definitions';
import { AiClientActionResult } from './ai-client-action-result';


/**
 * Complete pending batch: every recorded call exactly once, without extra calls or replacement history. The initiating user and run must match private pending state. Stale or replayed submissions return 409 without another debit.
 */
export interface SubmitAiClientActionResult { 
  taskId: string;
  /**
   * Compatibility text only; never a private Workflow hook or authorization proof
   */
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

