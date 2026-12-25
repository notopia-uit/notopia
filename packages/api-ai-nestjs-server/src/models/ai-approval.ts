import { AiApprovalDecisionsInner } from './ai-approval-decisions-inner';


export interface AiApproval { 
  workspaceId: string;
  taskId: string;
  /**
   * Supply together with runId for a saved-session task
   */
  sessionId?: string;
  /**
   * Supply together with sessionId for a saved-session task
   */
  runId?: string;
  /**
   * Existing single-use task credential from the live approval handoff
   */
  token: string;
  /**
   * Unique approval IDs covering exactly the server-owned pending approval set
   */
  decisions: Array<AiApprovalDecisionsInner>;
}

