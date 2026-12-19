import { Chat } from '@ai-sdk/react';
import type { UIMessage, UIMessageChunk } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApprovalContinuation } from './assistant/approvals/approval-continuation';
import { AssistantEditorSession } from './assistant/editor/editor-session';
import { AssistantRunner } from './assistant/runner';
import { cancelAssistantTask, createAssistantTransport } from './assistant/transport';

const auth = vi.hoisted(() => ({ gate: undefined as Promise<string> | undefined }));
vi.mock('./get-access-token-client-side', () => ({
  fetchAccessTokenClientSide: () => auth.gate ?? Promise.resolve('test-token'),
}));
afterEach(() => {
  auth.gate = undefined;
  vi.unstubAllGlobals();
});

const api = 'https://api.test/ai';
const prompt: UIMessage = {
  id: 'prompt',
  role: 'user',
  parts: [{ type: 'text', text: 'Run proof' }],
};
const resolved = (approved: boolean, call = 'call'): UIMessageChunk =>
  approved
    ? { type: 'tool-output-available', toolCallId: call, output: { done: true } }
    : { type: 'tool-output-denied', toolCallId: call };
const text: UIMessageChunk[] = [
  { type: 'start-step' },
  { type: 'text-start', id: 'text' },
  { type: 'text-delta', id: 'text', delta: 'Done' },
  { type: 'text-end', id: 'text' },
];
const approval = (id = 'approval', call = 'call'): UIMessageChunk[] => [
  {
    type: 'data-assistant-approval',
    transient: true,
    data: {
      approvalId: id,
      preview: { title: 'Test action', description: 'Exact server preview' },
    },
  },
  {
    type: 'tool-input-available',
    toolName: 'sensitiveProof',
    toolCallId: call,
    input: { value: 'exact-input' },
  },
  { type: 'tool-approval-request', toolCallId: call, approvalId: id },
];

function setup(
  respond: (body: Record<string, any>, index: number) => UIMessageChunk[] | 'open' | Response,
  saved: UIMessage[] = []
) {
  const expiresAt = Date.now() + 60000;
  const task = { taskId: 'task', sessionId: 'session', runId: 'run', expiresAt };
  const requests: { url: string; body: Record<string, any>; signal: AbortSignal }[] = [];
  const cancellations: unknown[] = [];
  let runner: AssistantRunner<object>;
  let activeStreams = 0;
  let messageId = 'response';
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const body = await request.json();
    expect(request.headers.get('Authorization')).toBe('Bearer test-token');
    if (request.url.endsWith('/cancel')) {
      cancellations.push(body);
      return new Response(null, { status: 204 });
    }
    requests.push({ url: request.url, body, signal: request.signal });
    if (requests.length > 5) throw new Error('Unexpected automatic submission loop');
    const content = respond(body, requests.length);
    if (content instanceof Response) return content;
    if (body.token) messageId = 'browser-response';
    else if (body.message && requests.length > 1) messageId = 'next-response';
    const chunks: UIMessageChunk[] = [
      { type: 'data-assistant-task', transient: true, data: task },
      {
        type: 'start',
        messageId,
      },
      ...(content === 'open' ? [resolved(true)] : content),
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const encoder = new TextEncoder();
        for (const chunk of chunks)
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
        if (content === 'open') {
          activeStreams++;
          request.signal.addEventListener(
            'abort',
            () => {
              activeStreams--;
              controller.close();
            },
            { once: true }
          );
        } else {
          controller.enqueue(encoder.encode('data: {"type":"finish"}\n\ndata: [DONE]\n\n'));
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
    });
  });
  vi.stubGlobal('fetch', fetch);
  const session = new AssistantEditorSession<object>(() => {});
  const bridge = {
    prepare: vi.fn(() => Promise.resolve({ documentState: {} } as any)),
    send: vi.fn(
      async (
        chat: Chat<UIMessage>,
        _request: unknown,
        message: UIMessage | undefined,
        options: any
      ) => {
        await chat.sendMessage(message, options);
      }
    ),
    review: vi.fn(),
    accept: vi.fn(),
    reject: vi.fn(),
  };
  const chat = new Chat<UIMessage>({
    messages: saved,
    transport: createAssistantTransport(api, 'workspace', 'session', (messages, sessionId) =>
      runner.approvalRequest(messages, sessionId)
    ),
    sendAutomaticallyWhen: ({ messages }) => runner.shouldSendApproval(messages),
    onData: (part) => runner.onData(part),
    onFinish: (result) => runner.onFinish(result),
    onError: (error) => runner.onError(error),
  });
  runner = new AssistantRunner({
    chat,
    session,
    bridge: () => Promise.resolve(bridge),
    cancel: (taskId, binding) =>
      cancelAssistantTask(api, 'workspace', taskId, {
        sessionId: binding!.sessionId!,
        runId: binding!.runId!,
      }),
    onChange: () => {},
  });
  return {
    chat,
    runner,
    session,
    requests,
    cancellations,
    bridge,
    task,
    activeStreams: () => activeStreams,
  };
}

describe('application native approval lifecycle', () => {
  it('detaches on a network stream failure without cancelling the run, but permits explicit Stop', async () => {
    let fail!: () => void;
    const h = setup(
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              const encoder = new TextEncoder();
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({
                    type: 'data-assistant-task',
                    transient: true,
                    data: {
                      taskId: 'task',
                      sessionId: 'session',
                      runId: 'run',
                      expiresAt: Date.now() + 60000,
                    },
                  })}\n\ndata: {"type":"start","messageId":"network-response"}\n\n`
                )
              );
              fail = () => controller.error(new TypeError('Network connection lost'));
            },
          }),
          {
            headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
          }
        )
    );
    const sending = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.chat.messages.length).toBeGreaterThan(1));
    fail();
    await sending;
    expect(h.runner.state.phase).toBe('disconnected');
    expect(h.cancellations).toEqual([]);
    await h.runner.submit({ ...prompt, id: 'not-admitted' });
    expect(h.requests).toHaveLength(1);
    expect(
      await createAssistantTransport(api, 'workspace', 'session').reconnectToStream({
        chatId: 'session',
      })
    ).toBeNull();
    await h.runner.stop();
    await vi.waitFor(() => expect(h.cancellations).toEqual([{ taskId: 'task' }]));
    expect(h.runner.state.phase).toBeUndefined();
    await h.runner.dispose();
  });
  it('does not switch a winning answer while request preparation is pending', async () => {
    const message: UIMessage = {
      id: 'response',
      role: 'assistant',
      parts: [
        {
          type: 'tool-sensitiveProof',
          toolCallId: 'call',
          input: { value: 'exact' },
          state: 'approval-requested',
          approval: { id: 'approval' },
        },
      ],
    };
    const pending = new ApprovalContinuation(
      message,
      'approval',
      {
        taskId: 'task',
        runId: 'run',
        sessionId: 'session',
        expiresAt: Date.now() + 60000,
      },
      new AbortController().signal
    );
    message.parts[0] = {
      type: 'tool-sensitiveProof',
      toolCallId: 'call',
      input: { value: 'exact' },
      state: 'approval-responded',
      approval: { id: 'approval', approved: true },
    };
    expect(pending.shouldSubmit([message])).toBe(true);
    message.parts[0].approval.approved = false;
    expect(() => pending.request([message])).toThrow(/changed during submission/);
    const failed = expect(pending.finished).rejects.toThrow('Stopped');
    pending.fail(new Error('Stopped'));
    await failed;
  });
  it.each([false, true])(
    'automatically resumes approved=%s on the same route without replacement history',
    async (approved) => {
      const h = setup((body, index) =>
        index === 1 ? approval() : [resolved(body.approved), ...text]
      );
      const submission = h.runner.submit(prompt);
      await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
      expect(h.runner.state.busy).toBe(true);
      expect(h.runner.state.review).toBe(false);
      await h.runner.submit({ ...prompt, id: 'blocked' });
      expect(h.requests).toHaveLength(1);
      await h.chat.addToolApprovalResponse({ id: 'approval', approved });
      await submission;
      expect(h.requests.map((request) => request.url)).toEqual([
        `${api}/workspaces/workspace/sessions/session/runs`,
        `${api}/workspaces/workspace/sessions/session/runs`,
      ]);
      expect(h.requests[1].body).toEqual({
        runId: 'run',
        taskId: 'task',
        approvalId: 'approval',
        approved,
      });
      expect(h.runner.state.error).toBeUndefined();
      expect(h.runner.state.busy).toBe(false);
      expect(h.cancellations).toEqual([]);
      await h.runner.dispose();
    }
  );

  it('retains one deadline and run through successive single-approval rounds', async () => {
    const h = setup((body, index) =>
      index === 1
        ? approval()
        : index === 2
          ? [resolved(body.approved), { type: 'start-step' }, ...approval('second', 'second-call')]
          : [resolved(body.approved, 'second-call'), ...text]
    );
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await vi.waitFor(() => expect(h.runner.state.approval?.approvalId).toBe('second'));
    expect(h.runner.state.busy).toBe(true);
    expect(h.runner.state.review).toBe(false);
    await h.chat.addToolApprovalResponse({ id: 'second', approved: false });
    await submission;
    expect(h.requests).toHaveLength(3);
    expect(h.requests.slice(1).map((request) => request.body)).toEqual([
      { runId: 'run', taskId: 'task', approvalId: 'approval', approved: true },
      { runId: 'run', taskId: 'task', approvalId: 'second', approved: false },
    ]);
    expect(h.runner.state.error).toBeUndefined();
    await h.runner.dispose();
  });

  it('rejects multiple pending approvals before exposing a live waiting state', async () => {
    const h = setup(() => [
      ...approval(),
      { type: 'tool-input-available', toolName: 'sensitiveProof', toolCallId: 'extra', input: {} },
      { type: 'tool-approval-request', toolCallId: 'extra', approvalId: 'extra-approval' },
    ]);
    await h.runner.submit(prompt);
    expect(h.runner.state.error?.message).toMatch(/Exactly one/);
    expect(h.runner.state.approval).toBeUndefined();
    expect(h.requests).toHaveLength(1);
    expect(h.cancellations).toEqual([{ taskId: 'task' }]);
    await h.runner.dispose();
  });

  it('rejects an unresolved resumed tool instead of automatically looping on the old decision', async () => {
    const h = setup((_, index) => (index === 1 ? approval() : text));
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await submission;
    expect(h.runner.state.error?.message).toMatch(/did not resolve/);
    expect(h.requests).toHaveLength(2);
    await h.runner.dispose();
  });

  it('settles a rejected automatic HTTP request without admitting a replacement prompt', async () => {
    const h = setup((_, index) =>
      index === 1
        ? approval()
        : Response.json(
            { code: 'approvalNotPending', message: 'The approval is no longer pending.' },
            { status: 409 }
          )
    );
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await submission;
    expect(h.runner.state.error?.message).toMatch(/no longer pending/);
    expect(h.runner.state.busy).toBe(false);
    expect(h.requests).toHaveLength(2);
    expect(h.cancellations).toEqual([{ taskId: 'task' }]);
    await h.runner.dispose();
  });

  it.each(['input', 'multiple'] as const)(
    'rejects modified %s before sending a decision',
    async (modification) => {
      const h = setup(() => approval());
      const submission = h.runner.submit(prompt);
      await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
      const messages = structuredClone(h.chat.messages);
      const response = messages.at(-1)!;
      if (modification === 'input') {
        const part = response.parts.find((part) => 'toolCallId' in part);
        if (part && 'input' in part) part.input = { value: 'modified' };
      } else {
        response.parts.push({
          type: 'tool-sensitiveProof',
          toolCallId: 'other-call',
          input: {},
          state: 'approval-responded',
          approval: { id: 'other-approval', approved: true },
        });
      }
      h.chat.messages = messages;
      await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
      await submission;
      expect(h.runner.state.error?.message).toMatch(
        modification === 'input' ? /does not match/ : /Exactly one/
      );
      expect(h.requests).toHaveLength(1);
      await h.runner.dispose();
    }
  );

  it('clears live approval ownership before a subsequent prompt and never resends a consumed response', async () => {
    const h = setup((body, index) =>
      index === 1 ? approval() : body.approvalId ? [resolved(body.approved), ...text] : text
    );
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await submission;
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    expect(h.requests).toHaveLength(2);
    await h.runner.submit({ ...prompt, id: 'next-prompt' });
    expect(h.requests).toHaveLength(3);
    expect(h.requests[2].body).toEqual({ message: { ...prompt, id: 'next-prompt' } });
    expect(h.runner.state.error).toBeUndefined();
    await h.runner.dispose();
  });

  it.each(['stop', 'dispose', 'deadline'] as const)(
    'fences a late native decision after %s while waiting',
    async (reason) => {
      const h = setup(() => approval());
      if (reason === 'deadline') h.task.expiresAt = Date.now() + 150;
      const submission = h.runner.submit(prompt);
      await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'), {
        interval: 1,
      });
      if (reason === 'stop') await h.runner.stop();
      if (reason === 'dispose') await h.runner.dispose();
      await submission;
      await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
      expect(h.requests).toHaveLength(1);
      expect(h.runner.state.busy).toBe(false);
      await vi.waitFor(() =>
        expect(h.cancellations).toEqual(reason === 'dispose' ? [] : [{ taskId: 'task' }])
      );
      if (reason === 'deadline') expect(h.runner.state.error?.message).toMatch(/timed out/);
      await h.runner.dispose();
    }
  );

  it('aborts an automatic continuation stream and retains one cancellation owner', async () => {
    const h = setup((_, index) => (index === 1 ? approval() : 'open'));
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await vi.waitFor(() => expect(h.activeStreams()).toBe(1));
    expect(h.runner.state.phase).toBe('deciding');
    await h.runner.stop();
    await submission;
    expect(h.requests[1].signal.aborted).toBe(true);
    expect(h.activeStreams()).toBe(0);
    expect(h.cancellations).toEqual([{ taskId: 'task' }]);
    expect(h.runner.state.busy).toBe(false);
    await h.runner.dispose();
  });

  it('blocks network admission when Stop wins during automatic request preparation', async () => {
    const h = setup((_, index) => (index === 1 ? approval() : text));
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    const gate = Promise.withResolvers<string>();
    auth.gate = gate.promise;
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('deciding'));
    const stopping = h.runner.stop();
    gate.resolve('test-token');
    await stopping;
    await submission;
    await vi.waitFor(() => expect(h.chat.status).not.toBe('submitted'));
    expect(h.requests).toHaveLength(1);
    expect(h.cancellations).toEqual([{ taskId: 'task' }]);
    await h.runner.dispose();
  });

  it('does not let a stopped request still preparing auth settle a newer run', async () => {
    const h = setup((body, index) =>
      index === 1
        ? approval()
        : body.message
          ? approval('new-approval', 'new-call')
          : [resolved(body.approved, 'new-call'), ...text]
    );
    const first = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    const gate = Promise.withResolvers<string>();
    auth.gate = gate.promise;
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('deciding'));
    const stopping = h.runner.stop();
    auth.gate = undefined;
    await stopping;
    await first;
    const second = h.runner.submit({ ...prompt, id: 'next-prompt' });
    try {
      await vi.waitFor(() => expect(h.runner.state.approval?.approvalId).toBe('new-approval'));
      gate.resolve('test-token');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(h.runner.state.phase).toBe('awaiting-approval');
      expect(h.runner.state.error).toBeUndefined();
      await h.chat.addToolApprovalResponse({ id: 'new-approval', approved: true });
      await second;
      expect(h.runner.state.error).toBeUndefined();
      expect(h.requests).toHaveLength(3);
    } finally {
      gate.resolve('test-token');
      await h.runner.dispose();
      await second;
    }
  });

  it('never automatically submits hydrated approval history or accepts its transient task events', async () => {
    const h = setup(
      () => text,
      [
        {
          id: 'saved',
          role: 'assistant',
          parts: [
            {
              type: 'tool-sensitiveProof',
              state: 'approval-requested',
              toolCallId: 'saved-call',
              input: {},
              approval: { id: 'saved-approval' },
            },
          ],
        },
      ]
    );
    h.runner.onData({ type: 'data-assistant-task', data: h.task });
    await h.chat.addToolApprovalResponse({ id: 'saved-approval', approved: true });
    expect(h.requests).toHaveLength(0);
    expect(h.runner.state.busy).toBe(false);
    await h.runner.dispose();
    expect(h.cancellations).toEqual([]);
  });

  it('rejects a foreign session binding before an automatic decision reaches HTTP', async () => {
    const h = setup(() => approval());
    h.task.sessionId = 'foreign-session';
    const submission = h.runner.submit(prompt);
    await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
    await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
    await submission;
    expect(h.requests).toHaveLength(1);
    expect(h.runner.state.error?.message).toMatch(/another assistant session/);
    await h.runner.dispose();
  });

  it('does not reuse a saved response ID even with new approval metadata', async () => {
    const h = setup(
      () => approval(),
      [{ id: 'response', role: 'assistant', parts: [{ type: 'text', text: 'Saved' }] }]
    );
    await h.runner.submit(prompt);
    expect(h.runner.state.error?.message).toMatch(/No fresh live approval/);
    expect(h.runner.state.approval).toBeUndefined();
    expect(h.requests).toHaveLength(1);
    await h.runner.dispose();
  });

  it.each(['before', 'after'] as const)(
    'supports browser handoff %s approval without auto-submitting tool outputs',
    async (order) => {
      const h = setup((body, index) => {
        const browser: UIMessageChunk[] = [
          { type: 'start-step' },
          {
            type: 'tool-input-available',
            toolName: 'openNoteForEditing',
            toolCallId: 'open',
            input: { noteId: 'note' },
          },
          {
            type: 'data-assistant-continuation',
            transient: true,
            data: { ...h.task, token: 'browser-token' },
          },
        ];
        if (index === 1) return order === 'before' ? browser : approval();
        if (index === 2)
          return order === 'before' ? approval() : [resolved(body.approved), ...browser];
        return order === 'before' ? [resolved(body.approved), ...text] : text;
      });
      const submission = h.runner.submit(prompt);
      if (order === 'before') {
        await vi.waitFor(() => expect(h.session.target).not.toBeNull());
        h.session.ready(h.session.target!.sessionId, {});
      }
      await vi.waitFor(() => expect(h.runner.state.phase).toBe('awaiting-approval'));
      expect(h.bridge.review).not.toHaveBeenCalled();
      await h.chat.addToolApprovalResponse({ id: 'approval', approved: true });
      if (order === 'after') {
        await vi.waitFor(() => expect(h.session.target).not.toBeNull());
        h.session.ready(h.session.target!.sessionId, {});
      }
      await submission;
      expect(h.requests).toHaveLength(3);
      const result = h.requests.find((request) => request.url.endsWith('/client-results'));
      expect(result?.body).toMatchObject({
        taskId: 'task',
        token: 'browser-token',
        results: [
          {
            toolCallId: 'open',
            toolName: 'openNoteForEditing',
            output: { noteId: 'note', ready: true },
          },
        ],
      });
      expect(h.runner.state.error).toBeUndefined();
      expect(h.bridge.review).toHaveBeenCalledTimes(1);
      expect(h.runner.state.review).toBe(true);
      expect(h.bridge.accept).not.toHaveBeenCalled();
      expect(h.bridge.reject).not.toHaveBeenCalled();
      await h.runner.dispose();
    }
  );
});
