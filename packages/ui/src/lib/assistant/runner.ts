import type { Chat } from '@ai-sdk/react';
import type { UIMessage } from 'ai';

import { executeClientActions } from './actions/execute-client-actions';
import { ApprovalContinuation } from './approvals/approval-continuation';
import type { AssistantAiBridge } from './editor/blocknote-bridge';
import type { AssistantEditorSession } from './editor/editor-session';
import {
  completedAssistantResults,
  type AssistantContinuation,
  type AssistantTaskData,
  type AssistantApprovalData,
} from './protocol';

export interface AssistantRunState {
  busy: boolean;
  review: boolean;
  error?: Error;
  phase?: 'running' | 'awaiting-approval' | 'deciding' | 'disconnected';
  approval?: AssistantApprovalData & { messageId: string; expiresAt: number };
}
type Bridge = Pick<AssistantAiBridge, 'prepare' | 'send' | 'review' | 'accept' | 'reject'>;

export class AssistantRunner<Editor> {
  state: AssistantRunState = { busy: false, review: false };
  private task?: AssistantTaskData;
  private continuation?: AssistantContinuation;
  private approvalData?: AssistantApprovalData;
  private approval?: ApprovalContinuation;
  private abort?: AbortController;
  private bridge?: Bridge;
  private deadlineTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private detached = false;
  private currentTask(): AssistantTaskData | undefined {
    return this.task;
  }
  private pendingSegment() {
    return { continuation: this.continuation, approval: this.approvalData };
  }

  constructor(
    private readonly options: {
      chat: Chat<UIMessage>;
      session: AssistantEditorSession<Editor>;
      bridge(editor: Editor): Promise<Bridge>;
      cancel(taskId: string, task?: AssistantTaskData): Promise<void>;
      onChange(state: AssistantRunState): void;
    }
  ) {}

  private update(value: Partial<AssistantRunState>) {
    this.state = { ...this.state, ...value };
    if (!this.disposed) this.options.onChange(this.state);
  }

  activate() {
    this.disposed = false;
  }

  onData(part: { type: string; data: unknown }) {
    if (this.disposed || !this.abort || this.abort.signal.aborted || !this.state.busy) return;
    if (part.type === 'data-assistant-task') {
      const next = part.data as AssistantTaskData;
      if (
        !next ||
        typeof next.taskId !== 'string' ||
        !next.taskId.trim() ||
        typeof next.expiresAt !== 'number' ||
        !Number.isFinite(next.expiresAt)
      )
        throw new Error('The assistant task binding is invalid.');
      if (
        this.task &&
        (next.taskId !== this.task.taskId ||
          next.sessionId !== this.task.sessionId ||
          next.runId !== this.task.runId ||
          next.expiresAt !== this.task.expiresAt)
      )
        throw new Error('The assistant run binding changed.');
      this.task = next;
      clearTimeout(this.deadlineTimer);
      this.deadlineTimer = setTimeout(
        () => {
          void this.stop(new Error('The assistant task timed out.'));
        },
        Math.max(0, this.task.expiresAt - Date.now())
      );
    } else if (part.type === 'data-assistant-approval') {
      const data = part.data as AssistantApprovalData;
      if (
        !this.task ||
        !data ||
        typeof data.approvalId !== 'string' ||
        !data.approvalId.trim() ||
        data.approvalId.length > 200 ||
        this.approvalData ||
        typeof data.preview?.title !== 'string' ||
        typeof data.preview?.description !== 'string' ||
        data.preview.title.length > 200 ||
        data.preview.description.length > 2000
      )
        throw new Error('The live approval preview is invalid.');
      this.approvalData = data;
    } else if (part.type === 'data-assistant-continuation')
      this.continuation = part.data as AssistantContinuation;
  }

  shouldSendApproval(messages: UIMessage[]): boolean {
    if (
      this.disposed ||
      !this.abort ||
      this.abort.signal.aborted ||
      !this.state.busy ||
      !this.approval
    )
      return false;
    try {
      if (!this.approval.shouldSubmit(messages)) return false;
      this.update({ phase: 'deciding' });
      return true;
    } catch (error) {
      this.approval.fail(error instanceof Error ? error : new Error('Invalid approval decision.'));
      return false;
    }
  }

  approvalRequest(messages: UIMessage[], sessionId: string | undefined) {
    if (!this.approval) return undefined;
    if (this.disposed || !this.abort || this.abort.signal.aborted)
      throw new Error('The assistant approval was stopped.');
    if (!sessionId || sessionId !== this.task?.sessionId)
      throw new Error('The approval belongs to another assistant session.');
    return this.approval.request(messages);
  }

  onFinish(result: {
    message: UIMessage;
    isAbort: boolean;
    isDisconnect: boolean;
    isError: boolean;
  }) {
    if (result.isDisconnect) this.detach();
    this.approval?.finish(result.message, result.isAbort || result.isDisconnect || result.isError);
  }

  onError(error: Error) {
    if (error.name === 'TypeError' && /fetch|network|load failed/i.test(error.message))
      this.detach();
    this.approval?.fail(error);
  }

  private detach() {
    this.detached = true;
    this.abort?.abort(new Error('Assistant connection lost.'));
    this.update({
      phase: 'disconnected',
      error: new Error(
        'Connection lost. The server run continues until its deadline. Stop it before sending another prompt.'
      ),
    });
  }

  async submit(message: UIMessage) {
    if (
      this.disposed ||
      this.state.busy ||
      this.state.review ||
      this.state.phase === 'disconnected'
    )
      return;
    const abort = new AbortController();
    const reservedCalls = new Set<string>();
    const previousMessages = new Set(this.options.chat.messages.map((entry) => entry.id));
    this.abort = abort;
    this.detached = false;
    this.task = undefined;
    this.continuation = undefined;
    this.approvalData = undefined;
    this.update({ busy: true, phase: 'running', approval: undefined, error: undefined });
    const { chat, session } = this.options;
    chat.clearError();
    try {
      const initialTarget = session.target;
      if (initialTarget) {
        const bridge = await this.options.bridge(session.getReadyEditor(initialTarget.sessionId));
        abort.signal.throwIfAborted();
        this.bridge = bridge;
        const request = await this.bridge.prepare(abort.signal);
        await this.bridge.send(
          chat,
          request,
          message,
          { body: { noteId: initialTarget.noteId } },
          abort.signal
        );
      } else await chat.sendMessage(message);
      if (chat.error) throw chat.error;
      while (true) {
        abort.signal.throwIfAborted();
        const { continuation, approval: data } = this.pendingSegment();
        if (!continuation && !data) break;
        if (data) {
          if (continuation) throw new Error('Approval cannot be combined with browser actions.');
          const response = chat.lastMessage;
          const task = this.currentTask();
          if (
            !response ||
            response.role !== 'assistant' ||
            previousMessages.has(response.id) ||
            !task?.sessionId ||
            !task.runId
          )
            throw new Error('No fresh live approval response is available.');
          this.approvalData = undefined;
          const approval = new ApprovalContinuation(response, data.approvalId, task, abort.signal);
          this.approval = approval;
          this.update({
            phase: 'awaiting-approval',
            approval: { ...data, messageId: response.id, expiresAt: task.expiresAt },
          });
          await approval.finished;
          abort.signal.throwIfAborted();
          this.approval = undefined;
          if (chat.error) throw chat.error;
          this.update({ phase: 'running', approval: undefined });
          continue;
        }
        if (!continuation) throw new Error('The assistant continuation is missing.');
        this.continuation = undefined;
        const task = this.currentTask();
        if (
          !task ||
          continuation.taskId !== task.taskId ||
          continuation.sessionId !== task.sessionId ||
          continuation.runId !== task.runId ||
          Date.now() >= continuation.expiresAt
        )
          throw new Error('The assistant continuation expired.');
        const response = chat.lastMessage;
        if (!response || response.role !== 'assistant' || previousMessages.has(response.id))
          throw new Error('No fresh assistant action response is available.');
        previousMessages.add(response.id);
        const checkActive = () => {
          abort.signal.throwIfAborted();
          if (this.disposed || this.abort !== abort || this.task !== task)
            throw new Error('The assistant run has changed.');
        };
        await executeClientActions(response, reservedCalls, {
          signal: abort.signal,
          session,
          checkActive,
          prepareEditor: async (editor) => {
            if (!this.bridge) {
              const bridge = await this.options.bridge(editor);
              checkActive();
              this.bridge = bridge;
            }
          },
          submitOutput: (output) => chat.addToolOutput(output),
        });
        if (!session.target || !this.bridge)
          throw new Error('No live editing session is available.');
        const results = completedAssistantResults(chat.lastMessage);
        const request = await this.bridge.prepare(abort.signal);
        await this.bridge.send(
          chat,
          request,
          undefined,
          {
            body: {
              action: 'continue',
              sessionId: this.currentTask()?.sessionId,
              runId: this.currentTask()?.runId,
              ...continuation,
              expiresAt: undefined,
              results,
              noteId: session.target.noteId,
              documentState: request.documentState,
            },
          },
          abort.signal
        );
        if (chat.error) throw chat.error;
      }
      abort.signal.throwIfAborted();
    } catch (error) {
      if (!abort.signal.aborted && !this.disposed)
        this.update({
          error: error instanceof Error ? error : new Error('The assistant task failed.'),
        });
      const task = this.currentTask();
      if (task && !this.detached) {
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
        if (!this.detached) {
          clearTimeout(this.deadlineTimer);
          this.task = undefined;
        }
        this.continuation = undefined;
        this.approval = undefined;
        this.approvalData = undefined;
        if (!this.disposed) {
          if (this.bridge) this.bridge.review();
          this.update({
            busy: false,
            review: !!this.bridge,
            phase: this.detached ? 'disconnected' : undefined,
            approval: undefined,
          });
        }
      }
    }
  }

  async stop(error?: Error) {
    this.detached = false;
    this.abort?.abort();
    this.continuation = undefined;
    this.approvalData = undefined;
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
    this.update({ phase: undefined });
  }

  accept() {
    this.bridge?.accept();
    this.bridge = undefined;
    this.update({ review: false });
  }
  reject() {
    this.bridge?.reject();
    this.bridge = undefined;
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
    this.detached = true;
    this.abort?.abort();
    clearTimeout(this.deadlineTimer);
    this.task = undefined;
    this.continuation = undefined;
    this.approvalData = undefined;
    this.options.session.cancel();
    const stopping = this.options.chat.stop();
    this.reject();
    this.options.session.close();
    this.update({ busy: false, review: false });
    await stopping;
  }
}
