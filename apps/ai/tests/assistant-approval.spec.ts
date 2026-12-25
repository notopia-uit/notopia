import { randomUUID } from 'node:crypto';

import { simulateReadableStream, type UIMessage, type UIMessageChunk } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';

import { AiService } from '../src/ai/ai.service';
import { applyAssistantApproval } from '../src/ai/assistant-approval';
import { applyAssistantResults } from '../src/ai/assistant-results';
import type { AssistantTask, TaskOwner } from '../src/ai/assistant-task.types';
import { AiError } from '../src/common/ai-error';
import { AiRunStatus } from '../src/database/entities/ai-run.entity';
import { modelHistory, persistedMessage } from '../src/sessions/session-transcript';

const provider = vi.hoisted(() => ({ model: undefined as any }));
vi.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: () => () => provider.model,
}));
const workspaceId = randomUUID();
const noteId = randomUUID();
const prompt: UIMessage = {
  id: 'prompt',
  role: 'user',
  parts: [{ type: 'text', text: 'Find my note' }],
};
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};
const serverCalls: { toolName: string; input: Record<string, unknown> }[] = [
  { toolName: 'searchNotes', input: { query: 'note', limit: 5 } },
  { toolName: 'getNote', input: { noteId } },
  { toolName: 'getNoteWorkspace', input: { noteId } },
  { toolName: 'readIndexedNoteContent', input: { noteId } },
];

function response(calls: typeof serverCalls = []) {
  return {
    stream: simulateReadableStream({
      initialDelayInMs: null,
      chunkDelayInMs: null,
      chunks: [
        { type: 'stream-start', warnings: [] },
        ...calls.map((call) => ({
          type: 'tool-call',
          toolCallId: call.toolName,
          toolName: call.toolName,
          input: JSON.stringify(call.input),
        })),
        ...(!calls.length
          ? [
              { type: 'text-start', id: 'answer' },
              { type: 'text-delta', id: 'answer', delta: 'Done' },
              { type: 'text-end', id: 'answer' },
            ]
          : []),
        {
          type: 'finish',
          finishReason: { unified: calls.length ? 'tool-calls' : 'stop', raw: 'stop' },
          usage,
        },
      ] as any[],
    }),
  };
}

async function consume(stream: ReadableStream<UIMessageChunk>) {
  const chunks: UIMessageChunk[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

function setup(calls = serverCalls, session = false) {
  provider.model = new MockLanguageModelV3({ doStream: [response(calls), response()] });
  let saved: AssistantTask;
  let ticket = '';
  let canRead = true;
  const binding = {
    owner: { userId: 'user', workspaceId, sessionId: randomUUID(), runId: randomUUID() },
    deadline: Date.now() + 60000,
    revision: 0,
  };
  const checkpoints: { status: AiRunStatus; messages: UIMessage[] }[] = [];
  const tasks = {
    create: vi.fn((owner, promptId, messages) => {
      saved = {
        id: randomUUID(),
        owner,
        promptId,
        messages: structuredClone(messages),
        deadline: binding.deadline,
        remainingSteps: 6,
        pendingCalls: [],
        state: 'running',
        revision: 0,
      };
      return Promise.resolve(structuredClone(saved));
    }),
    suspend: vi.fn((_id, revision, messages, pendingCalls, targetNoteId, steps) => {
      if (saved.state !== 'running' || saved.revision !== revision) throw new Error('Stale write');
      saved = {
        ...saved,
        messages: structuredClone(messages),
        pendingCalls: structuredClone(pendingCalls),
        targetNoteId,
        remainingSteps: saved.remainingSteps - steps,
        state: 'awaiting-client',
        revision: revision + 1,
      };
      ticket = randomUUID();
      return Promise.resolve({ taskId: saved.id, token: ticket, expiresAt: saved.deadline });
    }),
    claim: vi.fn((owner: TaskOwner, id: string, token: string) => {
      if (
        saved.state !== 'awaiting-client' ||
        id !== saved.id ||
        token !== ticket ||
        JSON.stringify(owner) !== JSON.stringify(saved.owner) ||
        Date.now() >= saved.deadline
      )
        throw new AiError(409, 'invalidAssistantTask', 'Invalid task');
      saved.state = 'running';
      saved.revision++;
      ticket = '';
      return Promise.resolve(structuredClone(saved));
    }),
    finish: vi.fn((_owner, _id, outcome, revision) => {
      if (revision !== undefined && revision !== saved.revision) throw new Error('Stale finish');
      saved.state = outcome;
      return Promise.resolve();
    }),
  };
  const note = {
    getNote: vi.fn().mockResolvedValue({ id: noteId, workspaceId }),
    getNoteWorkspace: vi.fn().mockResolvedValue({ id: workspaceId }),
    getWorkspaceTree: vi.fn().mockResolvedValue({
      id: workspaceId,
      name: 'Workspace',
      notes: [{ id: noteId, name: 'Note' }],
      children: [],
    }),
  };
  const search = {
    searchNotes: vi.fn().mockResolvedValue([{ id: noteId }]),
    readIndexedNoteContent: vi.fn().mockResolvedValue({ noteId, content: 'Note' }),
    readIndexedNoteSnapshot: vi.fn().mockResolvedValue({
      noteId,
      name: 'Note',
      content: 'Note',
      sourceVersion: 'a'.repeat(64),
      source: 'committed-search-index',
      mayBeStale: true,
    }),
  };
  const reserve = vi.fn().mockResolvedValue({ start: vi.fn(), release: vi.fn() });
  const leaseRelease = vi.fn().mockResolvedValue(undefined);
  const acquireContinuationLease = vi.fn().mockResolvedValue({ release: leaseRelease });
  const runs = {
    checkpoint: vi.fn((_binding, messages, status) => {
      checkpoints.push({ messages: structuredClone(messages), status });
      return Promise.resolve();
    }),
    reconcile: vi.fn().mockResolvedValue(undefined),
    resume: vi.fn().mockResolvedValue(binding),
  };
  const service = new AiService(
    { baseUrl: 'http://unused', apiKey: '', model: 'mock' },
    {
      timeoutMs: 60000,
      maxSteps: 6,
      maxOutputTokens: 100,
      requestsPerMinute: 20,
      concurrentStreams: 2,
    },
    note as any,
    search as any,
    {
      permissions: vi.fn(() => Promise.resolve({ canRead, canWrite: true })),
      canRead: vi.fn(() => Promise.resolve(canRead)),
    } as any,
    { monthlyCredits: vi.fn().mockResolvedValue(1) } as any,
    { throttle: vi.fn().mockResolvedValue(undefined), reserve, acquireContinuationLease } as any,
    tasks as any,
    runs as any,
    { authorize: vi.fn().mockResolvedValue(undefined) } as any
  );
  return {
    service,
    tasks,
    note,
    search,
    reserve,
    acquireContinuationLease,
    leaseRelease,
    checkpoints,
    saved: () => structuredClone(saved),
    revoke: () => {
      canRead = false;
    },
    expire: () => {
      saved.deadline = Date.now() - 1;
    },
    send: () =>
      service.streamAssistantChat(
        { workspaceId, messages: [prompt] },
        'user',
        new AbortController().signal,
        undefined,
        session ? binding : undefined
      ),
    decision: (approved: boolean) => ({
      workspaceId,
      taskId: saved.id,
      token: ticket,
      ...(session && { sessionId: binding.owner.sessionId, runId: binding.owner.runId }),
      decisions: saved.pendingCalls.flatMap((call) =>
        'approvalId' in call ? [{ id: call.approvalId, approved }] : []
      ),
    }),
  };
}

describe('assistant server tool approval', () => {
  it.each([
    { toolName: 'batchGetNotes', input: { noteIds: [noteId] } },
    { toolName: 'batchReadIndexedNotes', input: { noteIds: [noteId] } },
    { toolName: 'readIndexedNoteContentRange', input: { noteId, offset: 0, limit: 10 } },
    { toolName: 'findInIndexedNote', input: { noteId, text: 'Note', maxMatches: 1 } },
    { toolName: 'getWorkspaceContext', input: {} },
    { toolName: 'getWorkspaceTree', input: {} },
  ])('gates new retrieval tool $toolName and executes only after approval', async (call) => {
    for (const approved of [false, true]) {
      const h = setup([call], true);
      const first = await consume(await h.send());
      expect(first.some((chunk) => chunk.type === 'error')).toBe(false);
      expect(h.saved().pendingCalls).toHaveLength(1);
      expect(h.note.getNote).not.toHaveBeenCalled();
      expect(h.note.getWorkspaceTree).not.toHaveBeenCalled();
      expect(h.search.readIndexedNoteContent).not.toHaveBeenCalled();
      expect(h.search.readIndexedNoteSnapshot).not.toHaveBeenCalled();
      const second = await consume(
        await h.service.submitAssistantApproval(
          h.decision(approved),
          'user',
          new AbortController().signal
        )
      );
      expect(second.some((chunk) => chunk.type === 'error')).toBe(false);
      expect(
        h.checkpoints.flatMap((entry) => entry.messages.flatMap((message) => message.parts))
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: `tool-${call.toolName}`,
            state: approved ? 'output-available' : 'output-denied',
          }),
        ])
      );
      expect(h.note.getNote).toHaveBeenCalledTimes(
        approved && !['getWorkspaceContext', 'getWorkspaceTree'].includes(call.toolName) ? 1 : 0
      );
      expect(h.note.getWorkspaceTree).toHaveBeenCalledTimes(
        approved && call.toolName === 'getWorkspaceTree' ? 1 : 0
      );
      if (approved && call.toolName === 'getWorkspaceTree') {
        expect(h.note.getWorkspaceTree).toHaveBeenCalledWith({
          userId: 'user',
          workspaceId,
          rootFolderId: undefined,
          depth: 2,
        });
      }
      expect(h.saved().state).toBe('completed');
      expect(h.reserve).toHaveBeenCalledTimes(1);
      if (approved) {
        const completed = h.checkpoints
          .flatMap((entry) => entry.messages)
          .findLast((message) =>
            message.parts.some((part) => 'state' in part && part.state === 'output-available')
          )!;
        const history = await modelHistory([prompt, completed, { ...prompt, id: 'next' }]);
        expect(history.flatMap((message) => message.parts)).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ type: `tool-${call.toolName}`, state: 'output-available' }),
          ])
        );
      }
    }
  });

  it.each([true, false])('gates all assistant server tools; approved=%s', async (approved) => {
    const h = setup(serverCalls, true);
    const first = await consume(await h.send());
    expect(first.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(first.some((chunk) => chunk.type === 'data-assistant-approval')).toBe(true);
    expect(first.some((chunk) => chunk.type === 'data-assistant-continuation')).toBe(false);
    expect(h.saved().pendingCalls).toHaveLength(4);
    expect(h.note.getNote).not.toHaveBeenCalled();
    expect(h.search.searchNotes).not.toHaveBeenCalled();
    expect(h.checkpoints.at(-1)?.status).toBe(AiRunStatus.AwaitingClient);
    const waiting = h.saved();
    const decision = h.decision(approved);
    const second = await consume(
      await h.service.submitAssistantApproval(decision, 'user', new AbortController().signal)
    );
    expect(second.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(provider.model.doStreamCalls.at(-1)?.tools?.map((tool: any) => tool.name)).toContain(
      'openNoteForEditing'
    );
    expect(provider.model.doStreamCalls.at(-1)?.tools?.map((tool: any) => tool.name)).toContain(
      'moveNote'
    );
    expect(second.some((chunk) => chunk.type === 'text-delta' && chunk.delta === 'Done')).toBe(
      true
    );
    expect(h.search.searchNotes).toHaveBeenCalledTimes(approved ? 1 : 0);
    expect(h.search.readIndexedNoteContent).toHaveBeenCalledTimes(approved ? 1 : 0);
    expect(h.note.getNote).toHaveBeenCalledTimes(approved ? 4 : 0);
    expect(h.saved().state).toBe('completed');
    expect(h.saved().deadline).toBe(waiting.deadline);
    expect(h.reserve).toHaveBeenCalledTimes(1);
    expect(h.acquireContinuationLease).toHaveBeenCalledTimes(1);
    expect(h.checkpoints.at(-1)?.status).toBe(AiRunStatus.Completed);
    const parts = h.checkpoints.flatMap((entry) =>
      entry.messages.flatMap((message) => message.parts)
    );
    expect(parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool-getNote',
          state: approved ? 'output-available' : 'output-denied',
        }),
      ])
    );
    const completed = h.checkpoints
      .flatMap((entry) => entry.messages)
      .findLast((message) =>
        message.parts.some(
          (part) =>
            'state' in part && part.state === (approved ? 'output-available' : 'output-denied')
        )
      )!;
    const history = await modelHistory([prompt, completed, { ...prompt, id: 'next' }]);
    expect(history.at(-1)?.id).toBe('next');
    await expect(
      h.service.submitAssistantApproval(decision, 'user', new AbortController().signal)
    ).rejects.toThrow();
    expect(h.saved().state).toBe('completed');
    expect(h.reserve).toHaveBeenCalledTimes(1);
  });

  it('rejects a foreign owner without consuming or terminating the pending task', async () => {
    const h = setup();
    await consume(await h.send());
    await expect(
      h.service.submitAssistantApproval(h.decision(true), 'other', new AbortController().signal)
    ).rejects.toThrow();
    expect(h.saved().state).toBe('awaiting-client');
    expect(h.tasks.finish).not.toHaveBeenCalled();
    expect(h.search.searchNotes).not.toHaveBeenCalled();
  });

  it('applies each decision independently within one pending batch', async () => {
    const h = setup(serverCalls.slice(0, 2));
    await consume(await h.send());
    const body = h.decision(true);
    body.decisions[0].approved = false;
    const chunks = await consume(
      await h.service.submitAssistantApproval(body, 'user', new AbortController().signal)
    );
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(h.search.searchNotes).not.toHaveBeenCalled();
    expect(h.note.getNote).toHaveBeenCalledTimes(1);
    expect(h.saved().state).toBe('completed');
  });

  it('does not replay a completed approved call from prior prompt history', async () => {
    const h = setup([serverCalls[1]], true);
    await consume(await h.send());
    await consume(
      await h.service.submitAssistantApproval(
        h.decision(true),
        'user',
        new AbortController().signal
      )
    );
    const completed = h.checkpoints
      .flatMap((entry) => entry.messages)
      .findLast((message) =>
        message.parts.some((part) => 'state' in part && part.state === 'output-available')
      )!;
    const reads = h.note.getNote.mock.calls.length;
    provider.model = new MockLanguageModelV3({ doStream: response() });
    const chunks = await consume(
      await h.service.streamAssistantChat(
        { workspaceId, messages: [prompt, completed, { ...prompt, id: 'next' }] },
        'user',
        new AbortController().signal
      )
    );
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(false);
    expect(h.note.getNote).toHaveBeenCalledTimes(reads);
  });

  it('fails an invalid claimed decision set without acquiring capacity or executing', async () => {
    const h = setup(serverCalls, true);
    await consume(await h.send());
    const body = h.decision(true);
    body.decisions.pop();
    await expect(
      h.service.submitAssistantApproval(body, 'user', new AbortController().signal)
    ).rejects.toThrow();
    expect(h.tasks.finish).toHaveBeenCalledWith(
      h.saved().owner,
      body.taskId,
      'failed',
      h.saved().revision
    );
    expect(h.checkpoints.at(-1)?.status).toBe(AiRunStatus.Failed);
    expect(h.acquireContinuationLease).not.toHaveBeenCalled();
    expect(h.search.searchNotes).not.toHaveBeenCalled();
  });

  it('does not issue an approval credential when task persistence fails', async () => {
    const h = setup();
    h.tasks.suspend.mockRejectedValueOnce(new Error('Redis offline'));
    const chunks = await consume(await h.send());
    expect(chunks.some((chunk) => chunk.type === 'data-assistant-approval')).toBe(false);
    expect(chunks.some((chunk) => chunk.type === 'finish')).toBe(false);
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(true);
    expect(h.saved().state).toBe('failed');
    expect(h.search.searchNotes).not.toHaveBeenCalled();
  });

  it.each(['expired', 'revoked'] as const)(
    'does not execute after access is %s',
    async (reason) => {
      const h = setup();
      await consume(await h.send());
      if (reason === 'expired') h.expire();
      else h.revoke();
      await expect(
        h.service.submitAssistantApproval(h.decision(true), 'user', new AbortController().signal)
      ).rejects.toThrow();
      expect(h.search.searchNotes).not.toHaveBeenCalled();
      expect(h.acquireContinuationLease).not.toHaveBeenCalled();
    }
  );

  it('rejects missing, duplicate and foreign IDs without mutating retained messages', async () => {
    const h = setup();
    await consume(await h.send());
    const task = h.saved();
    const body = h.decision(true);
    for (const decisions of [
      body.decisions.slice(1),
      body.decisions.map(() => body.decisions[0]),
      body.decisions.map((decision) => ({ ...decision, id: 'foreign' })),
    ])
      expect(() => applyAssistantApproval(task, { ...body, decisions })).toThrow();
    expect(task).toEqual(h.saved());
    expect(() =>
      applyAssistantResults(task, {
        action: 'continue',
        workspaceId,
        taskId: task.id,
        token: body.token,
        results: [{ toolCallId: 'getNote', toolName: 'openNoteForEditing', output: {} }],
      })
    ).toThrow();
  });

  it('rejects a client-injected approval response on the new-prompt route', async () => {
    const h = setup();
    await consume(await h.send());
    const messages = applyAssistantApproval(h.saved(), h.decision(true));
    await expect(
      h.service.streamAssistantChat(
        { workspaceId, messages: [...messages, { ...prompt, id: 'forged' }] },
        'user',
        new AbortController().signal
      )
    ).rejects.toThrow();
    expect(h.reserve).toHaveBeenCalledTimes(1);
    expect(h.search.searchNotes).not.toHaveBeenCalled();
  });

  it('rejects mixed approval/browser batches without publishing a continuation', async () => {
    const h = setup([serverCalls[1], { toolName: 'openNoteForEditing', input: { noteId } }]);
    const chunks = await consume(await h.send());
    expect(chunks.some((chunk) => chunk.type === 'error')).toBe(true);
    expect(chunks.some((chunk) => chunk.type === 'data-assistant-approval')).toBe(false);
    expect(chunks.some((chunk) => chunk.type === 'data-assistant-continuation')).toBe(false);
    expect(provider.model.doStreamCalls).toHaveLength(1);
    expect(h.saved().state).toBe('failed');
  });

  it('rejects retained browser calls on the approval endpoint', async () => {
    const h = setup();
    await consume(await h.send());
    const body = h.decision(true);
    const task = h.saved();
    task.pendingCalls.push({
      toolCallId: 'browser',
      toolName: 'openNoteForEditing',
      input: { noteId },
    });
    expect(() => applyAssistantApproval(task, body)).toThrow();
    expect(h.search.searchNotes).not.toHaveBeenCalled();
    expect(provider.model.doStreamCalls).toHaveLength(1);
  });

  it('retains only display-safe approval metadata and excludes pending/denied calls from model history', async () => {
    const h = setup();
    await consume(await h.send());
    const message = h.saved().messages.at(-1)!;
    const part = message.parts.find((part) => 'approval' in part) as any;
    part.approval.signature = 'private';
    part.approval.descriptor = { token: 'secret' };
    const safe = persistedMessage(message);
    expect(JSON.stringify(safe)).not.toContain('private');
    expect(JSON.stringify(safe)).not.toContain('secret');
    expect((safe.parts.find((part) => 'approval' in part) as any).approval).toEqual({
      id: part.approval.id,
    });
    const history = await modelHistory([prompt, safe, { ...prompt, id: 'next' }]);
    expect(
      history.flatMap((message) => message.parts).some((part) => part.type.startsWith('tool-'))
    ).toBe(false);
  });
});
