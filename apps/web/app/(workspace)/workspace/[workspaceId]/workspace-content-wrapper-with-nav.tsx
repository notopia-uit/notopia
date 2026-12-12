'use client';

import { WorkspaceContentWrapper } from '@notopia-uit/ui/components/workspace-content-wrapper';

import { useAssistantNavigation } from '../../assistant-navigation';

export function WorkspaceContentWrapperWithNav({
  workspaceId,
  meilisearchHost,
  children,
}: {
  workspaceId: string;
  meilisearchHost?: string;
  children: React.ReactNode;
}) {
  const { navigate } = useAssistantNavigation();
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
