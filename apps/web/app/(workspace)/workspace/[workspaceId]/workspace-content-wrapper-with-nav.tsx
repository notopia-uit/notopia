'use client';

import { WorkspaceContentWrapper } from '@notopia-uit/ui/components/workspace-content-wrapper';
import { useEffect } from 'react';

import { useAssistantNavigation } from '../../assistant-navigation';

export function WorkspaceContentWrapperWithNav({
  workspaceId,
  resumeCookieName,
  meilisearchHost,
  children,
}: {
  workspaceId: string;
  resumeCookieName?: string;
  meilisearchHost?: string;
  children: React.ReactNode;
}) {
  const { navigate } = useAssistantNavigation();
  useEffect(() => {
    if (!resumeCookieName) return;
    const maxAge = 60 * 60 * 24 * 180;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${resumeCookieName}=${workspaceId}; Path=/workspace; Max-Age=${maxAge}; SameSite=Lax${secure}`;
  }, [workspaceId, resumeCookieName]);

  return (
    <WorkspaceContentWrapper
      workspaceId={workspaceId}
      meilisearchHost={meilisearchHost}
      onNavigate={navigate}
    >
      {children}
    </WorkspaceContentWrapper>
  );
}
