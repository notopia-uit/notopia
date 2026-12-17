import type { UIMessageChunk } from 'ai';
import { getRun } from 'workflow/api';

import { AiError } from '../common/ai-error';

export async function readPrivateContext<T>(workflowRunId: string, namespace: string) {
  const reader = getRun(workflowRunId).getReadable<T>({ namespace }).getReader();
  const timeout = AbortSignal.timeout(5000);
  const aborted = () => {
    void reader.cancel(timeout.reason).catch((error) => {
      console.error('Failed to detach private Workflow reader', error);
    });
  };
  timeout.addEventListener('abort', aborted, { once: true });
  try {
    const { value, done } = await reader.read();
    if (done || value === undefined || timeout.aborted)
      throw new AiError(409, 'invalidTaskState', 'Durable continuation context is unavailable.');
    return value;
  } finally {
    timeout.removeEventListener('abort', aborted);
    await reader.cancel();
    reader.releaseLock();
  }
}

// One HTTP response segment only. Detaching this reader never cancels the workflow.
export function assistantSegmentStream(
  workflowRunId: string,
  startIndex: number,
  signal: AbortSignal
): ReadableStream<UIMessageChunk> {
  signal.throwIfAborted();
  const reader = getRun(workflowRunId).getReadable<UIMessageChunk>({ startIndex }).getReader();
  const detach = () => {
    void reader.cancel(signal.reason).catch((error) => {
      console.error('Failed to detach assistant Workflow stream', error);
    });
  };
  signal.addEventListener('abort', detach, { once: true });
  return new ReadableStream({
    async pull(controller) {
      try {
        const { value, done } = await reader.read();
        if (done || signal.aborted) {
          signal.removeEventListener('abort', detach);
          controller.close();
        } else {
          controller.enqueue(value);
          if (value.type === 'finish') {
            signal.removeEventListener('abort', detach);
            await reader.cancel();
            controller.close();
          }
        }
      } catch (error) {
        signal.removeEventListener('abort', detach);
        controller.error(error);
      }
    },
    async cancel(reason) {
      signal.removeEventListener('abort', detach);
      await reader.cancel(reason);
    },
  });
}
