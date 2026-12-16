import { lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from 'ai';

import type { AssistantTaskData } from '../protocol';
import { approvalDecision, assertApprovalResolved, pendingApproval } from './approval-response';
import type { ApprovalDecision } from './approval-response';

export class ApprovalContinuation {
  private readonly pending;
  private readonly completion = Promise.withResolvers<void>();
  private stage: 'waiting' | 'deciding' | 'finished' = 'waiting';
  private sent = false;
  private decision?: ApprovalDecision;
  readonly finished = this.completion.promise;

  constructor(
    message: UIMessage,
    approvalId: string,
    private readonly task: AssistantTaskData,
    private readonly signal: AbortSignal
  ) {
    this.pending = pendingApproval(message, approvalId);
    signal.throwIfAborted();
    signal.addEventListener('abort', this.aborted, { once: true });
  }

  private readonly aborted = () => this.fail(new Error('The assistant approval was stopped.'));

  private checkActive() {
    this.signal.throwIfAborted();
    if (Date.now() >= this.task.expiresAt) throw new Error('The assistant approval expired.');
  }

  shouldSubmit(messages: UIMessage[]): boolean {
    if (this.stage !== 'waiting') return false;
    this.checkActive();
    if (!lastAssistantMessageIsCompleteWithApprovalResponses({ messages })) return false;
    this.decision = approvalDecision(messages.at(-1), this.pending, this.task);
    this.stage = 'deciding';
    return true;
  }

  request(messages: UIMessage[]) {
    this.checkActive();
    if (this.stage !== 'deciding' || this.sent)
      throw new Error('The approval decision was already submitted.');
    const decision = approvalDecision(messages.at(-1), this.pending, this.task);
    if (decision.approved !== this.decision?.approved)
      throw new Error('The approval decision changed during submission.');
    this.sent = true;
    return decision;
  }

  finish(message: UIMessage | undefined, failed: boolean) {
    if (this.stage !== 'deciding') return;
    try {
      this.checkActive();
      if (failed || !this.sent) throw new Error('The approval continuation failed.');
      assertApprovalResolved(message, this.pending);
      this.stage = 'finished';
      this.signal.removeEventListener('abort', this.aborted);
      this.completion.resolve();
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error('The approval continuation failed.'));
    }
  }

  fail(error: Error) {
    if (this.stage === 'finished') return;
    this.stage = 'finished';
    this.signal.removeEventListener('abort', this.aborted);
    this.completion.reject(error);
  }
}
