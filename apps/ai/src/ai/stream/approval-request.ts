import type { ToolSet, UIMessageChunk } from 'ai';

import type { PendingApproval } from '../approval/approval.types';

export class ApprovalRequest {
  private readonly chunks: UIMessageChunk[] = [];
  private readonly calls = new Set<string>();
  private readonly inputs = new Map<string, { toolName: string; input: unknown }>();
  pending?: PendingApproval;

  constructor(private readonly tools: ToolSet) {}

  collect(chunk: UIMessageChunk): boolean {
    if (chunk.type === 'tool-input-start' && this.tools[chunk.toolName]?.needsApproval === true) {
      this.calls.add(chunk.toolCallId);
    } else if (chunk.type === 'tool-input-delta' && this.calls.has(chunk.toolCallId)) {
      // Input deltas stay private until the complete approval is persisted.
    } else if (
      chunk.type === 'tool-input-available' &&
      this.tools[chunk.toolName]?.needsApproval === true
    ) {
      this.calls.add(chunk.toolCallId);
      this.inputs.set(chunk.toolCallId, { toolName: chunk.toolName, input: chunk.input });
    } else if (chunk.type === 'tool-approval-request') {
      const call = this.inputs.get(chunk.toolCallId);
      if (this.pending || !call)
        throw new Error('Exactly one supported backend approval is allowed per round');
      this.pending = {
        approvalId: chunk.approvalId,
        toolCallId: chunk.toolCallId,
        ...call,
        preview: {
          title: call.toolName,
          description: 'Review this backend tool call before execution.',
        },
      };
    } else {
      return false;
    }
    this.chunks.push(chunk);
    return true;
  }

  validate(hasBrowserActions: boolean) {
    if (this.pending) {
      if (hasBrowserActions || this.inputs.size !== 1)
        throw new Error('Backend approval cannot be combined with another pending action');
    } else if (this.chunks.length) {
      throw new Error('Backend approval request was incomplete');
    }
  }

  publish(controller: ReadableStreamDefaultController<UIMessageChunk>) {
    if (!this.pending) throw new Error('No backend approval is pending');
    controller.enqueue({
      type: 'data-assistant-approval',
      data: { approvalId: this.pending.approvalId, preview: this.pending.preview },
      transient: true,
    });
    for (const chunk of this.chunks) controller.enqueue(chunk);
  }
}
