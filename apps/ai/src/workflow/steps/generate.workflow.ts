import type { UIMessageChunk } from 'ai';
import { FatalError, getWritable } from 'workflow';

import { runMessages } from '../../ai/assistant-runtime';
import { streamAssistantTask } from '../../ai/assistant-stream';
import type { AssistantTask } from '../../ai/assistant-task.types';
import { authorizeEditingTarget } from '../../ai/tools/authorize-editing-target';
import { createAssistantTools } from '../../ai/tools/create-tools';
import { AiRunStatus } from '../../database/entities/ai-run.entity';
import { assistantResources } from '../assistant-resources';
import { assistantBoundaryNamespace, assistantWaitNamespace } from '../assistant-state';
import type { AssistantSegment, AssistantWait, AssistantWorkflowInput } from '../assistant-state';
import { settledModel } from '../settled-model';

export async function generateAssistant(
  input: AssistantWorkflowInput,
  workflowRunId: string,
  hookToken: string,
  signal: AbortSignal
): Promise<AssistantSegment> {
  'use step';

  const resources = await assistantResources(input.owner, signal);
  const provider = settledModel(resources.model, signal);
  const writer = getWritable<UIMessageChunk>().getWriter();
  let release: (() => Promise<void>) | undefined;
  const executions = new Set<Promise<unknown>>();
  try {
    const { context, bindings, runs } = resources;
    const binding = await bindings.requireExecution(input.owner, workflowRunId);
    if (binding.deadline !== input.deadline || input.remainingSteps <= 0)
      throw new Error('The assistant budget is exhausted');
    const permission = await context.authorization.permissions(
      input.owner.userId,
      input.owner.workspaceId
    );
    if (!permission.canRead || !permission.canWrite)
      throw new Error('Workspace access was revoked');
    if (input.targetNoteId)
      await authorizeEditingTarget(context, input.targetNoteId, input.targetNoteId);
    const lease = await resources.usage.acquireContinuationLease(input.owner.userId);
    release = () => lease.release();
    signal.throwIfAborted();
    const task: AssistantTask = {
      ...input,
      id: input.owner.runId,
      revision: 0,
      state: 'running',
      pendingCalls: [],
    };
    const tools = createAssistantTools(context, {
      canWrite: permission.canWrite,
      targetNoteId: input.targetNoteId,
      toolDefinitions: input.toolDefinitions,
    });
    for (const [name, definition] of Object.entries(tools)) {
      if (!definition.execute) continue;
      const execute = definition.execute;
      const guarded = async (
        value: Parameters<typeof execute>[0],
        options: Parameters<typeof execute>[1]
      ) => {
        signal.throwIfAborted();
        await bindings.requireExecution(input.owner, workflowRunId);
        const live = await context.authorization.permissions(
          input.owner.userId,
          input.owner.workspaceId
        );
        if (!live.canRead || (definition.needsApproval === true && !live.canWrite))
          throw new Error('Workspace access was revoked');
        const pending = input.messages
          .at(-1)
          ?.parts.find((part) => 'toolCallId' in part && part.toolCallId === options.toolCallId);
        if (
          definition.needsApproval === true &&
          (!pending ||
            pending.type !== `tool-${name}` ||
            !('approval' in pending) ||
            pending.state !== 'approval-responded' ||
            pending.approval.approved !== true ||
            JSON.stringify(pending.input) !== JSON.stringify(value))
        )
          throw new Error('No exact approved call is available');
        options.abortSignal?.throwIfAborted();
        signal.throwIfAborted();
        return execute(value, options);
      };
      definition.execute = (value, options) => {
        const execution = guarded(value, options);
        executions.add(execution);
        void execution.then(
          () => executions.delete(execution),
          () => executions.delete(execution)
        );
        return execution;
      };
    }
    const result: { segment: AssistantSegment } = { segment: { outcome: 'failed' } };
    const waiting = async (wait: AssistantWait, steps: number) => {
      if (!Number.isInteger(steps) || steps <= 0 || steps >= input.remainingSteps)
        throw new Error('The assistant budget is exhausted');
      if (
        [
          ...wait.calls.map((call) => call.toolCallId),
          ...(wait.approval ? [wait.approval.toolCallId] : []),
        ].some((id) => input.consumedCalls?.includes(id))
      )
        throw new Error('A consumed tool call cannot be issued again');
      wait.state.remainingSteps = input.remainingSteps - steps;
      if (Buffer.byteLength(JSON.stringify(wait), 'utf8') > 512000)
        throw new Error('The assistant state is too large');
      const saved = await bindings.pending(
        input.owner,
        binding.revision,
        workflowRunId,
        wait.approval
          ? {
              kind: 'approval',
              toolCallId: wait.approval.toolCallId,
              approvalId: wait.approval.approvalId,
            }
          : { kind: 'browser', toolCallId: wait.calls[0].toolCallId }
      );
      binding.revision = saved.revision;
      const privateWriter = getWritable<AssistantWait>({
        namespace: assistantWaitNamespace(wait.approval?.toolCallId ?? wait.calls[0].toolCallId),
      }).getWriter();
      try {
        await privateWriter.write(wait);
        await privateWriter.close();
      } finally {
        privateWriter.releaseLock();
      }
      result.segment = { wait };
    };
    const continuing = input.messages.at(-1);
    let streamOffset = input.streamOffset ?? 0;
    const stream = await streamAssistantTask({
      task,
      ...(continuing?.parts.some((part) => 'state' in part && part.state === 'approval-responded')
        ? { assistantMessageToContinue: continuing }
        : {}),
      model: provider.model,
      tools,
      signal,
      maxOutputTokens: resources.config.maxOutputTokens,
      authorize: (noteId, current) => authorizeEditingTarget(context, noteId, current),
      checkpoint: (messages) =>
        runs.checkpoint(binding, runMessages({ ...task, messages }), AiRunStatus.Running),
      awaitApproval: async (messages, approval, steps) => {
        await waiting({ state: { ...input, messages }, calls: [], approval, hookToken }, steps);
      },
      suspend: async (messages, calls, targetNoteId, steps) => {
        await waiting({ state: { ...input, messages, targetNoteId }, calls, hookToken }, steps);
        // The private hook token is never emitted to the browser.
        return {
          taskId: input.owner.runId,
          token: 'workflow-owned-authenticated-result',
          sessionId: input.owner.sessionId,
          runId: input.owner.runId,
          expiresAt: input.deadline,
        };
      },
      finish: (outcome) => {
        result.segment = { outcome };
        return Promise.resolve();
      },
      release: async () => {},
    });
    for await (const chunk of stream) {
      signal.throwIfAborted();
      if (chunk.type === 'finish' && 'outcome' in result.segment) {
        result.segment.finish = chunk;
        continue;
      }
      await writer.write(chunk);
      streamOffset++;
    }
    if ('wait' in result.segment) {
      result.segment.wait.state.streamOffset = streamOffset;
      const boundary = getWritable<{ startIndex: number }>({
        namespace: assistantBoundaryNamespace(
          result.segment.wait.approval?.toolCallId ?? result.segment.wait.calls[0].toolCallId
        ),
      }).getWriter();
      try {
        await boundary.write({ startIndex: streamOffset });
        await boundary.close();
      } finally {
        boundary.releaseLock();
      }
    }
    return result.segment;
  } catch (error) {
    if (signal.aborted) return { outcome: 'cancelled' };
    throw new FatalError(error instanceof Error ? error.message : 'Assistant generation failed');
  } finally {
    writer.releaseLock();
    try {
      await provider.settled();
    } finally {
      try {
        while (executions.size) await Promise.allSettled(executions);
        await release?.();
      } finally {
        await resources.close();
      }
    }
  }
}

generateAssistant.maxRetries = 0;
