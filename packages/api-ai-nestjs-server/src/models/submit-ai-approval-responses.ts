import { AiApprovalResponse } from './ai-approval-response';


/**
 * Continue the existing run with native approval decisions, never replacement history or tool inputs. At most 512000 UTF-8 JSON bytes. IDs must be unique and match the complete server-owned pending approval set; partial batches are rejected. Gateway identity and session path bind the initiator. No new admission or debit. The contract and dispatch are implemented; pending approval persistence and SDK resumption are not yet enabled, so valid submissions currently return 409 approvalNotPending without model/tool execution.
 */
export interface SubmitAiApprovalResponses { 
  runId: string;
  taskId: string;
  /**
   * Unique by id, including when approved differs. Runtime validation enforces ID uniqueness; uniqueItems alone only rejects identical whole objects.
   */
  approvals: Set<AiApprovalResponse>;
}

