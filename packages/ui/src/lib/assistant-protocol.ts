import { isToolUIPart, getToolName, type UIMessage } from 'ai';

export interface AssistantTaskData {
  taskId: string;
  expiresAt: number;
  sessionId?: string;
  runId?: string;
}
export interface AssistantContinuation extends AssistantTaskData {
  token: string;
}
export interface AssistantApproval extends AssistantContinuation {
  approvalIds: string[];
}
export interface AssistantApprovalDecision {
  id: string;
  approved: boolean;
}
export interface AssistantEditorResult {
  toolCallId: string;
  toolName: 'openNoteForEditing' | 'applyDocumentOperations';
  output: unknown;
}
export interface AssistantMoveResult {
  toolCallId: string;
  toolName: 'moveNote';
  output: { status: 'moved' | 'declined' };
}
export type AssistantResult = AssistantEditorResult | AssistantMoveResult;

export function completedAssistantResults(message: UIMessage | undefined): AssistantEditorResult[] {
  return (message?.parts ?? []).flatMap((part) => {
    if (!isToolUIPart(part)) return [];
    const name = getToolName(part);
    if (name !== 'openNoteForEditing' && name !== 'applyDocumentOperations') return [];
    if (part.state !== 'output-available')
      throw new Error('The editor could not complete the assistant operation.');
    return [{ toolCallId: part.toolCallId, toolName: name, output: part.output }];
  });
}
