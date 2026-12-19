import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { getRun, resumeHook } from 'workflow/api';
import { HookNotFoundError } from 'workflow/errors';

import { applyApprovalDecision } from '../ai/approval/approval-response';
import { applyAssistantResults } from '../ai/assistant-results';
import type { AssistantTask } from '../ai/assistant-task.types';
import type { AssistantApprovalBody } from '../ai/chat-request.dto';
import type { AssistantContinuationBody } from '../ai/chat-request.dto';
import { AuthorizationService } from '../authorization/authorization.service';
import { BillingService } from '../billing/billing.service';
import { AiError } from '../common/ai-error';
import { AiRunStatus, WorkflowBindingPhase } from '../database/entities/ai-run.entity';
import { AiRunEntity } from '../database/entities/ai-run.entity';
import { SessionRunsService, type RunBinding } from '../sessions/session-runs.service';
import { SessionCapability, SessionsService } from '../sessions/sessions.service';
import { UsageService } from '../usage/usage.service';
import type {
  AssistantOwner,
  AssistantSignal,
  AssistantWait,
  AssistantWorkflowInput,
} from './assistant-state';
import {
  assistantBoundaryNamespace,
  assistantDecisionNamespace,
  assistantStopToken,
  assistantWaitNamespace,
} from './assistant-state';
import { assistantSegmentStream, readPrivateContext } from './assistant-stream';
import { assistantWorkflow } from './assistant.workflow';
import { RunBindingService } from './run-binding.service';

@Injectable()
export class AssistantOrchestrationService {
  constructor(
    private readonly database: DataSource,
    private readonly bindings: RunBindingService,
    private readonly runs: SessionRunsService,
    private readonly sessions: SessionsService,
    private readonly authorization: AuthorizationService,
    private readonly billing: BillingService,
    private readonly usage: UsageService
  ) {}

  private enabled() {
    if (process.env.NOTOPIA_AI_WORKFLOW_ENABLED !== 'true')
      throw new AiError(409, 'invalidTaskState', 'Workflow is not enabled.');
  }

  requireAdmissions() {
    this.enabled();
    if (process.env.NOTOPIA_AI_WORKFLOW_ADMISSIONS !== 'true')
      throw new AiError(503, 'invalidTaskState', 'Assistant admissions are paused.');
  }

  async admissionFailed(binding: import('../sessions/session-runs.service').RunBinding) {
    const run = await this.database.manager.findOneBy(AiRunEntity, {
      id: binding.owner.runId,
      sessionId: binding.owner.sessionId,
    });
    if (run && !run.workflowPhase)
      await this.runs.checkpoint(binding, [], AiRunStatus.Failed, undefined, 'admissionFailed');
  }

  private async authorize(owner: AssistantOwner) {
    this.enabled();
    await this.sessions.authorize(owner.userId, owner.workspaceId, SessionCapability.Write);
    const permissions = await this.authorization.permissions(owner.userId, owner.workspaceId);
    if (!permissions.canRead || !permissions.canWrite)
      throw new AiError(403, 'forbidden', 'Workspace write access is required.');
    await this.runs.controlBinding(owner);
  }

  async start(binding: RunBinding, input: AssistantWorkflowInput, signal: AbortSignal) {
    await this.usage.throttle(input.owner.userId);
    await this.authorize(input.owner);
    if (
      binding.owner.userId !== input.owner.userId ||
      binding.owner.workspaceId !== input.owner.workspaceId ||
      binding.owner.sessionId !== input.owner.sessionId ||
      binding.owner.runId !== input.owner.runId ||
      binding.deadline !== input.deadline ||
      !Number.isInteger(input.remainingSteps) ||
      input.remainingSteps < 1 ||
      input.remainingSteps > 20
    )
      throw new AiError(400, 'invalidAiRequest', 'Invalid durable admission context.');
    const messages = await this.runs.history(binding);
    if (!messages.some((message) => message.role === 'user' && message.id === input.promptId))
      throw new AiError(400, 'invalidAiRequest', 'The admitted prompt is unavailable.');
    const initial: AssistantWorkflowInput = {
      owner: { ...binding.owner, sessionId: input.owner.sessionId, runId: input.owner.runId },
      promptId: input.promptId,
      messages,
      deadline: binding.deadline,
      remainingSteps: input.remainingSteps,
      targetNoteId: input.targetNoteId,
      toolDefinitions: input.toolDefinitions,
      streamOffset: 0,
    };
    if (Buffer.byteLength(JSON.stringify(initial), 'utf8') > 512000)
      throw new AiError(413, 'invalidAiRequest', 'The admitted context is too large.');
    signal.throwIfAborted();
    let run = await this.bindings.markWorkflowManaged(binding);
    if (run.workflowPhase === WorkflowBindingPhase.Reserving)
      throw new AiError(
        409,
        'invalidTaskState',
        'The reservation outcome requires reconciliation.'
      );
    if (run.workflowPhase === WorkflowBindingPhase.Admitted) {
      run = await this.bindings.markReservationStarted(input.owner, run.revision);
      const credits = await this.billing.monthlyCredits(input.owner.workspaceId);
      const reservation = await this.usage.reserve(
        input.owner.workspaceId,
        input.owner.userId,
        input.promptId,
        credits
      );
      try {
        signal.throwIfAborted();
        await reservation.start();
        run = await this.bindings.markReservationConfirmed(input.owner, run.revision);
      } finally {
        // Never refund an uncertain/started reservation. The worker acquires execution capacity.
        await reservation.release(false);
      }
    }
    signal.throwIfAborted();
    return this.bindings.ensureStarted(input.owner, assistantWorkflow, [initial]);
  }

  private async pending(owner: AssistantOwner, decision?: AssistantApprovalBody) {
    await this.authorize(owner);
    const run = await this.database.manager.findOneByOrFail(AiRunEntity, {
      id: owner.runId,
      sessionId: owner.sessionId,
      requestedBy: owner.userId,
    });
    if (decision && run.workflowRunId && run.workflowPending?.approvalId !== decision.approvalId) {
      const consumed = await readPrivateContext<{ approved: boolean }>(
        run.workflowRunId,
        assistantDecisionNamespace(decision.approvalId)
      );
      throw new AiError(
        409,
        consumed.approved === decision.approved
          ? 'approvalAlreadyApplied'
          : 'approvalDecisionConflict',
        'This approval has already been consumed.'
      );
    }
    if (!run.workflowRunId || !run.workflowPending)
      throw new AiError(409, 'invalidTaskState', 'No durable action is pending.');
    await this.bindings.requireExecution(owner, run.workflowRunId);
    const value = await readPrivateContext<AssistantWait>(
      run.workflowRunId,
      assistantWaitNamespace(run.workflowPending.toolCallId)
    );
    if (
      value.state.owner.runId !== owner.runId ||
      value.state.owner.sessionId !== owner.sessionId ||
      value.state.owner.workspaceId !== owner.workspaceId ||
      value.state.owner.userId !== owner.userId ||
      value.state.deadline !== run.leaseExpiresAt.getTime() ||
      (value.approval?.toolCallId ?? value.calls[0]?.toolCallId) !== run.workflowPending.toolCallId
    )
      throw new AiError(409, 'invalidTaskState', 'Pending context does not match.');
    return { run, wait: value };
  }

  private async deliver(
    owner: AssistantOwner,
    workflowRunId: string,
    wait: AssistantWait,
    signal: AssistantSignal
  ) {
    await this.authorize(owner);
    await this.bindings.requireExecution(owner, workflowRunId);
    if (Date.now() >= wait.state.deadline)
      throw new AiError(409, 'invalidTaskState', 'The original deadline has expired.');
    try {
      await resumeHook(wait.hookToken, signal);
    } catch (error) {
      if (HookNotFoundError.is(error))
        throw new AiError(409, 'invalidTaskState', 'This response has already been consumed.');
      throw error;
    }
  }

  async approve(body: AssistantApprovalBody, userId: string) {
    await this.usage.throttle(userId);
    const owner: AssistantOwner = {
      userId,
      workspaceId: body.workspaceId,
      sessionId: body.sessionId,
      runId: body.runId,
    };
    if (body.taskId !== owner.runId)
      throw new AiError(409, 'approvalNotPending', 'No exact approval is pending.');
    const { run, wait } = await this.pending(owner, body);
    if (
      body.taskId !== owner.runId ||
      !wait.approval ||
      wait.approval.approvalId !== body.approvalId ||
      run.workflowPending?.approvalId !== body.approvalId ||
      typeof body.approved !== 'boolean'
    )
      throw new AiError(409, 'approvalNotPending', 'No exact approval is pending.');
    const task: AssistantTask = {
      ...wait.state,
      id: owner.runId,
      revision: 0,
      state: 'awaiting-approval',
      pendingCalls: [],
      pendingApproval: wait.approval,
    };
    applyApprovalDecision(task, body.approved);
    const boundary = await readPrivateContext<{ startIndex: number }>(
      run.workflowRunId!,
      assistantBoundaryNamespace(wait.approval.toolCallId)
    );
    await this.deliver(owner, run.workflowRunId!, wait, {
      kind: 'approval',
      approvalId: body.approvalId,
      approved: body.approved,
    });
    return { workflowRunId: run.workflowRunId!, startIndex: boundary.startIndex };
  }

  async browserResults(body: AssistantContinuationBody, userId: string) {
    await this.usage.throttle(userId);
    const owner: AssistantOwner = {
      userId,
      workspaceId: body.workspaceId,
      sessionId: body.sessionId!,
      runId: body.runId!,
    };
    const { run, wait } = await this.pending(owner);
    if (wait.approval) throw new AiError(409, 'invalidTaskState', 'Approval is pending.');
    applyAssistantResults(
      {
        ...wait.state,
        id: owner.runId,
        revision: 0,
        state: 'awaiting-client',
        pendingCalls: wait.calls,
      },
      body
    );
    const boundary = await readPrivateContext<{ startIndex: number }>(
      run.workflowRunId!,
      assistantBoundaryNamespace(wait.calls[0].toolCallId)
    );
    await this.deliver(owner, run.workflowRunId!, wait, { kind: 'browser', body });
    return { workflowRunId: run.workflowRunId!, startIndex: boundary.startIndex };
  }

  async approvalResponse(body: AssistantApprovalBody, userId: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const segment = await this.approve(body, userId);
    return assistantSegmentStream(segment.workflowRunId, segment.startIndex, signal);
  }

  async browserResponse(body: AssistantContinuationBody, userId: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const segment = await this.browserResults(body, userId);
    return assistantSegmentStream(segment.workflowRunId, segment.startIndex, signal);
  }

  async cancel(owner: AssistantOwner) {
    await this.authorize(owner);
    const binding = await this.runs.controlBinding(owner);
    if (!binding) return;
    // Persist the application fence before notifying the cooperative workflow branch.
    await this.runs.checkpoint(binding, [], AiRunStatus.Cancelled);
    try {
      await resumeHook(assistantStopToken(owner.runId), undefined);
    } catch (error) {
      if (!HookNotFoundError.is(error)) throw error;
    }
  }
}
