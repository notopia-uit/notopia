import type { ClientActionCall, ClientActionContext } from './client-action';

export async function openNoteForEditing<Editor>(
  call: ClientActionCall,
  context: ClientActionContext<Editor>
) {
  const input = call.input;
  if (
    !input ||
    typeof input !== 'object' ||
    !('noteId' in input) ||
    typeof input.noteId !== 'string' ||
    !input.noteId.trim()
  )
    throw new Error('Invalid target note.');
  context.checkActive();
  const target = await context.session.open(input.noteId, context.signal);
  context.checkActive();
  await context.prepareEditor(context.session.getReadyEditor(target.sessionId));
  context.checkActive();
  await context.submitOutput({
    tool: 'openNoteForEditing',
    toolCallId: call.toolCallId,
    output: { noteId: target.noteId, ready: true },
  });
  context.checkActive();
}
