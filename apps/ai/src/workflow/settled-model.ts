import { wrapLanguageModel } from 'ai';

export function settledModel(
  model: Parameters<typeof wrapLanguageModel>[0]['model'],
  signal: AbortSignal
): { model: Parameters<typeof wrapLanguageModel>[0]['model']; settled(): Promise<void> } {
  const branches = new Set<Promise<unknown>>();
  const track = <T>(work: Promise<T>) => {
    const settled = work.finally(() => branches.delete(settled));
    branches.add(settled);
    // A branch may reject before the SDK awaits it; the original rejection still propagates.
    void settled.catch(() => {});
    return settled;
  };
  return {
    model: wrapLanguageModel({
      model,
      middleware: {
        specificationVersion: 'v3',
        wrapStream: async ({ doStream }) => {
          signal.throwIfAborted();
          const result = await track(Promise.resolve(doStream()));
          const reader = result.stream.getReader();
          let finish!: () => void;
          void track(
            new Promise<void>((resolve) => {
              finish = resolve;
            })
          );
          const cancel = () => {
            void reader.cancel(signal.reason).then(finish, (error) => {
              finish();
              console.error('Failed to cancel the assistant provider stream', error);
            });
          };
          signal.addEventListener('abort', cancel, { once: true });
          if (signal.aborted) cancel();
          return {
            ...result,
            stream: new ReadableStream({
              async pull(controller) {
                try {
                  const chunk = await reader.read();
                  if (chunk.done) {
                    controller.close();
                    signal.removeEventListener('abort', cancel);
                    finish();
                  } else controller.enqueue(chunk.value);
                } catch (error) {
                  signal.removeEventListener('abort', cancel);
                  finish();
                  controller.error(error);
                }
              },
              async cancel(reason) {
                try {
                  await reader.cancel(reason);
                } finally {
                  signal.removeEventListener('abort', cancel);
                  finish();
                }
              },
            }),
          };
        },
      },
    }),
    async settled() {
      while (branches.size) await Promise.allSettled(branches);
    },
  };
}
