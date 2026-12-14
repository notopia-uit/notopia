

/**
 * Only the initiating user may cancel. Durable runs require sessionId and runId together, matching the server-side workspace/session/task/user binding. Stateless tasks omit both. Delete permission alone does not authorize cancellation.
 */
export interface AiCancellation { 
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
  action: AiCancellationAction;
}
  export enum AiCancellationAction {
    Cancel = 'cancel'
  };



