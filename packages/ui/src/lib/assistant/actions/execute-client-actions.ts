import type { UIMessage } from 'ai';

import type { ClientActionContext } from './client-action';
import { openNoteForEditing } from './open-note-for-editing';

const actions = [{ type: 'tool-openNoteForEditing', execute: openNoteForEditing }] as const;

export async function executeClientActions<Editor>(
  message: UIMessage | undefined,
  reserved: Set<string>,
  context: ClientActionContext<Editor>
) {
  context.checkActive();
  const calls = (message?.parts ?? []).flatMap((part) => {
    if (!('state' in part) || part.state !== 'input-available') return [];
    // BlockNote owns this executor; it must never be dispatched here.
    if (part.type === 'tool-applyDocumentOperations') return [];
    const action = actions.find((entry) => entry.type === part.type);
    if (!action) throw new Error('Unexpected assistant client action.');
    return [{ call: part, execute: action.execute }];
  });
  const ids = new Set<string>();
  for (const { call } of calls) {
    if (!call.toolCallId.trim() || ids.has(call.toolCallId) || reserved.has(call.toolCallId))
      throw new Error('Duplicate assistant client action.');
    ids.add(call.toolCallId);
  }
  if (calls.length > 1) throw new Error('The assistant requested multiple target notes.');
  for (const { call } of calls) reserved.add(call.toolCallId);
  for (const { call, execute } of calls) {
    context.checkActive();
    await execute(call, context);
  }
}
