import { getApiUrl } from '@lib/api-url';
import { gatewayUserId } from '@lib/gateway-user-id';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { getResumeWorkspaceId, workspaceResumeCookieName } from '@lib/workspace-landing';
import { getMyWorkspacesOptions } from '@notopia-uit/api-gen/index';
import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

import { WorkspaceSwitcherWrapper } from './workspace-switcher-wrapper';

export const dynamic = 'force-dynamic';

export default async function WorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ resume?: string | string[] }>;
}) {
  const queryClient = new QueryClient();
  const accessToken = await fetchAccessTokenServerSide();
  const { queryKey, queryFn } = getMyWorkspacesOptions({
    baseUrl: getApiUrl(),
    auth: accessToken,
  });

  try {
    await queryClient.prefetchQuery({
      queryKey: queryKey,
      queryFn: queryFn,
      staleTime: 1000 * 60 * 60,
    });
  } catch {
    notFound();
  }

  if ((await searchParams).resume === '1') {
    const userId = gatewayUserId(accessToken);
    const lastWorkspaceId = userId
      ? (await cookies()).get(workspaceResumeCookieName(userId))?.value
      : undefined;
    const workspaceId = getResumeWorkspaceId(
      queryClient.getQueryData(queryKey) ?? [],
      lastWorkspaceId
    );
    if (workspaceId) redirect(`/workspace/${encodeURIComponent(workspaceId)}`);
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <main className="bg-muted/20 flex min-h-screen flex-col items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-3xl">
          <WorkspaceSwitcherWrapper />
        </div>
      </main>
    </HydrationBoundary>
  );
}
export const metadata = { title: 'Workspaces' };
