import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AiProvider } from '../../src/contexts/ai-context';
import { useAssistantChat } from '../../src/hooks/use-assistant-chat';

export async function verifyUnsavedEntry() {
  const realFetch = window.fetch;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  let controller: ReturnType<typeof useAssistantChat> | undefined;
  let creations = 0;
  let admissions = 0;
  let cancellations = 0;
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const path = new URL(request.url).pathname;
    const body = await request.json();
    if (body.action || body.messages || body.workspaceId)
      throw new Error('Unsaved entry sent a legacy assistant envelope');
    if (path.endsWith('/sessions')) {
      creations++;
      return Response.json({ id: 'created' });
    }
    if (path.endsWith('/cancel')) {
      if (!path.endsWith('/sessions/created/runs/run/cancel'))
        throw new Error('Unsaved cancellation lost its server binding');
      cancellations++;
      return new Response(null, { status: 204 });
    }
    if (!path.endsWith('/sessions/created/runs'))
      throw new Error(`Unexpected assistant URL: ${path}`);
    admissions++;
    return new Response(
      new ReadableStream({
        start(stream) {
          const encode = (data: unknown) =>
            new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`);
          stream.enqueue(encode({ type: 'start', messageId: `answer-${admissions}` }));
          stream.enqueue(
            encode({
              type: 'data-assistant-task',
              transient: true,
              data: {
                taskId: 'task',
                sessionId: 'created',
                runId: 'run',
                expiresAt: Date.now() + 120000,
              },
            })
          );
          stream.enqueue(encode({ type: 'text-start', id: 'text' }));
          stream.enqueue(encode({ type: 'text-delta', id: 'text', delta: `Ready ${admissions}` }));
        },
      }),
      { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } }
    );
  };
  function Fixture() {
    controller = useAssistantChat('workspace');
    return <output>{controller.busy ? 'busy' : 'ready'}</output>;
  }
  async function until(predicate: () => boolean) {
    const deadline = Date.now() + 6000;
    while (!predicate()) {
      if (Date.now() > deadline)
        throw new Error(
          `Unsaved assistant entry timed out: ${JSON.stringify({
            creations,
            admissions,
            cancellations,
            error: controller?.runner.state.error?.message,
            busy: controller?.runner.state.busy,
            message: controller?.chat.lastMessage,
          })}`
        );
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  try {
    root.render(
      <StrictMode>
        <AiProvider aiApiUrl={`${location.origin}/ai`}>
          <Fixture />
        </AiProvider>
      </StrictMode>
    );
    await until(() => host.textContent === 'ready');
    if (creations) throw new Error('StrictMode initialization created a session');
    for (let i = 1; i <= 2; i++) {
      const prompt = {
        id: `prompt-${i}`,
        role: 'user' as const,
        parts: [{ type: 'text' as const, text: 'Hello' }],
      };
      const sending = controller!.runner.submit(prompt);
      await controller!.runner.submit(prompt);
      await until(
        () =>
          admissions === i &&
          !!controller?.chat.lastMessage?.parts.some(
            (part) => part.type === 'text' && part.text === `Ready ${i}`
          )
      );
      await controller!.runner.stop();
      await sending;
    }
    if (creations !== 1 || admissions !== 2 || cancellations !== 2)
      throw new Error(`Unstable unsaved entry: ${creations}/${admissions}/${cancellations}`);
  } finally {
    root.unmount();
    host.remove();
    window.fetch = realFetch;
  }
}
