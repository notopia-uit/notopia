import { getApiUrl } from '@lib/api-url';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { getMyWorkspacesOptions } from '@notopia-uit/api-gen/index';
import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import { WorkspaceWelcome } from '@ui/components/workspace-welcome';
import { notFound } from 'next/navigation';

interface WorkspacePageProps {
  params: Promise<{ workspaceId: string }>;
}

export const dynamic = 'force-dynamic';

export default async function WorkspaceIndexPage({ params }: WorkspacePageProps) {
  const { workspaceId } = await params;
  const queryClient = new QueryClient();

  const { queryKey, queryFn } = getMyWorkspacesOptions({
    baseUrl: getApiUrl(),
    auth: await fetchAccessTokenServerSide(),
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

  const workspacesData = queryClient.getQueryData<any>(queryKey);
  const currentWorkspace = workspacesData?.find((w: any) => w.workspace.id === workspaceId);

  if (!currentWorkspace) {
    notFound();
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <WorkspaceWelcome
        workspaceId={currentWorkspace.workspace.id}
        workspaceName={currentWorkspace.workspace.name}
        workspaceSlug={currentWorkspace.workspace.slug}
      />
    </HydrationBoundary>
  );
}
