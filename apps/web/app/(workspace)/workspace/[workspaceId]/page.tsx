import { getApiUrl } from '@lib/api-url';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { workspaceName } from '@lib/page-metadata';
import { NoteWorkspaceRole, getMyWorkspacesOptions } from '@notopia-uit/api-gen/index';
import { HydrationBoundary, QueryClient, dehydrate } from '@tanstack/react-query';
import { WorkspaceWelcome } from '@ui/components/workspace-welcome';
import { notFound } from 'next/navigation';

interface WorkspacePageProps {
  params: Promise<{ workspaceId: string }>;
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: WorkspacePageProps) {
  const { workspaceId } = await params;
  return { title: (await workspaceName(workspaceId)) || 'Workspace' };
}

export default async function WorkspaceIndexPage({ params }: WorkspacePageProps) {
  const { workspaceId } = await params;
  const queryClient = new QueryClient();

  const options = getMyWorkspacesOptions({
    baseUrl: getApiUrl(),
    auth: await fetchAccessTokenServerSide(),
  });

  try {
    await queryClient.prefetchQuery({
      ...options,
      staleTime: 1000 * 60 * 60,
    });
  } catch {
    notFound();
  }

  const workspacesData = queryClient.getQueryData(options.queryKey);
  const currentWorkspace = workspacesData?.find((w) => w.workspace.id === workspaceId);

  if (!currentWorkspace) {
    notFound();
  }

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <WorkspaceWelcome
        workspaceId={currentWorkspace.workspace.id}
        workspaceName={currentWorkspace.workspace.name}
        workspaceSlug={currentWorkspace.workspace.slug}
        canCreateNote={currentWorkspace.role !== NoteWorkspaceRole.VIEWER}
      />
    </HydrationBoundary>
  );
}
