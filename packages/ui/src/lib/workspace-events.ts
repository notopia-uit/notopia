import {
  getMyWorkspacesOptions,
  getWorkspaceTreeOptions,
  type GetWorkspaceEventsResponse,
} from '@notopia-uit/api-gen';
import type { QueryClient } from '@tanstack/react-query';

export function invalidateWorkspaceMembershipOnEvent(
  queryClient: QueryClient,
  event: GetWorkspaceEventsResponse
): Promise<void> {
  if (event.event !== 'WorkspaceMembersUpdatedEvent') {
    return Promise.resolve();
  }
  return queryClient.invalidateQueries({
    queryKey: getMyWorkspacesOptions({}).queryKey,
  });
}

export function invalidateWorkspaceItemsOnEvent(
  queryClient: QueryClient,
  workspaceId: string,
  event: GetWorkspaceEventsResponse
): Promise<void> {
  if (event.event !== 'WorkspaceItemsUpdatedEvent') {
    return Promise.resolve();
  }
  return Promise.all([
    queryClient.invalidateQueries({
      queryKey: getWorkspaceTreeOptions({ path: { workspaceId } }).queryKey,
    }),
    queryClient.invalidateQueries({
      predicate: (query) => {
        const queryKey = query.queryKey[0];
        return (
          typeof queryKey === 'object' &&
          queryKey !== null &&
          '_id' in queryKey &&
          queryKey._id === 'getNote'
        );
      },
    }),
  ]).then(() => undefined);
}
