import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { UIMessage, UIMessageChunk } from 'ai';
import { createRoot } from 'react-dom/client';

import { AssistantView, type AssistantController } from '../../src/components/assistant-view';
import { AiProvider } from '../../src/contexts/ai-context';

const result = document.getElementById('result')!;
const host = document.getElementById('assistant')!;
const root = createRoot(host);
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const originalFetch = window.fetch;
const mutations: { path: string; body: Record<string, unknown> }[] = [];
let controller: AssistantController | undefined;
let promptNumber = 0;
const expiresAt = Date.now() + 60000;
const prompt: UIMessage = {
  id: 'prompt',
  role: 'user',
  parts: [{ type: 'text', text: 'Find notes' }],
};
function stream(chunks: UIMessageChunk[]) {
  return new Response(
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } }
  );
}
async function until(predicate: () => boolean) {
  const deadline = Date.now() + 15000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(`Approval view timed out: ${host.textContent}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
function button(text: string, index = 0) {
  return [...host.querySelectorAll('button')].filter((node) => node.textContent === text)[index];
}
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
  if (!init?.body)
    return Promise.resolve(
      Response.json({ id: 'workspace', name: 'Root', notes: [], children: [] })
    );
  const body = JSON.parse(String(init.body));
  mutations.push({ path: url.pathname, body });
  if (url.pathname.endsWith('/cancel')) return Promise.resolve(new Response(null, { status: 204 }));
  if (url.pathname.endsWith('/approval')) {
    const decisions = body.decisions as { id: string; approved: boolean }[];
    if (
      Object.keys(body).some(
        (key) => !['workspaceId', 'taskId', 'token', 'decisions'].includes(key)
      )
    )
      throw new Error('Approval sent client history or editor state');
    return Promise.resolve(
      stream([
        { type: 'start', messageId: `assistant-${promptNumber}` },
        ...decisions.map((decision): UIMessageChunk =>
          decision.approved
            ? { type: 'tool-output-available', toolCallId: decision.id, output: { title: 'Note' } }
            : { type: 'tool-output-denied', toolCallId: decision.id }
        ),
        { type: 'text-start', id: 'answer' },
        { type: 'text-delta', id: 'answer', delta: 'Approval complete' },
        { type: 'text-end', id: 'answer' },
        { type: 'finish', finishReason: 'stop' },
      ])
    );
  }
  promptNumber++;
  return Promise.resolve(
    stream([
      { type: 'data-assistant-task', data: { taskId: 'task', expiresAt }, transient: true },
      { type: 'start', messageId: `assistant-${promptNumber}` },
      ...['a', 'b'].flatMap((id): UIMessageChunk[] => [
        {
          type: 'tool-input-available',
          toolName: 'getNote',
          toolCallId: id,
          input: { noteId: id },
        },
        { type: 'tool-approval-request', toolCallId: id, approvalId: id },
      ]),
      {
        type: 'data-assistant-approval',
        data: { taskId: 'task', expiresAt, token: 'ticket', approvalIds: ['a', 'b'] },
        transient: true,
      },
      { type: 'finish', finishReason: 'tool-calls' },
    ])
  );
};
const render = (messages?: UIMessage[]) =>
  root.render(
    <QueryClientProvider client={client}>
      <AiProvider aiApiUrl={`${location.origin}/ai`}>
        <AssistantView
          key={messages ? 'history' : 'live'}
          workspaceId="workspace"
          apiUrl={location.origin}
          documentWsUrl="ws://unused.test"
          onController={(value) => {
            controller = value;
          }}
          conversation={
            messages
              ? { id: 'saved', userId: 'viewer', messages, saved: [], canWrite: true }
              : undefined
          }
        />
      </AiProvider>
    </QueryClientProvider>
  );
try {
  render();
  await until(() => !!controller);
  const submitted = controller!.runner.submit(prompt);
  await until(() => !!button('Approve all'));
  if (!controller!.runner.state.busy || !host.querySelector('[aria-label="Stop generating"]'))
    throw new Error('Waiting approval lost Stop or busy state');
  if (!host.textContent?.includes('"noteId": "a"') || !host.textContent?.includes('"noteId": "b"'))
    throw new Error('Tool inputs are not visible for review');
  if (button('Approve') || button('Deny')) throw new Error('Individual decisions are available');
  const approve = button('Approve all')!;
  approve.focus();
  if (document.activeElement !== approve || approve.type !== 'button')
    throw new Error('Approval control is not keyboard focusable');
  approve.click();
  approve.click();
  await submitted;
  await until(() => !!host.textContent?.includes('Approval complete'));
  if (mutations.length !== 2 || mutations[1].path !== '/ai/assistant/approval')
    throw new Error('Expected one approval submission through the shared transport');
  const approved = mutations[1].body.decisions as { id: string; approved: boolean }[];
  if (approved.length !== 2 || approved.some((decision) => !decision.approved))
    throw new Error('Approve all did not approve both tools');
  const denied = controller!.runner.submit({ ...prompt, id: 'denied' });
  await until(() => !!button('Deny all'));
  button('Deny all')!.click();
  await denied;
  const denial = mutations.filter((mutation) => mutation.path.endsWith('/approval'))[1];
  const decisions = denial.body.decisions as { id: string; approved: boolean }[];
  if (decisions.length !== 2 || decisions.some((decision) => decision.approved))
    throw new Error('Deny all did not deny both tools');
  await until(() => !!host.textContent?.includes('Tool execution denied.'));
  if (!host.textContent?.includes('Tool execution denied.'))
    throw new Error('Denial was not displayed');
  const stopped = controller!.runner.submit({ ...prompt, id: 'second' });
  await until(() => !!button('Approve all'));
  host.querySelector<HTMLButtonElement>('[aria-label="Stop generating"]')!.click();
  await stopped;
  await until(() => !button('Approve all'));
  await until(() => mutations.some((mutation) => mutation.path.endsWith('/cancel')));
  if (mutations.filter((mutation) => mutation.path.endsWith('/cancel')).length !== 1)
    throw new Error('Stop did not cancel the task once');
  render([
    {
      id: 'saved-message',
      role: 'assistant',
      parts: [
        {
          type: 'tool-getNote',
          toolCallId: 'old',
          state: 'approval-requested',
          input: { noteId: 'old' },
          approval: { id: 'old' },
        },
      ],
    },
  ]);
  await until(() => !!host.textContent?.includes('Approval unavailable for this request.'));
  if (button('Approve all') || button('Deny all'))
    throw new Error('Saved approval became executable');
  result.textContent = JSON.stringify({
    passed: true,
    checks: [
      'native controls',
      'batch decisions',
      'one batch',
      'denial',
      'Stop',
      'render-only history',
    ],
  });
} catch (error) {
  result.textContent = JSON.stringify({
    passed: false,
    error: String(error),
    content: host.textContent,
  });
} finally {
  root.unmount();
  client.clear();
  window.fetch = originalFetch;
}
