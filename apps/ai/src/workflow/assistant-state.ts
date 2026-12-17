import type { UIMessage, UIMessageChunk } from 'ai';

import type { PendingApproval } from '../ai/approval/approval.types';
import type { PendingClientCall, TaskOutcome, TaskOwner } from '../ai/assistant-task.types';
import type { AssistantContinuationBody, ToolDefinitions } from '../ai/chat-request.dto';

export type AssistantOwner = TaskOwner & { sessionId: string; runId: string };

export interface AssistantWorkflowInput {
  owner: AssistantOwner;
  promptId: string;
  messages: UIMessage[];
  deadline: number;
  remainingSteps: number;
  targetNoteId?: string;
  toolDefinitions?: ToolDefinitions;
  consumedCalls?: string[];
  streamOffset?: number;
}

export interface AssistantWait {
  state: AssistantWorkflowInput;
  calls: PendingClientCall[];
  approval?: PendingApproval;
  hookToken: string;
}

export type AssistantSignal =
  | { kind: 'approval'; approvalId: string; approved: boolean }
  | { kind: 'browser'; body: AssistantContinuationBody };

export type AssistantSegment =
  | { outcome: TaskOutcome; finish?: Extract<UIMessageChunk, { type: 'finish' }> }
  | { wait: AssistantWait };

export const assistantStopToken = (runId: string) => `ai:stop:${runId}`;
export const assistantWaitNamespace = (toolCallId: string) => `wait:${toolCallId}`;
export const assistantBoundaryNamespace = (toolCallId: string) => `boundary:${toolCallId}`;
export const assistantDecisionNamespace = (approvalId: string) => `decision:${approvalId}`;
