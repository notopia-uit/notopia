'use client';

import { getWorkspaceSearchTokenOptions } from '@notopia-uit/api-gen';
import { MeilisearchProvider } from '@notopia-uit/ui/contexts/meilisearch-context';
import { WorkspaceEventsProvider } from '@notopia-uit/ui/contexts/workspace-events-context';
import { useQuery } from '@tanstack/react-query';

import { MovePreviewProvider } from '../contexts/move-preview-context';
import { NoteSearchModal } from './note-search-modal';

interface WorkspaceContentWrapperProps {
  children: React.ReactNode;
  workspaceId: string;
  meilisearchHost?: string;
  onNavigate: (href: string) => void;
}

export function WorkspaceContentWrapper({
  children,
  workspaceId,
  meilisearchHost,
  onNavigate,
}: WorkspaceContentWrapperProps) {
  if (!meilisearchHost) {
    console.warn('MEILISEARCH_HOST is not set. Falling back to http://localhost:7700');
  }
  const { data: tokenData } = useQuery({
    ...getWorkspaceSearchTokenOptions({
      path: {
        workspaceId,
      },
    }),
  });

  return (
    <MeilisearchProvider
      host={meilisearchHost || 'http://localhost:7700'}
      apiKey={tokenData?.token}
    >
      <WorkspaceEventsProvider workspaceId={workspaceId}>
        <MovePreviewProvider key={workspaceId} workspaceId={workspaceId}>
          {children}
        </MovePreviewProvider>
      </WorkspaceEventsProvider>
      <NoteSearchModal workspaceId={workspaceId} onNavigate={onNavigate} />
    </MeilisearchProvider>
  );
}
