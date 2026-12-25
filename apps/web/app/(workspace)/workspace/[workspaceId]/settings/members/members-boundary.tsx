'use client';

import { ErrorBoundary } from '@notopia-uit/ui/components/error-boundary';
import { WorkspaceMembersView } from '@notopia-uit/ui/components/workspace-members-view';

export function MembersBoundary({ workspaceId }: { workspaceId: string }) {
  return (
    <ErrorBoundary fallbackTitle="Members Error">
      <WorkspaceMembersView workspaceId={workspaceId} />
    </ErrorBoundary>
  );
}
