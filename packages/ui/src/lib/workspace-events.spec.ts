import {
  getNoteOptions,
  getWorkspaceTreeOptions,
  type GetWorkspaceEventsResponse,
} from '@notopia-uit/api-gen';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { invalidateWorkspaceItemsOnEvent } from './workspace-events';

function workspaceItemsEvent(workspaceId: string): GetWorkspaceEventsResponse {
  return {
    id: 'event-1',
    event: 'WorkspaceItemsUpdatedEvent',
    data: { workspaceId },
  };
}

describe('workspace item events', () => {
  it('invalidates the workspace tree and note queries', async () => {
    const queryClient = new QueryClient();
    const treeKey = getWorkspaceTreeOptions({
      path: { workspaceId: 'workspace-1' },
    }).queryKey;
    const noteKey = getNoteOptions({ path: { noteId: 'note-1' } }).queryKey;

    queryClient.setQueryData(treeKey, { id: 'workspace-1', children: [], notes: [] });
    queryClient.setQueryData(noteKey, { id: 'note-1', name: 'Note' });

    await invalidateWorkspaceItemsOnEvent(
      queryClient,
      'workspace-1',
      workspaceItemsEvent('workspace-1')
    );

    expect(queryClient.getQueryState(treeKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(noteKey)?.isInvalidated).toBe(true);
    queryClient.clear();
  });

  it('does not invalidate items for unrelated events', async () => {
    const queryClient = new QueryClient();
    const treeKey = getWorkspaceTreeOptions({
      path: { workspaceId: 'workspace-1' },
    }).queryKey;

    queryClient.setQueryData(treeKey, { id: 'workspace-1', children: [], notes: [] });

    await invalidateWorkspaceItemsOnEvent(queryClient, 'workspace-1', {
      id: 'event-2',
      event: 'HeartBeatWorkspaceEvent',
      data: { timestamp: new Date() },
    });

    expect(queryClient.getQueryState(treeKey)?.isInvalidated).not.toBe(true);
    queryClient.clear();
  });
});
