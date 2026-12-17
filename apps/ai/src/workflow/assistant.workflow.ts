import { createHook, getWorkflowMetadata, sleep } from 'workflow';

import type { AssistantSegment, AssistantSignal, AssistantWorkflowInput } from './assistant-state';
import { assistantStopToken } from './assistant-state';
import { finishAssistant, resumeAssistant, waitForBinding } from './steps/checkpoint.workflow';
import { generateAssistant } from './steps/generate.workflow';

export async function assistantWorkflow(input: AssistantWorkflowInput) {
  'use workflow';

  const { workflowRunId } = getWorkflowMetadata();
  using stop = createHook<void>({ token: assistantStopToken(input.owner.runId) });
  await stop.getConflict();
  const stopped = stop.then(() => 'cancelled' as const);
  const expired = sleep(new Date(input.deadline)).then(() => 'interrupted' as const);
  let state = input;
  let round = 0;
  try {
    const bindingAbort = new AbortController();
    const binding = waitForBinding(input.owner, workflowRunId, input.deadline, bindingAbort.signal);
    const bound = await Promise.race([binding.then(() => 'bound' as const), stopped, expired]);
    if (bound !== 'bound') {
      bindingAbort.abort(bound);
      await binding;
      await finishAssistant(input.owner, workflowRunId, bound);
      return bound;
    }

    while (true) {
      using response = createHook<AssistantSignal>({
        token: `ai:wait:${input.owner.runId}:${round++}`,
      });
      await response.getConflict();
      const abort = new AbortController();
      const generation = generateAssistant(state, workflowRunId, response.token, abort.signal);
      const segment = await Promise.race([generation, stopped, expired]);
      if (typeof segment === 'string') {
        abort.abort(segment);
        // Never return a terminal outcome while the active generation branch is unsettled.
        await generation;
        await finishAssistant(input.owner, workflowRunId, segment);
        return segment;
      }
      const result: AssistantSegment = segment;
      if ('outcome' in result) {
        await finishAssistant(input.owner, workflowRunId, result.outcome, result.finish);
        return result.outcome;
      }
      const decision = await Promise.race([response, stopped, expired]);
      if (typeof decision === 'string') {
        await finishAssistant(input.owner, workflowRunId, decision);
        return decision;
      }
      state = await resumeAssistant(result.wait, workflowRunId, decision);
    }
  } catch (error) {
    await finishAssistant(input.owner, workflowRunId, 'failed');
    throw error;
  }
}
