import { getMyWorkspacesOptions, type GetWorkspaceEventsResponse } from '@notopia-uit/api-gen';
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
