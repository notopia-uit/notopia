

/**
 * Safe run summary, never a continuation credential. Running, awaiting-client and awaiting-approval are active. An interrupted run cannot resume; send a new prompt with a new message ID. Historical tool calls must never be replayed, including unresolved editing calls.
 */
export interface AiRun { 
  id: string;
  initiatedBy: string;
  promptMessageId: string;
  status: AiRunStatus;
  targetNoteId?: string;
  startedAt: string;
  finishedAt?: string;
  /**
   * Safe public code, never provider errors, credentials or tool payloads
   */
  errorCode?: string;
}
  export enum AiRunStatus {
    Running = 'running',
    AwaitingClient = 'awaiting-client',
    AwaitingApproval = 'awaiting-approval',
    Completed = 'completed',
    Cancelled = 'cancelled',
    Failed = 'failed',
    Interrupted = 'interrupted'
  };



