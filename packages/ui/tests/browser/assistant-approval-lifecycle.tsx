import type { UIMessageChunk } from 'ai';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AiProvider } from '../../src/contexts/ai-context';
import { useAssistantChat } from '../../src/hooks/use-assistant-chat';

export async function verifyApprovalLifecycle() {
  const realFetch = window.fetch;
  try {
    for (const approved of [false, true]) {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      let controller: ReturnType<typeof useAssistantChat> | undefined;
      let creations = 0;
      const bodies: unknown[] = [];
      const task = {
        taskId: 'task',
        sessionId: 'created',
        runId: 'run',
        expiresAt: Date.now() + 60000,
      };
      window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : new Request(String(input), init);
        const body = await request.json();
        const path = new URL(request.url).pathname;
        if (path.endsWith('/sessions')) {
          creations++;
          return Response.json({ id: 'created' });
        }
        if (!path.endsWith('/sessions/created/runs'))
          throw new Error(`Unexpected approval request: ${path}`);
        bodies.push(body);
        if (bodies.length > 2) throw new Error('Repeated automatic approval submission');
        const chunks: UIMessageChunk[] = [
          { type: 'data-assistant-task', transient: true, data: task },
          { type: 'start', messageId: 'approval-response' },
          ...(bodies.length === 1
            ? [
                {
                  type: 'data-assistant-approval' as const,
                  transient: true,
                  data: {
                    approvalId: 'approval',
                    preview: { title: 'Proof', description: 'Test-only effect' },
                  },
                },
                {
                  type: 'tool-input-available' as const,
                  toolName: 'sensitiveProof',
                  toolCallId: 'call',
                  input: { value: 'exact' },
                },
                {
                  type: 'tool-approval-request' as const,
                  toolCallId: 'call',
                  approvalId: 'approval',
                },
              ]
            : [
                approved
                  ? {
                      type: 'tool-output-available' as const,
                      toolCallId: 'call',
                      output: { value: 'exact' },
                    }
                  : { type: 'tool-output-denied' as const, toolCallId: 'call' },
                { type: 'start-step' as const },
                { type: 'text-start' as const, id: 'text' },
                { type: 'text-delta' as const, id: 'text', delta: 'Done' },
                { type: 'text-end' as const, id: 'text' },
              ]),
          { type: 'finish' },
        ];
        return new Response(
          chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n',
          {
            headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' },
          }
        );
      };
      function Fixture() {
        controller = useAssistantChat('workspace');
        return <output>{controller.phase ?? 'ready'}</output>;
      }
      async function until(predicate: () => boolean) {
        const deadline = Date.now() + 6000;
        while (!predicate()) {
          if (Date.now() > deadline) throw new Error('Approval hook fixture timed out');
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
        if (creations) throw new Error('Mount created a conversation');
        const submission = controller!.runner.submit({
          id: 'prompt',
          role: 'user',
          parts: [{ type: 'text', text: 'Run proof' }],
        });
        await until(() => host.textContent === 'awaiting-approval');
        if (!controller!.busy || controller!.review || controller!.target)
          throw new Error('Approval wait completed the run or opened editor review');
        await controller!.chat.addToolApprovalResponse({ id: 'approval', approved });
        await submission;
        await until(() => host.textContent === 'ready');
        if (controller!.error || controller!.busy || controller!.review || creations !== 1)
          throw new Error('Approval did not settle the original unsaved run');
        if (
          JSON.stringify(bodies[1]) !==
          JSON.stringify({ runId: 'run', taskId: 'task', approvalId: 'approval', approved })
        )
          throw new Error('Native decision lost its binding or included client history');
      } finally {
        root.unmount();
        host.remove();
      }
    }
  } finally {
    window.fetch = realFetch;
  }
}
