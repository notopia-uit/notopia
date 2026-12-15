

/**
 * One native SDK decision for one server-recorded pending backend tool call. At most 512000 UTF-8 JSON bytes. No replacement history, tool input or identity. Gateway identity and the session path bind the initiator. No new admission or debit. Pending approval persistence and SDK resumption are not yet enabled, so valid submissions currently return 409 approvalNotPending without model/tool execution.
 */
export interface SubmitAiApprovalResponse { 
  runId: string;
  taskId: string;
  /**
   * Exact native SDK approval ID; the server supplies the corresponding tool call and input.
   */
  approvalId: string;
  approved: boolean;
}

