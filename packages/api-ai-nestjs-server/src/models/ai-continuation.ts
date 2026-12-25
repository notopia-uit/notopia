import { AiContinuationResultsInner } from './ai-continuation-results-inner';
import { AiToolDefinitions } from './ai-tool-definitions';


/**
 * Existing one-shot assistant continuation. Maximum request size 512000 UTF-8 JSON bytes. Results must have unique toolCallId values and match pending calls. Tokens are write-only, short-lived, and never included in saved history.
 */
export interface AiContinuation { 
  workspaceId: string;
  taskId: string;
  /**
   * Required together with runId for durable runs; forbidden for stateless tasks
   */
  sessionId?: string;
  /**
   * Must match the server-side workspace/session/task/initiating-user binding
   */
  runId?: string;
  action: AiContinuationAction;
  token: string;
  /**
   * A move result must be the only result and must not include editor noteId, documentState or toolDefinitions on the request.
   */
  results: Array<AiContinuationResultsInner>;
  noteId?: string;
  /**
   * Transient editor context; not retained as durable history
   */
  documentState?: { [key: string]: any; };
  toolDefinitions?: AiToolDefinitions;
}
  export enum AiContinuationAction {
    Continue = 'continue'
  };



