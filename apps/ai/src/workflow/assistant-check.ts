import { readFile } from 'node:fs/promises';

import type { UIMessage, UIMessageChunk } from 'ai';

import { AiRunEntity } from '../database/entities/ai-run.entity';
import { SessionsService } from '../sessions/sessions.service';
import { AssistantOrchestrationService } from './assistant-orchestration.service';
import { assistantResources } from './assistant-resources';
import type { AssistantOwner } from './assistant-state';

// Administrative verification only. This is not a public request parser or admission route.
export async function checkAssistant(command: string, file: string) {
  const input = JSON.parse(await readFile(file, 'utf8'));
  const owner: AssistantOwner = input.owner;
  const signal = AbortSignal.timeout(60000);
  const resources = await assistantResources(owner, signal);
  try {
    const sessions = new SessionsService(
      resources.database,
      resources.context.authorization,
      resources.runs
    );
    const service = new AssistantOrchestrationService(
      resources.database,
      resources.bindings,
      resources.runs,
      sessions,
      resources.context.authorization,
      resources.billing,
      resources.usage
    );
    if (command === 'assistant-start') {
      const session = await sessions.create(owner.userId, owner.workspaceId, {});
      owner.sessionId = session.id;
      const prompt: UIMessage = input.prompt;
      const binding = await resources.runs.admit(
        owner.userId,
        owner.workspaceId,
        session.id,
        prompt,
        input.timeoutMs ?? 120000
      );
      owner.runId = binding.owner.runId!;
      const runId = await service.start(
        binding,
        {
          owner,
          promptId: prompt.id,
          messages: [prompt],
          deadline: binding.deadline,
          remainingSteps: 10,
        },
        signal
      );
      console.info(JSON.stringify({ owner, runId, deadline: binding.deadline }));
    } else if (command === 'assistant-results') {
      await service.browserResults({ ...input.body, ...owner }, owner.userId);
    } else if (command === 'assistant-results-stream') {
      const stream = await service.browserResponse(
        { ...input.body, ...owner },
        owner.userId,
        signal
      );
      const chunks: UIMessageChunk[] = [];
      for await (const chunk of stream) chunks.push(chunk);
      console.info(JSON.stringify(chunks));
    } else if (command === 'assistant-cancel') {
      await service.cancel(owner);
    } else if (command === 'assistant-state') {
      const run = await resources.database.manager.findOneByOrFail(AiRunEntity, {
        id: owner.runId,
        sessionId: owner.sessionId,
        requestedBy: owner.userId,
      });
      console.info(
        JSON.stringify({
          status: run.status,
          workflowRunId: run.workflowRunId,
          pending: run.workflowPending,
          deadline: run.leaseExpiresAt.getTime(),
        })
      );
    } else {
      throw new Error('Unknown administrative assistant command');
    }
  } finally {
    await resources.close();
  }
}
