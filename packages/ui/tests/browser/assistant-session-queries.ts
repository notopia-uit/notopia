import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { useAssistantSessions } from '../../src/hooks/use-assistant-sessions';

export async function verifySessionQueries() {
  const realFetch = window.fetch;
  let forbidden = false;
  let remoteActive = true;
  let releaseOld: (() => void) | undefined;
  const client = new QueryClient();
  let state: ReturnType<typeof useAssistantSessions> | undefined;
  const calls: string[] = [];
  window.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.pathname);
    if (url.pathname.includes('/sessions/slow'))
      await new Promise<void>((resolve) => {
        releaseOld = resolve;
      });
    if (forbidden) return Response.json({ code: 'forbidden' }, { status: 403 });
    const id = url.pathname.split('/').at(-1);
    const session = {
      id,
      workspaceId: 'workspace',
      title: id,
      createdBy: 'other',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      lastActivityAt: '2026-12-01T00:00:00Z',
      version: 1,
      ...(remoteActive && {
        activeRun: {
          id: 'remote-run',
          initiatedBy: 'other',
          promptMessageId: 'remote-prompt',
          status: 'running',
          startedAt: '2026-12-01T00:00:00Z',
        },
      }),
    };
    return Response.json(
      url.pathname.endsWith('/messages') || id === 'sessions' ? { data: [] } : session
    );
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  function Probe({
    sessionId,
    userId,
    localActive,
  }: {
    sessionId: string;
    userId: string;
    localActive: boolean;
  }) {
    state = useAssistantSessions({
      api: `${location.origin}/ai`,
      workspaceId: 'workspace',
      userId,
      sessionId,
      capabilities: { canRead: true, canWrite: true, canDelete: true },
      localActive,
    });
    return null;
  }
  const render = (sessionId: string, userId = 'viewer-a', localActive = false) =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Probe, { key: userId, sessionId, userId, localActive })
      )
    );
  async function until(predicate: () => boolean) {
    const deadline = Date.now() + 5000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error('Session query fixture timed out');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  try {
    render('slow');
    await until(() => !!releaseOld);
    render('new');
    await until(() => state?.detail.data?.id === 'new');
    releaseOld!();
    await new Promise((resolve) => setTimeout(resolve, 30));
    if (state?.detail.data?.id !== 'new')
      throw new Error('Old response replaced a selected session');
    if (!state.detail.data.activeRun) throw new Error('Remote active run was not exposed');
    render('new', 'viewer-a', true);
    await until(() => state?.detail.isFetching === false);
    const before = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 3100));
    if (calls.length !== before) throw new Error('Polling raced local generation/review');
    remoteActive = false;
    render('new');
    await until(() => state?.detail.data?.activeRun === undefined);
    render('new', 'viewer-b');
    await until(() =>
      client
        .getQueryCache()
        .getAll()
        .some((query) => (query.queryKey[0] as { viewerId?: string }).viewerId === 'viewer-b')
    );
    if (
      !client
        .getQueryCache()
        .getAll()
        .some((query) => (query.queryKey[0] as { viewerId?: string }).viewerId === 'viewer-a')
    )
      throw new Error('Viewer caches were not separately keyed');
    forbidden = true;
    await state!.refresh();
    await until(() => state?.enabled === false);
    await until(
      () =>
        !client
          .getQueryCache()
          .getAll()
          .some((query) => (query.queryKey[0] as { viewerId?: string }).viewerId === 'viewer-b')
    );
  } finally {
    root.unmount();
    client.clear();
    host.remove();
    window.fetch = realFetch;
  }
}
