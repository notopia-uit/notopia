'use client';

import { assistantHref, assistantRoute } from '@lib/assistant-route';
import { documentTitle } from '@lib/document-title';
import {
  AssistantSessionsView,
  type AssistantNavigationGuard,
} from '@notopia-uit/ui/components/assistant-sessions-view';
import { ErrorBoundary } from '@notopia-uit/ui/components/error-boundary';
import type { AssistantCapabilities } from '@notopia-uit/ui/lib/assistant-history';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';

import { useAssistantNavigation } from '../../../assistant-navigation';

export function AssistantBoundary({
  workspaceId,
  userId,
  capabilities,
  apiUrl,
  documentWsUrl,
  workspaceName,
}: {
  workspaceId: string;
  userId: string;
  capabilities: AssistantCapabilities;
  apiUrl: string;
  documentWsUrl: string;
  workspaceName?: string;
}) {
  const pathname = usePathname();
  const route = assistantRoute(pathname, workspaceId);
  const selected = useRef(route.sessionId);
  const guard = useRef<AssistantNavigationGuard | null>(null);
  const { register } = useAssistantNavigation();
  const bind = useCallback(
    (value: AssistantNavigationGuard | null) => {
      guard.current = value;
      register(value);
    },
    [register]
  );
  const changed = useCallback(
    (sessionId?: string) => {
      selected.current = sessionId;
      const href = assistantHref(workspaceId, sessionId);
      if (window.location.pathname !== href) window.history.pushState(null, '', href);
    },
    [workspaceId]
  );
  const titleChanged = useCallback(
    (title?: string) => {
      document.title = documentTitle(title, 'Workspace assistant', workspaceName);
    },
    [workspaceName]
  );
  useEffect(() => {
    if (route.valid && route.sessionId !== selected.current) {
      selected.current = route.sessionId;
      guard.current?.select(route.sessionId);
    }
  }, [route.sessionId, route.valid]);
  if (!route.valid) return null;
  return (
    <ErrorBoundary fallbackTitle="Assistant Error">
      <div className="h-[calc(100dvh-4rem)] min-h-0">
        <AssistantSessionsView
          workspaceId={workspaceId}
          userId={userId}
          capabilities={capabilities}
          initialSessionId={route.sessionId}
          onSessionChange={changed}
          onTitleChange={titleChanged}
          onNavigationGuardChange={bind}
          apiUrl={apiUrl}
          documentWsUrl={documentWsUrl}
        />
      </div>
    </ErrorBoundary>
  );
}
