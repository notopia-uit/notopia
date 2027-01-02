import { Chat } from '@ai-sdk/react';
import { BlockNoteEditor, BlockNoteSchema } from '@blocknote/core';
import { withCollaboration } from '@blocknote/core/yjs';
import { createReactInlineMathSpec, createReactMathBlockSpec } from '@blocknote/math-block';
import { BlockNoteViewRaw } from '@blocknote/react';
import { AIExtension } from '@blocknote/xl-ai';
import type { UIMessageChunk } from 'ai';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as Y from 'yjs';

import { AssistantAiBridge } from '../../src/lib/assistant-ai';
import { savedChatMessages } from '../../src/lib/assistant-history';
import { AssistantRunner } from '../../src/lib/assistant-runner';
import { AssistantEditorSession } from '../../src/lib/assistant-session';
import { verifySessionQueries } from './assistant-session-queries';

const mathTable = String.raw`<table><tr><th>Best</th></tr><tr><td><math display="inline"><semantics><mrow/><annotation encoding="application/x-tex">O(n \log n)</annotation></semantics></math></td></tr></table>`;

try {
  const doc = new Y.Doc();
  const schema = BlockNoteSchema.create().extend({
    blockSpecs: { mathBlock: createReactMathBlockSpec() },
    inlineContentSpecs: { math: createReactInlineMathSpec() },
  });
  const editor = BlockNoteEditor.create(
    withCollaboration({
      schema,
      collaboration: {
        fragment: doc.getXmlFragment('prosemirror'),
        user: { name: 'Test', color: '#111111' },
      },
      extensions: [AIExtension({})],
    })
  );
  const editorRoot = createRoot(document.getElementById('editor')!);
  flushSync(() => editorRoot.render(createElement(BlockNoteViewRaw, { editor })));
  editor.replaceBlocks(editor.document, [{ id: 'base', type: 'paragraph', content: 'Original' }]);
  const remote = new Y.Doc();
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc));
  const collaborator = BlockNoteEditor.create(
    withCollaboration({
      schema,
      collaboration: {
        fragment: remote.getXmlFragment('prosemirror'),
        user: { name: 'Remote', color: '#222222' },
      },
    })
  );
  const second = document.createElement('div');
  document.body.append(second);
  const collaboratorRoot = createRoot(second);
  flushSync(() =>
    collaboratorRoot.render(createElement(BlockNoteViewRaw, { editor: collaborator }))
  );
  doc.on('update', (update: Uint8Array) => Y.applyUpdate(remote, update));
  remote.on('update', (update: Uint8Array) => Y.applyUpdate(doc, update));
  const bridge = new AssistantAiBridge(editor as any);
  await bridge.prepare(new AbortController().signal);
  editor.updateBlock('base', { content: 'AI changed' });
  collaborator.insertBlocks(
    [{ id: 'remote', type: 'paragraph', content: 'Collaborator kept' }],
    'base',
    'after'
  );
  bridge.review();
  bridge.reject();
  const rejected = JSON.stringify(editor.document);
  if (
    !rejected.includes('Original') ||
    !rejected.includes('Collaborator kept') ||
    rejected.includes('AI changed')
  )
    throw new Error(`Reject lost edits: ${rejected}`);
  await bridge.prepare(new AbortController().signal);
  editor.updateBlock('base', { content: 'Accepted change' });
  bridge.review();
  bridge.accept();
  const accepted = JSON.stringify(collaborator.document);
  if (!accepted.includes('Accepted change') || !accepted.includes('Collaborator kept'))
    throw new Error(`Accept did not merge: ${accepted}`);
  let runner: AssistantRunner<any>;
  let requests = 0;
  const task = { taskId: 'test-task', expiresAt: Date.now() + 60000 };
  const session = new AssistantEditorSession<any>((target) => {
    if (target) queueMicrotask(() => session.ready(target.sessionId, editor));
  });
  const chat = new Chat({
    onData: (part) => runner.onData(part),
    sendAutomaticallyWhen: () => false,
    transport: {
      reconnectToStream: () => Promise.resolve(null),
      sendMessages: () => {
        requests++;
        const input = JSON.stringify({
          operations: [
            { type: 'update', id: 'base$', block: '<p>Streamed change</p>' },
            {
              type: 'add',
              referenceId: 'base$',
              position: 'after',
              blocks: [
                mathTable,
                '<math display="block"><semantics><mrow/><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math>',
              ],
            },
          ],
        });
        const chunks: any[] =
          requests === 1
            ? [
                { type: 'data-assistant-task', data: task, transient: true },
                { type: 'start', messageId: 'open' },
                {
                  type: 'tool-input-available',
                  toolName: 'openNoteForEditing',
                  toolCallId: 'open',
                  input: { noteId: 'note' },
                },
                { type: 'finish', finishReason: 'tool-calls' },
                {
                  type: 'data-assistant-continuation',
                  data: { ...task, token: 'one' },
                  transient: true,
                },
              ]
            : requests === 2
              ? [
                  { type: 'start', messageId: 'edit' },
                  {
                    type: 'tool-input-start',
                    toolName: 'applyDocumentOperations',
                    toolCallId: 'edit',
                  },
                  {
                    type: 'tool-input-delta',
                    toolCallId: 'edit',
                    inputTextDelta: input.slice(0, 45),
                  },
                  { type: 'tool-input-delta', toolCallId: 'edit', inputTextDelta: input.slice(45) },
                  {
                    type: 'tool-input-available',
                    toolName: 'applyDocumentOperations',
                    toolCallId: 'edit',
                    input: JSON.parse(input),
                  },
                  { type: 'finish', finishReason: 'tool-calls' },
                  {
                    type: 'data-assistant-continuation',
                    data: { ...task, token: 'two' },
                    transient: true,
                  },
                ]
              : [
                  { type: 'start', messageId: 'done' },
                  { type: 'text-start', id: 'done-text' },
                  { type: 'text-delta', id: 'done-text', delta: 'Done' },
                  { type: 'text-end', id: 'done-text' },
                  { type: 'finish', finishReason: 'stop' },
                ];
        return Promise.resolve(
          new ReadableStream({
            async start(controller) {
              for (const chunk of chunks) {
                controller.enqueue(chunk);
                await new Promise((r) => setTimeout(r, 5));
              }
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
    bridge: (editor) => Promise.resolve(new AssistantAiBridge(editor)),
    cancel: async () => {},
    onChange: () => {},
  });
  await runner.submit({ id: 'prompt', role: 'user', parts: [{ type: 'text', text: 'Edit note' }] });
  if (runner.state.error) throw runner.state.error;
  if (requests !== 3 || !JSON.stringify(editor.document).includes('Streamed change'))
    throw new Error(`Streaming did not execute: ${requests} ${JSON.stringify(editor.document)}`);
  const table = editor.document.find((block) => block.type === 'table');
  const cell = table?.content.rows[1]?.cells[0];
  const equation = editor.document.find((block) => block.type === 'mathBlock');
  if (
    cell?.content[0]?.type !== 'math' ||
    cell.content[0].content !== String.raw`O(n \log n)` ||
    equation?.content[0]?.text !== 'E = mc^2'
  )
    throw new Error(`Streaming did not create math nodes: ${JSON.stringify(editor.document)}`);
  collaborator.insertBlocks(
    [{ id: 'remote2', type: 'paragraph', content: 'Concurrent streaming collaborator' }],
    'remote',
    'after'
  );
  runner.reject();
  const streamedReject = JSON.stringify(editor.document);
  if (
    streamedReject.includes('Streamed change') ||
    streamedReject.includes('"mathBlock"') ||
    streamedReject.includes('"table"') ||
    !streamedReject.includes('Concurrent streaming collaborator')
  )
    throw new Error('Streamed rejection lost collaborator data');
  const stopping = new AbortController();
  const queuedRequest = await bridge.prepare(stopping.signal);
  const queuedDelete = queuedRequest.streamTools
    .find((tool: any) => tool.name === 'delete')!
    .executor();
  stopping.abort();
  bridge.reject();
  let rejectedLateDelete = false;
  try {
    await queuedDelete.execute({
      operation: { type: 'delete', id: 'remote2' },
      isUpdateToPreviousOperation: false,
      isPossiblyPartial: false,
      metadata: {},
    });
  } catch {
    rejectedLateDelete = true;
  }
  if (
    !rejectedLateDelete ||
    !JSON.stringify(editor.document).includes('Concurrent streaming collaborator')
  )
    throw new Error('Queued delete mutated after Stop/reject');
  if (chat.messages.some((message) => message.parts.length === 0))
    throw new Error('Continuation left an empty history message');
  const beforeHydration = Y.encodeStateAsUpdate(doc);
  let historyWork = 0;
  const historical = new Chat({
    messages: savedChatMessages([
      {
        messageId: 'saved-edit',
        role: 'assistant',
        parts: [
          {
            type: 'tool-openNoteForEditing',
            toolCallId: 'old-open',
            state: 'input-available',
            input: { noteId: 'note' },
          },
          {
            type: 'tool-applyDocumentOperations',
            toolCallId: 'old-edit',
            state: 'input-available',
            input: { operations: [] },
          },
          { type: 'data-assistant-continuation', data: { token: 'old-ticket' } },
        ],
      },
    ] as never),
    sendAutomaticallyWhen: () => false,
    transport: {
      reconnectToStream: () => Promise.resolve(null),
      sendMessages: () => {
        historyWork++;
        return Promise.reject(new Error('History sent a request'));
      },
    },
  });
  const historicalRunner = new AssistantRunner({
    chat: historical,
    session: new AssistantEditorSession<any>((target) => {
      if (target) historyWork++;
    }),
    bridge: () => {
      historyWork++;
      return Promise.resolve(bridge);
    },
    cancel: () => {
      historyWork++;
      return Promise.resolve();
    },
    onChange: () => {},
  });
  historical.messages = [...historical.messages];
  await historicalRunner.dispose();
  const afterHydration = Y.encodeStateAsUpdate(doc);
  if (historyWork || beforeHydration.toString() !== afterHydration.toString())
    throw new Error('Saved history executed tools or changed the collaborative document');

  const ai = editor.getExtension(AIExtension)!;
  ai.openAIMenuAtBlock('base');
  const stream = new TransformStream<UIMessageChunk>();
  const writer = stream.writable.getWriter();
  const writing = ai.invokeAI({
    userPrompt: 'Add a table with inline LaTeX',
    deleteEmptyCursorBlock: false,
    transport: {
      reconnectToStream: () => Promise.resolve(null),
      sendMessages: () => Promise.resolve(stream.readable),
    },
  });
  await writer.write({ type: 'start', messageId: 'builtin-edit' });
  await writer.write({ type: 'reasoning-start', id: 'plan' });
  await writer.write({ type: 'reasoning-delta', id: 'plan', delta: 'Preparing table' });
  const status = () => {
    const state = ai.store.state.aiMenuState;
    return state === 'closed' ? state : state.status;
  };
  if (status() !== 'thinking' || editor.document.some((block) => block.type === 'table'))
    throw new Error('Reasoning alone changed the document or opened review');
  await writer.write({ type: 'reasoning-end', id: 'plan' });
  const toolName = 'applyDocumentOperations';
  const toolCallId = 'builtin-table';
  const input = {
    operations: [{ type: 'add', referenceId: 'base$', position: 'after', blocks: [mathTable] }],
  };
  const json = JSON.stringify(input);
  const split = json.indexOf('application/x-tex') + 8;
  await writer.write({ type: 'tool-input-start', toolName, toolCallId });
  await writer.write({
    type: 'tool-input-delta',
    toolCallId,
    inputTextDelta: json.slice(0, split),
  });
  await writer.write({ type: 'tool-input-delta', toolCallId, inputTextDelta: json.slice(split) });
  await writer.write({ type: 'tool-input-available', toolName, toolCallId, input });
  const tableMath = () =>
    editor.document.find((block) => block.type === 'table')?.content.rows[1]?.cells[0]?.content[0];
  if (tableMath()?.type !== 'math') {
    await new Promise<void>((resolve) => {
      const unsubscribe = editor.onChange(() => {
        if (tableMath()?.type !== 'math') return;
        unsubscribe();
        resolve();
      });
    });
  }
  if (status() === 'user-reviewing') throw new Error('Review opened before the stream finished');
  await writer.write({ type: 'finish', finishReason: 'tool-calls' });
  await writer.close();
  await writing;
  if (status() !== 'user-reviewing' || !editor.domElement?.querySelector('td math'))
    throw new Error(`Built-in AI did not render inline LaTeX: ${status()}`);
  ai.rejectChanges();

  const beforeMalformed = JSON.stringify(editor.document);
  ai.openAIMenuAtBlock('base');
  const malformedInput = { operations: JSON.stringify(input.operations) };
  await ai.invokeAI({
    userPrompt: 'Add a table with inline LaTeX',
    deleteEmptyCursorBlock: false,
    transport: {
      reconnectToStream: () => Promise.resolve(null),
      sendMessages: () =>
        Promise.resolve(
          new ReadableStream<UIMessageChunk>({
            start(controller) {
              controller.enqueue({ type: 'start', messageId: 'malformed-edit' });
              controller.enqueue({
                type: 'tool-input-start',
                toolName,
                toolCallId,
              });
              controller.enqueue({
                type: 'tool-input-delta',
                toolCallId,
                inputTextDelta: JSON.stringify(malformedInput),
              });
              controller.enqueue({
                type: 'tool-input-available',
                toolName,
                toolCallId,
                input: malformedInput,
              });
              controller.enqueue({ type: 'finish', finishReason: 'tool-calls' });
              controller.close();
            },
          })
        ),
    },
  });
  if (status() !== 'error' || JSON.stringify(editor.document) !== beforeMalformed)
    throw new Error(`Malformed operations were not rejected without changes: ${status()}`);
  ai.rejectChanges();

  await verifySessionQueries();
  const { verifySessionView } = await import('./assistant-sessions-view');
  await verifySessionView();
  document.getElementById('result')!.textContent = JSON.stringify({
    passed: true,
    historyHydrationWrites: historyWork,
    requests,
    rejected: JSON.parse(rejected),
    accepted: JSON.parse(accepted),
    streamedReject: JSON.parse(streamedReject),
  });
} catch (error) {
  document.getElementById('result')!.textContent = String(error) + '\n' + (error as Error).stack;
}
