import { describe, expect, it } from 'vitest';

import {
  parseClientResults,
  parseRunCancellation,
  parseChatRequest,
  parseEditorGeneration,
} from '../src/ai/chat-request.dto';

const prompt = { id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Find my notes' }] };

const continuation = {
  taskId: '00000000-0000-4000-8000-000000000111',
  token: 'a'.repeat(43),
  results: [
    {
      toolCallId: 'open-1',
      toolName: 'openNoteForEditing',
      output: { noteId: '00000000-0000-4000-8000-000000000112', ready: true },
    },
  ],
};
const workspace = '00000000-0000-4000-8000-000000000110';
const session = '00000000-0000-4000-8000-000000000113';
const run = '00000000-0000-4000-8000-000000000114';

describe('assistant request protocol', () => {
  it('accepts scoped browser results without replacement history', () => {
    expect(parseClientResults(continuation, workspace, session, run)).toMatchObject({
      ...continuation,
      workspaceId: workspace,
      sessionId: session,
      runId: run,
    });
  });
  it('accepts owner-scoped cancellation without a prompt', () => {
    expect(
      parseRunCancellation({ taskId: continuation.taskId }, workspace, session, run)
    ).toMatchObject({ workspaceId: workspace, sessionId: session, runId: run });
  });
  it('rejects the removed multiplexed assistant flag at the editor boundary', async () => {
    await expect(
      parseEditorGeneration({ messages: [prompt], assistantMode: true })
    ).rejects.toMatchObject({ status: 400 });
  });
  it.each([
    { ...continuation, messages: [prompt] },
    { ...continuation, prompt: 'replace the task' },
    { ...continuation, results: [] },
    { ...continuation, results: [...continuation.results, ...continuation.results] },
    { ...continuation, toolDefinitions: { openNoteForEditing: {} } },
    { action: 'unknown', messages: [prompt] },
  ])('rejects malformed or injected continuation %#', (body) => {
    expect(() => parseClientResults(body, workspace, session, run)).toThrow();
  });
  it('bounds fresh document state before resuming', () => {
    expect(() =>
      parseClientResults(
        { ...continuation, documentState: { content: 'a'.repeat(512001) } },
        workspace,
        session,
        run
      )
    ).toThrow();
  });
});

describe('AI request validation', () => {
  it('accepts existing assistant attachments and BlockNote document state', async () => {
    const body = await parseChatRequest({
      messages: [
        {
          ...prompt,
          parts: [
            ...prompt.parts,
            { type: 'data-attached-note', data: { noteId: '123', name: 'Notes' } },
          ],
          metadata: { documentState: { blocks: [] } },
        },
      ],
      toolDefinitions: {},
    });
    expect(body.messages).toHaveLength(1);
  });
  it.each([
    { messages: [] },
    {
      messages: [
        {
          ...prompt,
          parts: [
            ...prompt.parts,
            { type: 'file', mediaType: 'image/png', url: 'http://localhost/private' },
          ],
        },
      ],
    },
    { messages: [{ ...prompt, role: 'system' }] },
    { messages: [{ ...prompt, parts: [{ type: 'unknown' }] }] },
    { messages: [prompt], workspaceId: 'bad-id' },
    { messages: [prompt], toolDefinitions: { searchNotes: {} } },
    { messages: [{ ...prompt, role: 'assistant' }] },
  ])('rejects invalid input %#', async (body) => {
    await expect(parseChatRequest(body)).rejects.toMatchObject({ status: 400 });
  });
  it('rejects oversized context', async () => {
    await expect(
      parseChatRequest({
        messages: [{ ...prompt, parts: [{ type: 'text', text: 'a'.repeat(512001) }] }],
      })
    ).rejects.toMatchObject({ status: 413 });
  });
});
