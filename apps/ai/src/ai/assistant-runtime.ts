import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { toolDefinitionsToToolSet } from '@blocknote/xl-ai/server';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { ToolSet, UIMessage } from 'ai';

import { llmConfig, usageConfig } from '#/config.factory';
import { AiRunStatus } from '#/database/entities/ai-run.entity';
import { SessionRunsService, type RunBinding } from '#/sessions/session-runs.service';
import { AssistantTaskService } from '#/usage/assistant-task.service';

import { streamAssistantTask } from './assistant-stream';
import type { AssistantTask } from './assistant-task.types';
import type { ToolDefinitions } from './chat-request.dto';
import { createCustomTools, type CustomToolDeps } from './tools/custom-tools';
import { authorizeEditingTarget } from './tools/open-note';

export interface AssistantExecution {
  binding?: RunBinding;
  task?: AssistantTask;
  release?: () => Promise<void>;
  started: boolean;
}

export function runMessages(task: Pick<AssistantTask, 'messages' | 'promptId'>) {
  const prompt = task.messages.findIndex(
    (message) => message.id === task.promptId && message.role === 'user'
  );
  return prompt < 0 ? [] : task.messages.slice(prompt + 1);
}

@Injectable()
export class AssistantRuntime {
  private readonly logger = new Logger(AssistantRuntime.name);

  constructor(
    @Inject(llmConfig.KEY) private readonly llm: ConfigType<typeof llmConfig>,
    @Inject(usageConfig.KEY) private readonly config: ConfigType<typeof usageConfig>,
    private readonly tasks: AssistantTaskService,
    @Optional() private readonly runs?: SessionRunsService
  ) {}

  async failRun(binding: RunBinding, signal: AbortSignal) {
    try {
      await this.runs!.checkpoint(
        binding,
        [],
        Date.now() >= binding.deadline
          ? AiRunStatus.Interrupted
          : signal.aborted
            ? AiRunStatus.Cancelled
            : AiRunStatus.Failed,
        undefined,
        'generationFailed'
      );
    } catch (error) {
      this.logger.error(
        { err: error, runId: binding.owner.runId },
        'Run failure will require lease reconciliation'
      );
    }
  }

  async cleanupFailedPreparation(execution: AssistantExecution, signal: AbortSignal) {
    const { task, binding, release } = execution;
    if (task) {
      try {
        await this.tasks.finish(task.owner, task.id, 'failed');
      } catch (finishError) {
        this.logger.error({ err: finishError }, 'Failed to terminate assistant task');
      }
    }
    if (binding) await this.failRun(binding, signal);
    await release?.();
  }

  private checkpointWriter(task: AssistantTask, binding?: RunBinding) {
    let writes = Promise.resolve();
    return (messages: UIMessage[], status: AiRunStatus, target?: string) => {
      if (!binding) return Promise.resolve();
      const next = writes.then(() =>
        this.runs!.checkpoint(binding, runMessages({ ...task, messages }), status, target)
      );
      writes = next.catch(() => {});
      return next;
    };
  }

  stream(
    execution: { task: AssistantTask; binding?: RunBinding; release: () => Promise<void> },
    deps: CustomToolDeps,
    canWrite: boolean,
    toolDefinitions?: ToolDefinitions
  ) {
    const task = execution.task;
    const save = this.checkpointWriter(task, execution.binding);
    const tools: ToolSet = createCustomTools(deps);
    delete tools.listWorkspaces;
    if (task.targetNoteId)
      Object.assign(
        tools,
        toolDefinitionsToToolSet(
          (toolDefinitions as Parameters<typeof toolDefinitionsToToolSet>[0]) ?? {}
        )
      );
    return streamAssistantTask({
      task,
      tools,
      signal: deps.abortSignal,
      canEdit: canWrite,
      maxOutputTokens: this.config.maxOutputTokens,
      model: createOpenAICompatible({
        baseURL: this.llm.baseUrl,
        apiKey: this.llm.apiKey,
        name: 'llm',
      })(this.llm.model),
      authorize: (noteId, current) => authorizeEditingTarget(deps, noteId, current),
      checkpoint: execution.binding ? (messages) => save(messages, AiRunStatus.Running) : undefined,
      suspend: async (messages, calls, target, steps) => {
        await save(messages, AiRunStatus.AwaitingClient, target);
        const continuation = await this.tasks.suspend(
          task.id,
          task.revision,
          messages,
          calls,
          target,
          steps
        );
        task.revision += 1;
        return continuation;
      },
      finish: async (outcome) => {
        const status = {
          completed: AiRunStatus.Completed,
          cancelled: AiRunStatus.Cancelled,
          interrupted: AiRunStatus.Interrupted,
          failed: AiRunStatus.Failed,
        }[outcome];
        try {
          await save([], status);
        } finally {
          await this.tasks.finish(task.owner, task.id, outcome, task.revision);
        }
      },
      release: execution.release!,
    });
  }
}
