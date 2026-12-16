import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { UIMessageChunk } from 'ai';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { AssistantView, type AssistantController } from '../../src/components/assistant-view';
import { AiProvider } from '../../src/contexts/ai-context';
import { verifyApprovalCard } from './assistant-approval-card';

export async function verifyApprovalLifecycle(checkEditorUnchanged?: () => void) {
  await verifyApprovalCard();
  const realFetch = window.fetch;
  try {
    for (const approved of [false, true]) {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      let controller: AssistantController | undefined;
      const client = new QueryClient();
      let creations = 0;
      const responseGate = Promise.withResolvers<void>();
      const bodies: unknown[] = [];
      const task = {
        taskId: 'task',
        sessionId: 'created',
        runId: 'run',
        expiresAt: Date.now() + 60000,
      };
      window.fetch = async (input, init) => {
        const request = input instanceof Request ? input : new Request(String(input), init);
        if (request.method === 'GET')
          return Response.json({ id: 'root', name: 'Root', children: [], notes: [] });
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
        if (bodies.length === 2) await responseGate.promise;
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
            <QueryClientProvider client={client}>
              <AiProvider aiApiUrl={`${location.origin}/ai`}>
                <AssistantView
                  workspaceId="workspace"
                  apiUrl={location.origin}
                  documentWsUrl="ws://unused.test"
                  onController={(value) => {
                    controller = value;
                  }}
                />
              </AiProvider>
            </QueryClientProvider>
          </StrictMode>
        );
        await until(() => !!controller);
        if (creations) throw new Error('Mount created a conversation');
        const submission = controller!.runner.submit({
          id: 'prompt',
          role: 'user',
          parts: [{ type: 'text', text: 'Run proof' }],
        });
        await until(() => !!host.querySelector('button[aria-label="Approve backend action"]'));
        if (
          !controller!.runner.state.busy ||
          controller!.runner.state.review ||
          host.querySelector('aside')
        )
          throw new Error('Approval wait completed the run or opened editor review');
        const buttons = [
          ...host.querySelectorAll<HTMLButtonElement>('button[aria-label$="backend action"]'),
        ];
        if (
          buttons.length !== 2 ||
          buttons.some((button) => button.disabled || button.type !== 'button')
        )
          throw new Error('The native decision controls are not available');
        const button = host.querySelector<HTMLButtonElement>(
          `button[aria-label="${approved ? 'Approve' : 'Deny'} backend action"]`
        )!;
        button.focus();
        if (document.activeElement !== button || button.tabIndex < 0)
          throw new Error('The decision button cannot receive keyboard focus');
        if (!host.textContent?.includes('Decision expires in'))
          throw new Error('The approval validity is not visible');
        button.click();
        button.click();
        await until(
          () =>
            controller!.runner.state.phase === 'deciding' &&
            buttons.every((button) => button.disabled) &&
            bodies.length === 2
        );
        if (
          bodies.length !== 2 ||
          buttons.some((button) => !button.disabled) ||
          !host.textContent?.includes('Submitting decision')
        )
          throw new Error('A decision could be submitted twice or has no pending feedback');
        responseGate.resolve();
        await submission;
        await until(
          () =>
            !controller!.runner.state.busy &&
            !host.querySelector('button[aria-label$="backend action"]')
        );
        if (
          controller!.runner.state.error ||
          controller!.runner.state.busy ||
          controller!.runner.state.review ||
          creations !== 1
        )
          throw new Error('Approval did not settle the original unsaved run');
        if (
          JSON.stringify(bodies[1]) !==
          JSON.stringify({ runId: 'run', taskId: 'task', approvalId: 'approval', approved })
        )
          throw new Error('Native decision lost its binding or included client history');
        if (
          host.querySelector('button[aria-label$="backend action"]') ||
          !host.textContent?.includes(approved ? 'returned a result' : 'Denied')
        )
          throw new Error('The settled approval retained live controls or lost its outcome');
        checkEditorUnchanged?.();
      } finally {
        responseGate.resolve();
        root.unmount();
        client.clear();
        host.remove();
      }
    }
  } finally {
    window.fetch = realFetch;
  }
}
