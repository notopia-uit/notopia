import { Chat } from '@ai-sdk/react';
import type { UIMessage, UIMessageChunk } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import { AssistantRunner } from './assistant-runner';
import { AssistantEditorSession } from './assistant-session';

function setup(fail = false) {
  const expiresAt = Date.now() + 60000;
  let waiting!: () => void;
  const ready = new Promise<void>((resolve) => {
    waiting = resolve;
  });
  let runner: AssistantRunner<object>;
  const sendMessages = vi.fn(({ body }) => {
    if (sendMessages.mock.calls.length > 1 && fail)
      return Promise.reject(new Error('Response lost; do not retry automatically.'));
    const chunks: UIMessageChunk[] =
      sendMessages.mock.calls.length === 1
        ? [
            {
              type: 'data-assistant-task',
              data: { taskId: 'task', expiresAt, sessionId: 'session', runId: 'run' },
              transient: true,
            },
            { type: 'start', messageId: 'assistant' },
            ...['a', 'b'].flatMap((id): UIMessageChunk[] => [
              {
                type: 'tool-input-available',
                toolName: 'getNote',
                toolCallId: id,
                input: { noteId: id },
              },
              { type: 'tool-approval-request', toolCallId: id, approvalId: id },
            ]),
            {
              type: 'data-assistant-approval',
              data: { taskId: 'task', token: 'ticket', expiresAt, approvalIds: ['a', 'b'] },
              transient: true,
            },
            { type: 'finish', finishReason: 'tool-calls' },
          ]
        : [
            { type: 'start', messageId: 'assistant' },
            ...(body.decisions as { id: string; approved: boolean }[]).map(
              (decision): UIMessageChunk =>
                decision.approved
                  ? {
                      type: 'tool-output-available',
                      toolCallId: decision.id,
                      output: { title: 'Note' },
                    }
                  : { type: 'tool-output-denied', toolCallId: decision.id }
            ),
            { type: 'text-start', id: 'answer' },
            { type: 'text-delta', id: 'answer', delta: 'Done' },
            { type: 'text-end', id: 'answer' },
            { type: 'finish', finishReason: 'stop' },
          ];
    return Promise.resolve(
      new ReadableStream<UIMessageChunk>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      })
    );
  });
  const chat = new Chat<UIMessage>({
    sendAutomaticallyWhen: () => false,
    onData: (part) => runner.onData(part),
    transport: { sendMessages, reconnectToStream: () => Promise.resolve(null) },
  });
  const cancel = vi.fn().mockResolvedValue(undefined);
  runner = new AssistantRunner({
    chat,
    session: new AssistantEditorSession<object>(() => {}),
    bridge: () => Promise.reject(new Error('Backend approvals must not open an editor.')),
    cancel,
    onChange: (state) => {
      if (state.approvalIds?.length) waiting();
    },
  });
  return { runner, chat, ready, sendMessages, cancel };
}

const prompt: UIMessage = {
  id: 'prompt',
  role: 'user',
  parts: [{ type: 'text', text: 'Find notes' }],
};

describe('assistant native backend approvals', () => {
  it('collects decisions locally and submits the whole batch exactly once on the same Chat', async () => {
    const h = setup();
    const submission = h.runner.submit(prompt);
    await h.ready;
    expect(h.runner.state.busy).toBe(true);
    await h.runner.submit({ ...prompt, id: 'blocked' });
    await h.runner.respondToApproval('foreign', true);
    await h.runner.respondToApproval('a', true);
    expect(h.sendMessages).toHaveBeenCalledTimes(1);
    expect(h.chat.lastMessage?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          state: 'approval-responded',
          approval: { id: 'a', approved: true },
        }),
      ])
    );
    await h.runner.respondToApproval('a', false);
    await h.runner.respondToApproval('b', false);
    await submission;
    expect(h.sendMessages).toHaveBeenCalledTimes(2);
    expect(h.sendMessages.mock.calls[1][0].body).toEqual({
      taskId: 'task',
      token: 'ticket',
      sessionId: 'session',
      runId: 'run',
      decisions: [
        { id: 'a', approved: true },
        { id: 'b', approved: false },
      ],
    });
    expect(h.chat.messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(h.runner.state).toMatchObject({ busy: false, review: false, approvalIds: undefined });
    expect(h.runner.state.error).toBeUndefined();
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it('submits simultaneous decisions once without losing either decision', async () => {
    const h = setup();
    const submission = h.runner.submit(prompt);
    await h.ready;
    await Promise.all([
      h.runner.respondToApproval('a', true),
      h.runner.respondToApproval('b', true),
    ]);
    await submission;
    expect(h.sendMessages).toHaveBeenCalledTimes(2);
    expect(h.sendMessages.mock.calls[1][0].body.decisions).toHaveLength(2);
  });

  it.each(['stop', 'dispose'] as const)(
    'clears credentials and disables late decisions on %s',
    async (action) => {
      const h = setup();
      const submission = h.runner.submit(prompt);
      await h.ready;
      await h.runner[action]();
      await submission;
      await h.runner.respondToApproval('a', true);
      expect(h.sendMessages).toHaveBeenCalledTimes(1);
      expect(h.cancel).toHaveBeenCalledTimes(1);
      expect(h.runner.state.busy).toBe(false);
      expect(h.runner.state.approvalIds).toBeUndefined();
    }
  );

  it('does not replay an uncertain approval submission', async () => {
    const h = setup(true);
    const submission = h.runner.submit(prompt);
    await h.ready;
    await Promise.all([
      h.runner.respondToApproval('a', true),
      h.runner.respondToApproval('b', false),
    ]);
    await submission;
    await h.runner.respondToApproval('b', false);
    expect(h.sendMessages).toHaveBeenCalledTimes(2);
    expect(h.runner.state.error?.message).toContain('do not retry');
    expect(h.cancel).toHaveBeenCalledTimes(1);
  });

  it('expires the original task while awaiting decisions', async () => {
    vi.useFakeTimers();
    try {
      const h = setup();
      const submission = h.runner.submit(prompt);
      await h.ready;
      await vi.advanceTimersByTimeAsync(60001);
      await submission;
      await h.runner.respondToApproval('a', true);
      expect(h.runner.state.error?.message).toContain('timed out');
      expect(h.runner.state.busy).toBe(false);
      expect(h.runner.state.approvalIds).toBeUndefined();
      expect(h.sendMessages).toHaveBeenCalledTimes(1);
      expect(h.cancel).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never restores executable approvals from saved messages', async () => {
    const h = setup();
    h.chat.messages = [
      {
        id: 'saved',
        role: 'assistant',
        parts: [
          {
            type: 'tool-getNote',
            toolCallId: 'a',
            input: {},
            state: 'approval-requested',
            approval: { id: 'a' },
          },
        ],
      },
    ];
    await h.runner.respondToApproval('a', true);
    expect(h.sendMessages).not.toHaveBeenCalled();
    expect(h.runner.state.approvalIds).toBeUndefined();
  });
});
