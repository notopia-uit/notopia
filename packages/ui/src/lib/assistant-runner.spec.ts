import { Chat } from '@ai-sdk/react';
import type { UIMessage, UIMessageChunk } from 'ai';
import { describe, expect, it } from 'vitest';

import { AssistantEditorSession } from './assistant/editor/editor-session';
import { AssistantRunner } from './assistant/runner';

describe('assistant browser orchestration', () => {
  it.each(['run mismatch', 'saved response'] as const)(
    'does not dispatch an action from %s',
    async (scenario) => {
      const session = new AssistantEditorSession<object>(() => {});
      let runner: AssistantRunner<object>;
      const chat = new Chat<UIMessage>({
        messages: [
          {
            id: 'saved',
            role: 'assistant',
            parts: [
              {
                type: 'tool-openNoteForEditing',
                toolCallId: 'saved-call',
                state: 'input-available',
                input: { noteId: 'note' },
              },
            ],
          },
        ],
        onData: (part) => runner.onData(part),
        transport: {
          reconnectToStream: () => Promise.resolve(null),
          sendMessages: () =>
            Promise.resolve(
              new ReadableStream<UIMessageChunk>({
                start(controller) {
                  const expiresAt = Date.now() + 60000;
                  controller.enqueue({
                    type: 'data-assistant-task',
                    data: { taskId: 'task', sessionId: 'session', runId: 'run', expiresAt },
                    transient: true,
                  });
                  controller.enqueue({ type: 'start', messageId: 'saved' });
                  controller.enqueue({
                    type: 'tool-input-available',
                    toolName: 'openNoteForEditing',
                    toolCallId: 'saved-call',
                    input: { noteId: 'note' },
                  });
                  controller.enqueue({ type: 'finish', finishReason: 'tool-calls' });
                  controller.enqueue({
                    type: 'data-assistant-continuation',
                    data: {
                      taskId: 'task',
                      sessionId: 'session',
                      runId: scenario === 'run mismatch' ? 'other' : 'run',
                      token: 'token',
                      expiresAt,
                    },
                    transient: true,
                  });
                  controller.close();
                },
              })
            ),
        },
      });
      runner = new AssistantRunner({
        chat,
        session,
        bridge: () => Promise.reject(new Error('Must not create a bridge')),
        cancel: () => Promise.resolve(),
        onChange: () => {},
      });
      await runner.submit({ id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Edit' }] });
      expect(runner.state.error?.message).toMatch(
        scenario === 'run mismatch' ? /continuation expired/ : /fresh assistant/
      );
      expect(session.target).toBeNull();
      await runner.dispose();
    }
  );
  it('can activate after Strict Mode cleanup and still stop on final unmount', async () => {
    let requests = 0;
    const chat = new Chat<UIMessage>({
      transport: {
        reconnectToStream: () => Promise.resolve(null),
        sendMessages: () => {
          requests++;
          return Promise.resolve(
            new ReadableStream({
              start(controller) {
                controller.close();
              },
            })
          );
        },
      },
    });
    const runner = new AssistantRunner({
      chat,
      session: new AssistantEditorSession<object>(() => {}),
      cancel: async () => {},
      onChange: () => {},
      bridge: () => Promise.reject(new Error('No target')),
    });
    await runner.dispose();
    runner.activate();
    await runner.submit({ id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Hello' }] });
    expect(requests).toBe(1);
    await runner.dispose();
    await runner.submit({ id: 'late', role: 'user', parts: [{ type: 'text', text: 'Late' }] });
    expect(requests).toBe(1);
  });
  it('does not revive review or accept late task data after navigation disposal', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const session = new AssistantEditorSession<object>(() => {});
    const opening = session.open('note', new AbortController().signal);
    session.ready(session.target!.sessionId, {});
    await opening;
    let reviews = 0;
    let rejects = 0;
    const runner = new AssistantRunner({
      chat: new Chat<UIMessage>({}),
      session,
      cancel: async () => {},
      onChange: () => {},
      bridge: async () => {
        await loading;
        return {
          prepare: () => Promise.resolve({ documentState: {} } as any),
          send: async () => {},
          review: () => {
            reviews++;
          },
          accept: () => {},
          reject: () => {
            rejects++;
          },
        };
      },
    });
    const submission = runner.submit({
      id: 'prompt',
      role: 'user',
      parts: [{ type: 'text', text: 'Edit' }],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await runner.dispose();
    release();
    await submission;
    runner.onData({
      type: 'data-assistant-task',
      data: { taskId: 'late', expiresAt: Date.now() + 60000 },
    });
    expect(reviews).toBe(0);
    expect(rejects).toBe(0);
    expect(runner.state.review).toBe(false);
    expect(session.target).toBeNull();
  });
  it('waits for the open editor and resumes the same task exactly once', async () => {
    let calls = 0;
    let runner: AssistantRunner<object>;
    const editor = {};
    const session = new AssistantEditorSession<object>(() => {});
    const chat = new Chat<UIMessage>({
      onData: (part) => runner.onData(part),
      transport: {
        reconnectToStream: () => Promise.resolve(null),
        sendMessages: () => {
          calls++;
          const chunks: UIMessageChunk[] =
            calls === 1
              ? [
                  {
                    type: 'data-assistant-task',
                    data: { taskId: 'task', expiresAt: Date.now() + 60000 },
                    transient: true,
                  },
                  { type: 'start', messageId: 'open-message' },
                  {
                    type: 'tool-input-available',
                    toolName: 'openNoteForEditing',
                    toolCallId: 'open',
                    input: { noteId: 'note' },
                  },
                  { type: 'finish', finishReason: 'tool-calls' },
                  {
                    type: 'data-assistant-continuation',
                    data: { taskId: 'task', token: 'token', expiresAt: Date.now() + 60000 },
                    transient: true,
                  },
                ]
              : [
                  { type: 'start', messageId: 'done' },
                  { type: 'finish', finishReason: 'stop' },
                ];
          return Promise.resolve(
            new ReadableStream({
              start(controller) {
                chunks.forEach((chunk) => controller.enqueue(chunk));
                controller.close();
              },
            })
          );
        },
      },
    });
    runner = new AssistantRunner({
      chat,
      session,
      cancel: async () => {},
      onChange: () => {},
      bridge: () =>
        Promise.resolve({
          prepare: () => Promise.resolve({ documentState: {} } as any),
          send: async (chat, _request, message, options) => {
            await chat.sendMessage(message, options);
          },
          review: () => {},
          accept: () => {},
          reject: () => {},
        }),
    });
    const submission = runner.submit({
      id: 'prompt',
      role: 'user',
      parts: [{ type: 'text', text: 'Edit note' }],
    });
    await new Promise<void>((resolve) => {
      const timer = setInterval(() => {
        if (session.target) {
          clearInterval(timer);
          resolve();
        }
      }, 1);
    });
    expect(calls).toBe(1);
    session.ready(session.target!.sessionId, editor);
    await submission;
    expect(calls).toBe(2);
    expect(runner.state.review).toBe(true);
    expect(runner.state.error).toBeUndefined();
  });

  it('stops a pending open and cancels the server task', async () => {
    const session = new AssistantEditorSession<object>(() => {});
    const cancelled: string[] = [];
    let runner: AssistantRunner<object>;
    const received = Promise.withResolvers<void>();
    const chat = new Chat<UIMessage>({
      onData: (part) => {
        runner.onData(part);
        received.resolve();
      },
      transport: {
        reconnectToStream: () => Promise.resolve(null),
        sendMessages: ({ abortSignal }) =>
          Promise.resolve(
            new ReadableStream({
              start(controller) {
                controller.enqueue({
                  type: 'data-assistant-task',
                  transient: true,
                  data: { taskId: 'task', expiresAt: Date.now() + 60000 },
                });
                abortSignal?.addEventListener('abort', () => controller.close(), { once: true });
              },
            })
          ),
      },
    });
    runner = new AssistantRunner({
      chat,
      session,
      cancel: (id) => {
        cancelled.push(id);
        return Promise.resolve();
      },
      onChange: () => {},
      bridge: () => Promise.reject(new Error('Must not open')),
    });
    const submission = runner.submit({
      id: 'prompt',
      role: 'user',
      parts: [{ type: 'text', text: 'Edit' }],
    });
    await received.promise;
    await runner.stop();
    await submission;
    expect(cancelled).toEqual(['task']);
    expect(session.target).toBeNull();
  });
});
