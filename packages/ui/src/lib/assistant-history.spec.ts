import { Chat } from '@ai-sdk/react';
import type { AiAiMessage as AiMessage } from '@notopia-uit/api-gen';
import { describe, expect, it, vi } from 'vitest';

import {
  assistantAccessLost,
  savedChatMessages,
  savedMessages,
  savedSessions,
} from './assistant-history';
import { AssistantEditorSession } from './assistant/editor/editor-session';
import { AssistantRunner } from './assistant/runner';

const message = (sequence: number, parts: unknown[] = []): AiMessage => ({
  id: `row-${sequence}`,
  messageId: `message-${sequence}`,
  sessionId: 'session',
  runId: 'run',
  sequence,
  role: 'assistant',
  parts,
  schemaVersion: 1,
  createdAt: new Date('2026-12-01'),
  run: {
    id: 'run',
    initiatedBy: 'member',
    promptMessageId: 'prompt',
    status: 'interrupted',
    startedAt: new Date('2026-12-01'),
  },
});

describe('shared assistant history', () => {
  it('prepends older pages chronologically and keeps the refreshed copy of duplicate IDs', () => {
    const latest = message(3, [{ type: 'text', text: 'Updated' }]);
    expect(
      savedMessages([
        { data: [latest, message(4)] },
        { data: [message(1), message(2), message(3)] },
      ])
    ).toEqual([message(1), message(2), latest, message(4)]);
  });

  it('hydrates pending tools for display without task events, metadata, requests or editor work', async () => {
    const bridge = vi.fn();
    const cancel = vi.fn();
    const sendMessages = vi.fn();
    const history = savedChatMessages([
      message(1, [
        { type: 'text', text: 'Interrupted edit' },
        {
          type: 'tool-openNoteForEditing',
          toolCallId: 'open',
          state: 'input-available',
          input: { noteId: 'note' },
        },
        {
          type: 'tool-applyDocumentOperations',
          toolCallId: 'edit',
          state: 'input-available',
          input: { operations: [] },
        },
        { type: 'data-assistant-task', data: { taskId: 'old' } },
        { type: 'data-assistant-continuation', data: { token: 'never-restore' } },
        { type: 'data-assistant-approval', data: { approvalId: 'never-live', preview: {} } },
        {
          type: 'tool-sensitiveProof',
          toolCallId: 'sensitive',
          input: { value: 'saved' },
          state: 'approval-requested',
          approval: { id: 'historical-approval' },
        },
      ]),
    ]);
    const chat = new Chat({
      messages: history,
      transport: { sendMessages, reconnectToStream: () => Promise.resolve(null) },
    });
    const session = new AssistantEditorSession<object>((target) => {
      if (target) throw new Error('History opened an editor');
    });
    const runner = new AssistantRunner({ chat, session, bridge, cancel, onChange: () => {} });
    chat.messages = history;
    expect(chat.messages[0].parts).toHaveLength(4);
    expect(chat.messages[0].parts.at(-1)).toMatchObject({
      state: 'approval-requested',
      approval: { id: 'historical-approval' },
    });
    expect(chat.messages[0].metadata).toBeUndefined();
    expect(session.target).toBeNull();
    expect(sendMessages).not.toHaveBeenCalled();
    expect(bridge).not.toHaveBeenCalled();
    await runner.dispose();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('deduplicates reordered session pages by ID and sorts latest activity first', () => {
    const first = { id: 'a', lastActivityAt: new Date('2026-12-01') };
    const newer = { id: 'b', lastActivityAt: new Date('2026-12-02') };
    expect(savedSessions([{ data: [newer, first] }, { data: [first] }] as never)).toEqual([
      newer,
      first,
    ]);
  });

  it('recognizes lost access without mistaking conflicts or temporary outages for revocation', () => {
    for (const statusCode of [401, 403, 404])
      expect(assistantAccessLost({ statusCode })).toBe(true);
    for (const error of [undefined, new Error('failed'), { statusCode: 409 }, { statusCode: 503 }])
      expect(assistantAccessLost(error)).toBe(false);
  });
});
