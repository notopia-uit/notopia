import type { UIMessage } from 'ai';

import type { PendingApproval } from './approval/approval.types';

export type TaskOwner = {
  userId: string;
  workspaceId: string;
  sessionId?: string;
  runId?: string;
};
export type PendingClientCall = {
  toolCallId: string;
  toolName: string;
  input: unknown;
};
export type TaskOutcome = 'completed' | 'cancelled' | 'failed' | 'interrupted';
export type AssistantTask = {
  id: string;
  owner: TaskOwner;
  promptId: string;
  messages: UIMessage[];
  deadline: number;
  remainingSteps: number;
  targetNoteId?: string;
  pendingCalls: PendingClientCall[];
  pendingApproval?: PendingApproval;
  approvalDecisions?: Record<string, boolean>;
  state: 'running' | 'awaiting-client' | 'awaiting-approval' | TaskOutcome;
  revision: number;
};
