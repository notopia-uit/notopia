import type { AssistantNavigationGuard } from '@notopia-uit/ui/components/assistant-sessions-view';
import { AiProvider } from '@notopia-uit/ui/contexts/ai-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { AssistantNavigationProvider } from '../../app/(workspace)/assistant-navigation';
import { AssistantBoundary } from '../../app/(workspace)/workspace/[workspaceId]/assistant/assistant-boundary';
import { guardAssistantBrowserNavigation } from '../../lib/assistant-browser-navigation';
import { assistantHref } from '../../lib/assistant-route';
import { installFixtureRouter } from './next-navigation';

const workspace = '11111111-1111-4111-8111-111111111111';
const first = '22222222-2222-4222-8222-222222222222';
const second = '33333333-3333-4333-8333-333333333333';
const missing = '44444444-4444-4444-8444-444444444444';
const otherWorkspace = '55555555-5555-4555-8555-555555555555';
const created = '66666666-6666-4666-8666-666666666666';

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
async function until(predicate: () => boolean, description: string) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > deadline)
      throw new Error(`Timed out: ${description}; ${document.body.innerText}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function verifyTraversalGuard() {
  history.replaceState({ nextMarker: true }, '', assistantHref(workspace, first));
  let blocked = true;
  let pending: (() => void) | undefined;
  let prompts = 0;
  let left = '';
  const guard: AssistantNavigationGuard = {
    isBlocked: () => blocked,
    leave: (action) => {
      prompts++;
      pending = action;
    },
    select: () => {
      throw new Error('Unexpected selection');
    },
  };
  const cleanup = guardAssistantBrowserNavigation(
    window,
    () => guard,
    (href) => {
      left = href;
    }
  );
  try {
    history.pushState({ nextMarker: true }, '', assistantHref(workspace, second));
    history.back();
    await until(
      () => prompts === 1 && location.pathname.endsWith(second),
      'Back restored before review dialog'
    );
    assert(history.state.nextMarker, 'Router history state was lost');
    pending = undefined; // Stay here: no traversal or editor work.
    history.back();
    await until(() => prompts === 2 && !!pending, 'Back can be retried after staying');
    blocked = false; // Represents Accept/Discard resolving review before the approved traversal.
    pending!();
    await until(() => location.pathname.endsWith(first), 'approved Back');
    history.forward();
    await until(() => location.pathname.endsWith(second), 'idle Forward');
    blocked = true;
    const link = document.createElement('a');
    link.href = `/workspace/${otherWorkspace}`;
    document.body.append(link);
    link.click();
    assert(prompts === 3 && left === '', 'Cross-workspace link bypassed review');
    blocked = false;
    pending!();
    assert(left === `/workspace/${otherWorkspace}`, 'Approved link did not navigate');
    link.remove();
  } finally {
    cleanup();
  }
}

async function verifyRoutes() {
  const realFetch = window.fetch;
  const restoreRouter = installFixtureRouter();
  const host = document.createElement('div');
  document.body.append(host);
  let root = createRoot(host);
  let client = new QueryClient();
  let mutations = 0;
  let cancelRequests = 0;
  let sessionCreations = 0;
  let promptText = '';
  const session = (id: string, workspaceId = workspace) => ({
    id,
    workspaceId,
    title: id === first ? 'First conversation' : 'Second conversation',
    createdBy: 'viewer',
    version: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    lastActivityAt: '2026-12-01T00:00:00Z',
  });
  window.fetch = (input, init) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    assert(
      request.headers.get('authorization') === 'Bearer fixture-token',
      'Missing request authentication'
    );
    const path = new URL(request.url).pathname;
    if (request.method === 'POST' && path.endsWith('/sessions')) {
      sessionCreations++;
      return Promise.resolve(Response.json(session(created), { status: 201 }));
    }
    if (request.method === 'POST' && path.endsWith('/cancel')) {
      cancelRequests++;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (request.method === 'POST' && path.endsWith('/runs')) {
      mutations++;
      const stream = new ReadableStream({
        start(controller) {
          const encode = (value: unknown) =>
            new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`);
          controller.enqueue(encode({ type: 'start', messageId: 'live-answer' }));
          controller.enqueue(
            encode({
              type: 'data-assistant-task',
              transient: true,
              data: {
                taskId: 'task',
                sessionId: first,
                runId: 'run',
                expiresAt: Date.now() + 120000,
              },
            })
          );
        },
      });
      return Promise.resolve(
        new Response(stream, {
          headers: {
            'content-type': 'text/event-stream',
            'x-vercel-ai-ui-message-stream': 'v1',
          },
        })
      );
    }
    if (request.method !== 'GET') mutations++;
    if (path.includes(missing) || path.includes(`${otherWorkspace}/sessions/${first}`)) {
      return Promise.resolve(
        Response.json({ code: 'notFound', message: 'Conversation unavailable.' }, { status: 404 })
      );
    }
    const id = path.includes(created) ? created : path.includes(second) ? second : first;
    return Promise.resolve(
      Response.json(
        path.endsWith('/messages')
          ? {
              data: [
                {
                  id: `row-${id}`,
                  messageId: `message-${id}`,
                  sessionId: id,
                  runId: 'run',
                  sequence: 1,
                  role: 'assistant',
                  schemaVersion: 1,
                  createdAt: session(id).createdAt,
                  run: {
                    id: 'run',
                    initiatedBy: 'viewer',
                    promptMessageId: 'prompt',
                    status: 'interrupted',
                    startedAt: session(id).createdAt,
                  },
                  parts: [
                    {
                      type: 'text',
                      text: id === first ? 'Saved first answer' : 'Saved second answer',
                    },
                    {
                      type: 'tool-openNoteForEditing',
                      toolCallId: 'old-open',
                      state: 'input-available',
                      input: { noteId: 'old-note' },
                    },
                  ],
                },
              ],
            }
          : path.endsWith('/sessions')
            ? { data: [session(first), session(second)] }
            : session(id)
      )
    );
  };
  const render = (workspaceId = workspace) =>
    root.render(
      <QueryClientProvider client={client}>
        <AiProvider aiApiUrl={`${location.origin}/ai`}>
          <AssistantNavigationProvider>
            <AssistantBoundary
              workspaceId={workspaceId}
              userId="viewer"
              capabilities={{ canRead: true, canWrite: true, canDelete: true }}
              apiUrl={location.origin}
              documentWsUrl="ws://unused.test"
            />
          </AssistantNavigationProvider>
        </AiProvider>
      </QueryClientProvider>
    );
  const button = (label: string) =>
    [...document.querySelectorAll('button')].find((node) => node.textContent?.trim() === label);
  try {
    history.replaceState(null, '', assistantHref(workspace, first));
    render();
    await until(() => host.textContent!.includes('Saved first answer'), 'direct-link history');
    assert(mutations === 0, 'Direct link replayed a saved tool');
    root.unmount();
    client.clear();
    root = createRoot(host);
    client = new QueryClient();
    render();
    await until(
      () => host.textContent!.includes('Saved first answer'),
      'reload equivalent remount'
    );
    assert(mutations === 0, 'Reload replayed a saved tool');
    history.pushState(null, '', assistantHref(workspace, second));
    await until(() => host.textContent!.includes('Saved second answer'), 'external detail route');
    history.back();
    await until(
      () => host.textContent!.includes('Saved first answer'),
      'Back selects first history'
    );
    history.forward();
    await until(
      () => host.textContent!.includes('Saved second answer'),
      'Forward selects second history'
    );
    history.pushState(null, '', assistantHref(workspace, missing));
    await until(
      () => host.textContent!.includes('Conversation unavailable'),
      'missing session state'
    );
    assert(
      !host.textContent!.includes('Saved second answer'),
      'Missing route retained old transcript'
    );
    history.pushState(null, '', assistantHref(workspace));
    await until(() => host.textContent!.includes('Open a shared conversation'), 'base discovery');
    history.pushState(null, '', assistantHref(workspace, first));
    await until(() => host.querySelector('textarea') !== null, 'prompt ready');
    const textarea = host.querySelector('textarea')!;
    promptText = 'New prompt';
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      textarea,
      promptText
    );
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await until(
      () => !host.querySelector<HTMLButtonElement>('[aria-label="Send message"]')?.disabled,
      'send enabled'
    );
    host.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.click();
    await until(
      () => mutations === 1 && !!host.querySelector('[aria-label="Stop generating"]'),
      'live generation'
    );
    history.back();
    await until(() => !!button('Stay here'), 'Back blocked during generation');
    assert(location.pathname.endsWith(first), 'Blocked Back changed the selected URL');
    button('Stay here')!.click();
    await until(() => !button('Stay here'), 'Stay closed navigation dialog');
    assert(host.textContent!.includes(promptText), 'Stay lost the live prompt');
    history.back();
    await until(() => !!button('Stop generation'), 'Back guard offered Stop');
    button('Stop generation')!.click();
    await until(() => !!button('Continue'), 'Stop finished cleanup');
    button('Continue')!.click();
    await until(() => location.pathname === assistantHref(workspace), 'approved Back to discovery');
    assert(cancelRequests > 0, 'Stop did not cancel the bound task');
    await until(() => !!button('New conversation'), 'new-conversation entry');
    button('New conversation')!.click();
    await until(
      () =>
        location.pathname === assistantHref(workspace, created) && !!host.querySelector('textarea'),
      'new conversation transitions to its saved route'
    );
    assert(sessionCreations === 1, 'New entry created duplicate sessions');
    assert(mutations === 1, 'Creating/selecting a conversation started another generation');
    history.back();
    await until(
      () => location.pathname === assistantHref(workspace),
      'Back after session creation'
    );
    history.forward();
    await until(
      () =>
        location.pathname === assistantHref(workspace, created) && !!host.querySelector('textarea'),
      'Forward restores the created conversation'
    );
    assert(
      sessionCreations === 1 && mutations === 1,
      'Route restoration replayed creation or generation'
    );
    history.pushState(null, '', assistantHref(otherWorkspace, first));
    render(otherWorkspace);
    await until(
      () => host.textContent!.includes('Conversation unavailable'),
      'cross-workspace link'
    );
    assert(
      !host.textContent!.includes('Saved first answer'),
      'Cross-workspace route leaked history'
    );
  } finally {
    root.unmount();
    client.clear();
    host.remove();
    window.fetch = realFetch;
    restoreRouter();
  }
}

try {
  await verifyTraversalGuard();
  await verifyRoutes();
  document.getElementById('result')!.textContent = JSON.stringify({
    passed: true,
    savedToolExecutions: 0,
  });
} catch (error) {
  document.getElementById('result')!.textContent = JSON.stringify({
    passed: false,
    error: String(error),
  });
  console.error(error);
}
