

/**
 * One native SDK decision for one server-recorded pending backend tool call. At most 512000 UTF-8 JSON bytes. No replacement history, tool input or identity. Gateway identity and the session path bind the initiator. No new admission or debit. The server validates live access and exact pending state before consuming a decision. Missing or stale pending state returns 409 approvalNotPending. No sensitive product tool is enabled by this contract; SDK issuance/resumption is verified with test tools.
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

