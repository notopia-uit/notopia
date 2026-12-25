import type { UIMessage } from 'ai';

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
export type PendingApprovalCall = PendingClientCall & { approvalId: string };
export type PendingCall = PendingClientCall | PendingApprovalCall;
export type TaskOutcome = 'completed' | 'cancelled' | 'failed' | 'interrupted';
export type AssistantTask = {
  id: string;
  owner: TaskOwner;
  promptId: string;
  messages: UIMessage[];
  deadline: number;
  remainingSteps: number;
  targetNoteId?: string;
  pendingCalls: PendingCall[];
  state: 'running' | 'awaiting-client' | TaskOutcome;
  revision: number;
};
