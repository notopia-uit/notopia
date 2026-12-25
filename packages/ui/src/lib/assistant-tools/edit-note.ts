import type { Chat } from '@ai-sdk/react';
import type { UIMessage } from 'ai';

import type { AssistantAiBridge } from '../assistant-ai';
import {
  completedAssistantResults,
  type AssistantContinuation,
  type AssistantTaskData,
} from '../assistant-protocol';
import type { AssistantEditorSession } from '../assistant-session';

type Bridge = Pick<AssistantAiBridge, 'prepare' | 'send' | 'review' | 'accept' | 'reject'>;

export class AssistantEditNoteTool<Editor> {
  private bridge?: Bridge;

  constructor(
    private readonly options: {
      chat: Chat<UIMessage>;
      session: AssistantEditorSession<Editor>;
      bridge(editor: Editor): Promise<Bridge>;
    }
  ) {}

  get reviewing() {
    return Boolean(this.bridge);
  }

  async start(message: UIMessage, signal: AbortSignal) {
    const { chat, session } = this.options;
    const target = session.target;
    if (!target) throw new Error('No live editing session is available.');
    const bridge = await this.options.bridge(session.getReadyEditor(target.sessionId));
    signal.throwIfAborted();
    this.bridge = bridge;
    const request = await bridge.prepare(signal);
    await bridge.send(chat, request, message, { body: { noteId: target.noteId } }, signal);
  }

  async continue(
    continuation: AssistantContinuation,
    task: AssistantTaskData | undefined,
    signal: AbortSignal
  ) {
    const { chat, session } = this.options;
    const calls = (chat.lastMessage?.parts ?? []).filter(
      (part) => part.type === 'tool-openNoteForEditing' && part.state === 'input-available'
    );
    if (calls.length > 1) throw new Error('The assistant requested multiple target notes.');
    for (const call of calls) {
      if (
        !('input' in call) ||
        !call.input ||
        typeof call.input !== 'object' ||
        !('noteId' in call.input) ||
        typeof call.input.noteId !== 'string'
      )
        throw new Error('Invalid target note.');
      const target = await session.open(call.input.noteId, signal);
      signal.throwIfAborted();
      if (!this.bridge) {
        const bridge = await this.options.bridge(session.getReadyEditor(target.sessionId));
        signal.throwIfAborted();
        this.bridge = bridge;
      }
      await chat.addToolOutput({
        tool: 'openNoteForEditing',
        toolCallId: call.toolCallId,
        output: { noteId: target.noteId, ready: true },
      });
    }
    if (!session.target || !this.bridge) throw new Error('No live editing session is available.');
    const results = completedAssistantResults(chat.lastMessage);
    const request = await this.bridge.prepare(signal);
    await this.bridge.send(
      chat,
      request,
      undefined,
      {
        body: {
          action: 'continue',
          sessionId: task?.sessionId,
          runId: task?.runId,
          ...continuation,
          expiresAt: undefined,
          results,
          noteId: session.target.noteId,
          documentState: request.documentState,
        },
      },
      signal
    );
  }

  review() {
    this.bridge?.review();
  }

  accept() {
    this.bridge?.accept();
    this.bridge = undefined;
  }

  reject() {
    this.bridge?.reject();
    this.bridge = undefined;
  }
}
