import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { AssistantSessionsView } from '../../src/components/assistant-sessions-view';
import { AiProvider } from '../../src/contexts/ai-context';

export async function verifySessionView() {
  const realFetch = window.fetch;
  const client = new QueryClient();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const session = {
    id: 'saved',
    workspaceId: 'workspace',
    title: 'Shared fixture',
    createdBy: 'author',
    version: 1,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    lastActivityAt: '2026-12-01T00:00:00Z',
  };
  let remoteActive = false;
  let forbidden = false;
  let mutations = 0;
  window.fetch = (input, init) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    if (request.method !== 'GET') mutations++;
    if (forbidden) return Promise.resolve(Response.json({}, { status: 403 }));
    const url = new URL(request.url);
    const run = {
      id: 'run',
      initiatedBy: 'other',
      promptMessageId: 'prompt',
      status: 'interrupted',
      startedAt: session.createdAt,
    };
    return Promise.resolve(
      Response.json(
        url.pathname.endsWith('/messages')
          ? {
              data: [
                {
                  id: 'row',
                  messageId: 'saved-message',
                  sessionId: 'saved',
                  runId: 'run',
                  sequence: 1,
                  role: 'assistant',
                  schemaVersion: 1,
                  createdAt: session.createdAt,
                  run,
                  parts: [
                    { type: 'text', text: 'Saved interrupted answer' },
                    {
                      type: 'tool-openNoteForEditing',
                      toolCallId: 'open',
                      state: 'input-available',
                      input: { noteId: 'note' },
                    },
                    {
                      type: 'tool-sensitiveProof',
                      toolCallId: 'approval-call',
                      state: 'approval-requested',
                      input: { target: 'saved-note' },
                      approval: { id: 'saved-approval' },
                    },
                  ],
                },
              ],
            }
          : url.pathname.endsWith('/sessions')
            ? { data: [session] }
            : {
                ...session,
                ...(remoteActive && { activeRun: { ...run, status: 'running' } }),
              }
      )
    );
  };
  const render = (canWrite: boolean) =>
    root.render(
      <QueryClientProvider client={client}>
        <AiProvider aiApiUrl={`${location.origin}/ai`}>
          <AssistantSessionsView
            workspaceId="workspace"
            userId="viewer"
            capabilities={{ canRead: true, canWrite, canDelete: true }}
            apiUrl={location.origin}
            documentWsUrl="ws://unused.test"
            initialSessionId="saved"
          />
        </AiProvider>
      </QueryClientProvider>
    );
  async function until(predicate: () => boolean) {
    const deadline = Date.now() + 6000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error(`Session view timed out: ${host.textContent}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  try {
    render(false);
    await until(() => !!host.textContent?.includes('Saved interrupted answer'));
    const buttons = () => [...host.querySelectorAll('button')];
    if (
      buttons().some((button) =>
        ['Rename', 'New conversation'].includes(button.textContent!.trim())
      )
    )
      throw new Error('Read-only viewer received write controls');
    if (!buttons().some((button) => button.textContent === 'Delete'))
      throw new Error('Delete capability was incorrectly coupled to write');
    if (
      !host.querySelector('textarea')?.disabled ||
      !host.textContent?.includes('Not completed in saved history')
    )
      throw new Error('Read-only saved-tool state is incorrect');
    if (mutations) throw new Error('Displaying history mutated server state');
    const approval = host.querySelector('[aria-label="Backend action approval"]');
    if (
      !approval ||
      approval.querySelector('button') ||
      !approval.textContent?.includes('member other') ||
      !approval.textContent?.includes('saved or inactive')
    )
      throw new Error('Saved approval lost attribution or gained live controls');
    const historyButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="Conversation history"]'
    )!;
    historyButton.focus();
    historyButton.click();
    await until(() => !!document.querySelector('[role="dialog"]'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !document.querySelector('[role="dialog"]'));
    await until(() => document.activeElement === historyButton);
    render(true);
    await until(() => !!buttons().find((button) => button.textContent === 'Rename'));
    if (host.querySelector('[aria-label="Backend action approval"] button') || mutations)
      throw new Error('Write access activated a historical approval');
    buttons()
      .find((button) => button.textContent === 'Rename')!
      .click();
    await until(() => !!document.querySelector('#assistant-title'));
    if (document.activeElement?.id !== 'assistant-title')
      throw new Error('Rename did not focus its labeled input');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !document.querySelector('#assistant-title'));
    remoteActive = true;
    await client.invalidateQueries();
    await until(() => !!host.querySelector('textarea')?.disabled);
    remoteActive = false;
    await client.invalidateQueries();
    await until(() => host.querySelector('textarea')?.disabled === false);
    forbidden = true;
    await client.invalidateQueries();
    await until(() => !!host.textContent?.includes('Conversation access is unavailable'));
    if (host.textContent?.includes('Saved interrupted answer'))
      throw new Error('Access loss left shared history visible');
  } finally {
    root.unmount();
    client.clear();
    host.remove();
    window.fetch = realFetch;
  }
}
