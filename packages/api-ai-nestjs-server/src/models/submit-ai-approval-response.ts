

/**
 * One native approval decision for the initiating user\'s exact pending call. No replacement history or tool input; no new admission or debit.
 */
export interface SubmitAiApprovalResponse { 
  runId: string;
  /**
   * Must equal runId.
   */
  taskId: string;
  /**
   * Exact native SDK approval ID; the server supplies the corresponding tool call and input.
   */
  approvalId: string;
  approved: boolean;
}

