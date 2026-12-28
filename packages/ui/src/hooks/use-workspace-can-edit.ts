'use client';

import { getMyWorkspacesOptions } from '@notopia-uit/api-gen';
import { useQuery } from '@tanstack/react-query';

import { canEditWorkspace } from '../lib/workspace-permissions';

export function useWorkspaceCanEdit(workspaceId?: string): boolean {
  const { data } = useQuery({
    ...getMyWorkspacesOptions({}),
  });
  const currentWorkspace = data?.find((workspace) => workspace.workspace.id === workspaceId);
  return canEditWorkspace(currentWorkspace?.role);
}
