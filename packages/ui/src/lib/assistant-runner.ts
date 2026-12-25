import type { Chat } from '@ai-sdk/react';
import type { UIMessage } from 'ai';

import type { AssistantAiBridge } from './assistant-ai';
import {
  type AssistantApproval,
  type AssistantApprovalDecision,
  type AssistantContinuation,
  type AssistantTaskData,
  type AssistantMoveResult,
} from './assistant-protocol';
import type { AssistantEditorSession } from './assistant-session';
import { AssistantEditNoteTool } from './assistant-tools/edit-note';

export interface AssistantRunState {
  busy: boolean;
  review: boolean;
  approvalIds?: string[];
  error?: Error;
}
type Bridge = Pick<AssistantAiBridge, 'prepare' | 'send' | 'review' | 'accept' | 'reject'>;

export class AssistantRunner<Editor> {
  state: AssistantRunState = { busy: false, review: false };
  private task?: AssistantTaskData;
  private continuation?: AssistantContinuation;
  private approval?: AssistantApproval;
  private approvalWait?: {
    total: number;
    remaining: Set<string>;
    decisions: AssistantApprovalDecision[];
    resolve(decisions: AssistantApprovalDecision[]): void;
    reject(error: unknown): void;
  };
  private abort?: AbortController;
  private readonly editorTool: AssistantEditNoteTool<Editor>;
  private deadlineTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private currentTask(): AssistantTaskData | undefined {
    return this.task;
  }

  constructor(
    private readonly options: {
      chat: Chat<UIMessage>;
      session: AssistantEditorSession<Editor>;
      bridge(editor: Editor): Promise<Bridge>;
      moveNote?(
        call: { toolCallId: string; input: unknown },
        signal: AbortSignal
      ): Promise<AssistantMoveResult>;
      cancel(taskId: string, task?: AssistantTaskData): Promise<void>;
      onChange(state: AssistantRunState): void;
    }
  ) {
    this.editorTool = new AssistantEditNoteTool(options);
  }

  private update(value: Partial<AssistantRunState>) {
    this.state = { ...this.state, ...value };
    if (!this.disposed) this.options.onChange(this.state);
  }

  activate() {
    this.disposed = false;
  }

  onData(part: { type: string; data: unknown }) {
    if (this.disposed || this.abort?.signal.aborted) return;
    if (part.type === 'data-assistant-task') {
      this.task = part.data as AssistantTaskData;
      clearTimeout(this.deadlineTimer);
      this.deadlineTimer = setTimeout(
        () => {
          void this.stop(new Error('The assistant task timed out.'));
        },
        Math.max(0, this.task.expiresAt - Date.now())
      );
    } else if (part.type === 'data-assistant-continuation')
      this.continuation = part.data as AssistantContinuation;
    else if (part.type === 'data-assistant-approval')
      this.approval = part.data as AssistantApproval;
  }

  async respondToApproval(id: string, approved: boolean) {
    const wait = this.approvalWait;
    if (this.disposed || this.abort?.signal.aborted || !wait?.remaining.delete(id)) return;
    try {
      await this.options.chat.addToolApprovalResponse({ id, approved });
      if (this.abort?.signal.aborted || this.approvalWait !== wait) return;
      wait.decisions.push({ id, approved });
      this.update({ approvalIds: [...wait.remaining] });
      if (wait.decisions.length === wait.total) wait.resolve(wait.decisions);
    } catch (error) {
      wait.reject(error);
    }
  }

  private async submitApproval(approval: AssistantApproval, signal: AbortSignal) {
    const { chat } = this.options;
    const task = this.currentTask();
    if (
      !task ||
      approval.taskId !== task.taskId ||
      Date.now() >= approval.expiresAt ||
      approval.expiresAt !== task.expiresAt ||
      !approval.approvalIds.length ||
      new Set(approval.approvalIds).size !== approval.approvalIds.length
    )
      throw new Error('The assistant approval expired or is invalid.');
    const pending = (chat.lastMessage?.parts ?? []).flatMap((part) =>
      'state' in part && part.state === 'approval-requested' && 'approval' in part
        ? [part.approval.id]
        : []
    );
    if (
      pending.length !== approval.approvalIds.length ||
      approval.approvalIds.some((id) => !pending.includes(id))
    )
      throw new Error('The approval requests do not match the live assistant message.');
    const aborted = () => this.approvalWait?.reject(signal.reason);
    try {
      const decisions = await new Promise<AssistantApprovalDecision[]>((resolve, reject) => {
        this.approvalWait = {
          total: approval.approvalIds.length,
          remaining: new Set(approval.approvalIds),
          decisions: [],
          resolve,
          reject,
        };
        signal.addEventListener('abort', aborted, { once: true });
        signal.throwIfAborted();
        this.update({ approvalIds: approval.approvalIds });
      });
      signal.throwIfAborted();
      this.update({ approvalIds: undefined });
      await chat.sendMessage(undefined, {
        body: {
          taskId: approval.taskId,
          token: approval.token,
          decisions,
          sessionId: task.sessionId,
          runId: task.runId,
        },
      });
      if (chat.error) throw chat.error;
    } finally {
      signal.removeEventListener('abort', aborted);
      this.approvalWait = undefined;
      this.update({ approvalIds: undefined });
    }
  }

  async submit(message: UIMessage) {
    if (this.disposed || this.state.busy || this.state.review) return;
    const abort = new AbortController();
    this.abort = abort;
    this.task = undefined;
    this.continuation = undefined;
    this.approval = undefined;
    this.update({ busy: true, error: undefined });
    const { chat, session } = this.options;
    chat.clearError();
    try {
      const initialTarget = session.target;
      if (initialTarget) {
        await this.editorTool.start(message, abort.signal);
      } else await chat.sendMessage(message);
      if (chat.error) throw chat.error;
      while (this.approval || this.continuation) {
        abort.signal.throwIfAborted();
        if (this.approval) {
          const approval = this.approval;
          this.approval = undefined;
          await this.submitApproval(approval, abort.signal);
          continue;
        }
        const continuation = this.continuation as AssistantContinuation | undefined;
        if (!continuation) break;
        this.continuation = undefined;
        this.approval = undefined;
        if (
          continuation.taskId !== this.currentTask()?.taskId ||
          Date.now() >= continuation.expiresAt
        )
          throw new Error('The assistant continuation expired.');
        const parts = chat.lastMessage?.parts ?? [];
        const moveCalls = parts.filter(
          (part) =>
            part.type === 'tool-moveNote' && 'state' in part && part.state === 'input-available'
        );
        if (moveCalls.length) {
          const call = moveCalls[0];
          const otherPending = parts.some(
            (part) =>
              'state' in part &&
              (part.state === 'approval-requested' ||
                (part.state === 'input-available' && part.type !== 'tool-moveNote'))
          );
          if (
            moveCalls.length !== 1 ||
            otherPending ||
            !call ||
            !('input' in call) ||
            !('toolCallId' in call) ||
            typeof call.toolCallId !== 'string'
          )
            throw new Error('A move must be the only pending assistant operation.');
          if (!this.options.moveNote) throw new Error('The workspace move tool is unavailable.');
          const result = await this.options.moveNote(
            { toolCallId: call.toolCallId, input: call.input },
            abort.signal
          );
          abort.signal.throwIfAborted();
          await chat.addToolOutput({
            tool: 'moveNote',
            toolCallId: result.toolCallId,
            output: result.output,
          });
          abort.signal.throwIfAborted();
          await chat.sendMessage(undefined, {
            body: {
              action: 'continue',
              taskId: continuation.taskId,
              token: continuation.token,
              sessionId: this.currentTask()?.sessionId,
              runId: this.currentTask()?.runId,
              results: [result],
            },
          });
        } else {
          await this.editorTool.continue(continuation, this.currentTask(), abort.signal);
        }
        if (chat.error) throw chat.error;
      }
      abort.signal.throwIfAborted();
    } catch (error) {
      if (!abort.signal.aborted && !this.disposed)
        this.update({
          error: error instanceof Error ? error : new Error('The assistant task failed.'),
        });
      const task = this.currentTask();
      if (task) {
        try {
          await this.options.cancel(task.taskId, task);
        } catch (cancelError) {
          this.update({
            error: new Error(`Could not cancel the assistant task: ${String(cancelError)}`),
          });
        }
      }
    } finally {
      if (this.abort === abort) {
        clearTimeout(this.deadlineTimer);
        this.task = undefined;
        this.continuation = undefined;
        if (!this.disposed) {
          this.editorTool.review();
          this.update({ busy: false, review: this.editorTool.reviewing, approvalIds: undefined });
        }
      }
    }
  }

  async stop(error?: Error) {
    this.abort?.abort();
    this.continuation = undefined;
    this.approval = undefined;
    this.update({ approvalIds: undefined });
    clearTimeout(this.deadlineTimer);
    this.options.session.cancel();
    const task = this.task;
    this.task = undefined;
    await this.options.chat.stop();
    if (error) this.update({ error });
    if (task) {
      const id = task.taskId;
      try {
        await this.options.cancel(id, task);
      } catch (cause) {
        this.update({ error: new Error(`Could not cancel the assistant task: ${String(cause)}`) });
      }
    }
  }

  accept() {
    this.editorTool.accept();
    this.update({ review: false });
  }
  reject() {
    this.editorTool.reject();
    this.update({ review: false });
  }
  clearError() {
    this.options.chat.clearError();
    this.update({ error: undefined });
  }
  close() {
    if (this.state.busy || this.state.review) return;
    this.options.session.close();
    this.update({ busy: false, review: false });
  }
  async dispose() {
    this.disposed = true;
    const stopping = this.stop();
    this.reject();
    this.options.session.close();
    this.update({ busy: false, review: false });
    await stopping;
  }
}
