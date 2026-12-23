'use client';

import { getWorkspaceTreeOptions, type GetWorkspaceTreeError } from '@notopia-uit/api-gen';
import { useQuery } from '@tanstack/react-query';

import { useMovePreview } from '../contexts/move-preview-context';
import { resolveMovePreview, type ResolvedMovePreview } from '../lib/resolve-move-preview';

export type MovePreviewDetails =
  | ResolvedMovePreview
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'unavailable'; reason: 'treeUnavailable'; error: GetWorkspaceTreeError | null };

export function useMovePreviewDetails(): MovePreviewDetails {
  const { workspaceId, proposal } = useMovePreview();
  const tree = useQuery({
    ...getWorkspaceTreeOptions({ path: { workspaceId } }),
    enabled: Boolean(proposal),
    staleTime: 0,
    refetchOnMount: 'always',
    placeholderData: () => undefined,
  });

  if (!proposal) return { status: 'idle' };
  if (tree.isPending || tree.fetchStatus !== 'idle') return { status: 'loading' };
  if (tree.isError || !tree.data) {
    return { status: 'unavailable', reason: 'treeUnavailable', error: tree.error };
  }

  return resolveMovePreview(tree.data, proposal);
}
