import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { UIMessage } from 'ai';

import type { PendingApproval } from '#/ai/approval/approval.types';
import type {
  AssistantTask,
  PendingClientCall,
  TaskOutcome,
  TaskOwner,
} from '#/ai/assistant-task.types';
import { AiError } from '#/common/ai-error';

import {
  CLAIM_TASK,
  CREATE_TASK,
  FINISH_TASK,
  SUSPEND_TASK,
  REGISTER_APPROVAL,
  READ_APPROVAL,
  CLAIM_APPROVAL,
  CHECK_APPROVAL_EXECUTION,
} from './assistant-task.scripts';
import { UsageService } from './usage.service';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AssistantTaskService {
  constructor(private readonly usage: UsageService) {}

  private encode(value: unknown) {
    const encoded = JSON.stringify(value);
    if (Buffer.byteLength(encoded) > 512000) {
      throw new AiError(413, 'requestTooLarge', 'Assistant task context is too large.');
    }
    return encoded;
  }

  private invalid(): never {
    throw new AiError(
      409,
      'invalidAssistantTask',
      'This assistant task cannot continue. Send a new prompt.'
    );
  }

  async create(
    owner: TaskOwner,
    promptId: string,
    messages: UIMessage[],
    limits: { timeoutMs: number; maxSteps: number },
    deadline = Date.now() + limits.timeoutMs
  ): Promise<AssistantTask> {
    const task: AssistantTask = {
      id: randomUUID(),
      owner,
      promptId,
      messages,
      deadline,
      remainingSteps: limits.maxSteps,
      pendingCalls: [],
      state: 'running',
      revision: 0,
    };
    const created = await this.usage.eval(
      CREATE_TASK,
      [`ai:task:${task.id}`],
      [
        this.encode({ ...task, messages: JSON.stringify(messages), pendingCalls: '[]' }),
        task.deadline,
      ]
    );
    if (created !== 1) this.invalid();
    return task;
  }

  async suspend(
    taskId: string,
    revision: number,
    messages: UIMessage[],
    pendingCalls: PendingClientCall[],
    targetNoteId: string | undefined,
    stepsUsed: number
  ) {
    if (!Number.isSafeInteger(stepsUsed) || !pendingCalls.length) this.invalid();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = await this.usage.eval(
      SUSPEND_TASK,
      [`ai:task:${taskId}`],
      [
        revision,
        this.encode({
          messages: JSON.stringify(messages),
          pendingCalls: JSON.stringify(pendingCalls),
          targetNoteId,
          stepsUsed,
        }),
        hash(token),
      ]
    );
    if (typeof expiresAt !== 'string') this.invalid();
    return { taskId, token, expiresAt: Number(expiresAt) };
  }

  async claim(owner: TaskOwner, taskId: string, token: string): Promise<AssistantTask> {
    const raw = await this.usage.eval(
      CLAIM_TASK,
      [`ai:task:${taskId}`],
      [owner.userId, owner.workspaceId, hash(token), owner.sessionId ?? '', owner.runId ?? '']
    );
    if (typeof raw !== 'string') this.invalid();
    return this.decode(raw);
  }

  private decode(raw: string): AssistantTask {
    const task = JSON.parse(raw) as Omit<
      AssistantTask,
      'messages' | 'pendingCalls' | 'pendingApproval' | 'approvalDecisions'
    > & {
      messages: string;
      pendingCalls: string;
      pendingApproval?: string;
      approvalDecisions?: string;
    };
    // Keep nested JSON opaque to Lua, which changes empty arrays into objects.
    return {
      ...task,
      messages: JSON.parse(task.messages),
      pendingCalls: JSON.parse(task.pendingCalls),
      pendingApproval: task.pendingApproval ? JSON.parse(task.pendingApproval) : undefined,
      approvalDecisions: task.approvalDecisions ? JSON.parse(task.approvalDecisions) : undefined,
    };
  }

  async registerApproval(
    taskId: string,
    revision: number,
    messages: UIMessage[],
    pending: PendingApproval,
    stepsUsed: number
  ) {
    if (
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      !Number.isSafeInteger(stepsUsed) ||
      stepsUsed < 1 ||
      typeof pending.approvalId !== 'string' ||
      !pending.approvalId.trim() ||
      pending.approvalId.length > 200 ||
      typeof pending.toolCallId !== 'string' ||
      !pending.toolCallId.trim() ||
      typeof pending.toolName !== 'string' ||
      !pending.toolName.trim() ||
      typeof pending.preview?.title !== 'string' ||
      !pending.preview.title.trim() ||
      pending.preview.title.length > 200 ||
      typeof pending.preview.description !== 'string' ||
      pending.preview.description.length > 2000
    )
      this.invalid();
    const raw = await this.usage.eval(
      REGISTER_APPROVAL,
      [`ai:task:${taskId}`],
      [
        revision,
        this.encode({
          messages: JSON.stringify(messages),
          pendingApproval: JSON.stringify(pending),
          stepsUsed,
        }),
        pending.approvalId,
      ]
    );
    if (typeof raw !== 'string') this.invalid();
    return this.decode(raw);
  }

  async pendingApproval(
    owner: TaskOwner,
    taskId: string,
    decision?: { approvalId: string; approved: boolean }
  ) {
    const raw = await this.usage.eval(
      READ_APPROVAL,
      [`ai:task:${taskId}`],
      [
        owner.userId,
        owner.workspaceId,
        owner.sessionId ?? '',
        owner.runId ?? '',
        decision?.approvalId ?? '',
        String(decision?.approved ?? false),
      ]
    );
    if (raw === 'approvalAlreadyApplied' || raw === 'approvalDecisionConflict')
      throw new AiError(409, raw, 'This approval decision has already been consumed.');
    if (typeof raw !== 'string')
      throw new AiError(409, 'approvalNotPending', 'No approval is available for continuation.');
    return this.decode(raw);
  }

  async assertApprovalExecution(task: AssistantTask, toolCallId: string) {
    const pending = task.pendingApproval;
    if (!pending) this.invalid();
    const allowed = await this.usage.eval(
      CHECK_APPROVAL_EXECUTION,
      [`ai:task:${task.id}`],
      [
        task.owner.userId,
        task.owner.workspaceId,
        task.owner.sessionId ?? '',
        task.owner.runId ?? '',
        task.revision,
        pending.approvalId,
        toolCallId,
      ]
    );
    if (allowed !== 1) this.invalid();
  }

  async claimApproval(
    owner: TaskOwner,
    taskId: string,
    revision: number,
    approvalId: string,
    approved: boolean
  ) {
    if (
      !Number.isSafeInteger(revision) ||
      typeof approved !== 'boolean' ||
      !approvalId.trim() ||
      approvalId.length > 200
    )
      this.invalid();
    const raw = await this.usage.eval(
      CLAIM_APPROVAL,
      [`ai:task:${taskId}`],
      [
        owner.userId,
        owner.workspaceId,
        owner.sessionId ?? '',
        owner.runId ?? '',
        revision,
        approvalId,
        String(approved),
      ]
    );
    if (raw === 'approvalAlreadyApplied' || raw === 'approvalDecisionConflict') {
      throw new AiError(409, raw, 'This approval decision has already been consumed.');
    }
    if (typeof raw !== 'string')
      throw new AiError(409, 'approvalNotPending', 'No approval is available for continuation.');
    return this.decode(raw);
  }

  async finish(
    owner: TaskOwner,
    taskId: string,
    outcome: TaskOutcome,
    revision?: number
  ): Promise<void> {
    const result = await this.usage.eval(
      FINISH_TASK,
      [`ai:task:${taskId}`],
      [
        owner.userId,
        owner.workspaceId,
        outcome,
        owner.sessionId ?? '',
        owner.runId ?? '',
        revision ?? '',
      ]
    );
    if (result !== 1) this.invalid();
  }
}
