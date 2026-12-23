import { getApiUrl } from '@lib/api-url';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { showTrashOptions } from '@notopia-uit/api-gen/index';
import { HydrationBoundary, dehydrate } from '@tanstack/react-query';
import TrashedItemManagement from '@ui/components/trashed-file-management';

import getQueryClient from '#/get-query-client';

export default async function TrashPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const queryClient = getQueryClient();
  const { queryKey: showTrashQueryKey, queryFn: showTrashQueryFn } = showTrashOptions({
    baseUrl: getApiUrl(),
    auth: fetchAccessTokenServerSide,
    path: { workspaceId: workspaceId },
  });
  await queryClient.prefetchQuery({
    queryKey: showTrashQueryKey,
    queryFn: showTrashQueryFn,
  });

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <TrashedItemManagement workspaceId={workspaceId}></TrashedItemManagement>
    </HydrationBoundary>
  );
}
