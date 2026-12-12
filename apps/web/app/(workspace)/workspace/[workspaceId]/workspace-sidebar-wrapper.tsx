'use client';

import WorkspaceSideBar from '@notopia-uit/ui/components/workspace-sidebar';

import { useAssistantNavigation } from '../../assistant-navigation';

export function WorkspaceSideBarWrapper({ currentWorkspaceId }: { currentWorkspaceId: string }) {
  const { navigate } = useAssistantNavigation();
  return <WorkspaceSideBar currentWorkspaceId={currentWorkspaceId} onNavigate={navigate} />;
}
