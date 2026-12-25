import type { UIMessage } from 'ai';
import { z } from 'zod';

import { AiError } from '#/common/ai-error';

import type { AssistantTask } from './assistant-task.types';
import type { AssistantContinuationBody } from './chat-request.dto';
import { applyDocumentOperationsOutputSchema } from './tools/apply-document-operations.schemas';
import { moveNoteInputSchema, moveNoteOutputSchema } from './tools/move-note.schemas';
import { openNoteForEditingOutputSchema } from './tools/open-note-for-editing.schemas';

type ContinuationResult = AssistantContinuationBody['results'][number];
type MessagePart = UIMessage['parts'][number];

function invalidAssistantResult(): never {
  throw new AiError(
    400,
    'invalidAssistantResult',
    'Results do not match the pending assistant task.'
  );
}

function applyOpenNoteForEditingResult(
  task: AssistantTask,
  body: AssistantContinuationBody,
  part: MessagePart,
  result: Extract<ContinuationResult, { toolName: 'openNoteForEditing' }>
) {
  const output = openNoteForEditingOutputSchema.safeParse(result.output);
  if (
    body.noteId !== task.targetNoteId ||
    !output.success ||
    output.data.noteId !== task.targetNoteId
  )
    invalidAssistantResult();
  Object.assign(part, { state: 'output-available', output: output.data });
}

function applyDocumentOperationsResult(
  task: AssistantTask,
  body: AssistantContinuationBody,
  part: MessagePart,
  result: Extract<ContinuationResult, { toolName: 'applyDocumentOperations' }>
) {
  const output = applyDocumentOperationsOutputSchema.safeParse(result.output);
  if (body.noteId !== task.targetNoteId || !output.success) invalidAssistantResult();
  Object.assign(part, { state: 'output-available', output: output.data });
}

function applyMoveNoteResult(
  task: AssistantTask,
  body: AssistantContinuationBody,
  part: MessagePart,
  result: Extract<ContinuationResult, { toolName: 'moveNote' }>
) {
  if (
    task.pendingCalls.length !== 1 ||
    body.noteId !== undefined ||
    body.documentState !== undefined ||
    body.toolDefinitions !== undefined
  )
    invalidAssistantResult();
  const expected = moveNoteInputSchema.safeParse(task.pendingCalls[0]?.input);
  const input = moveNoteInputSchema.safeParse('input' in part ? part.input : undefined);
  const output = moveNoteOutputSchema.safeParse(result.output);
  if (
    !expected.success ||
    !input.success ||
    !output.success ||
    input.data.noteId !== expected.data.noteId ||
    input.data.destinationFolderId !== expected.data.destinationFolderId
  )
    invalidAssistantResult();
  Object.assign(part, { state: 'output-available', output: output.data });
}

export function applyAssistantResults(
  task: AssistantTask,
  body: AssistantContinuationBody
): UIMessage[] {
  if (
    task.pendingCalls.some((call) => 'approvalId' in call) ||
    body.taskId !== task.id ||
    body.workspaceId !== task.owner.workspaceId ||
    body.sessionId !== task.owner.sessionId ||
    body.runId !== task.owner.runId ||
    body.results.length !== task.pendingCalls.length
  )
    invalidAssistantResult();

  const messages = structuredClone(task.messages);
  const seen = new Set<string>();
  for (const result of body.results) {
    const expected = task.pendingCalls.find((call) => call.toolCallId === result.toolCallId);
    if (!expected || expected.toolName !== result.toolName || seen.has(result.toolCallId))
      invalidAssistantResult();
    seen.add(result.toolCallId);

    const response = messages.at(-1);
    if (response?.role !== 'assistant') invalidAssistantResult();
    const part = response.parts.find(
      (part) =>
        part.type === `tool-${result.toolName}` &&
        'toolCallId' in part &&
        part.toolCallId === result.toolCallId
    );
    if (!part || !('state' in part) || part.state !== 'input-available') invalidAssistantResult();
    switch (result.toolName) {
      case 'openNoteForEditing':
        applyOpenNoteForEditingResult(task, body, part, result);
        break;
      case 'applyDocumentOperations':
        applyDocumentOperationsResult(task, body, part, result);
        break;
      case 'moveNote':
        applyMoveNoteResult(task, body, part, result);
        break;
      default:
        invalidAssistantResult();
    }
  }
  const prompt = messages.find(
    (message) => message.id === task.promptId && message.role === 'user'
  );
  if (!prompt) invalidAssistantResult();
  if (body.documentState) {
    const metadata = z.record(z.string(), z.unknown()).safeParse(prompt.metadata);
    prompt.metadata = {
      ...(metadata.success ? metadata.data : {}),
      documentState: body.documentState,
    };
  }
  return messages;
}
