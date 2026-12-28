import { getApiUrl } from '@lib/api-url';
import { gatewayUserId } from '@lib/gateway-user-id';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { workspaceName } from '@lib/page-metadata';
import { workspaceResumeCookieName } from '@lib/workspace-landing';
import { getMyWorkspacesOptions, getWorkspaceTreeOptions } from '@notopia-uit/api-gen/index';
import { AiProvider } from '@notopia-uit/ui/contexts/ai-context';
import { HydrationBoundary, dehydrate } from '@tanstack/react-query';
import { SidebarInset, SidebarProvider } from '@ui/components/shadcn/sidebar';
import { SidebarReopenButton } from '@ui/components/sidebar-reopen-button';
import {
  parseSidebarWidthCookie,
  SIDEBAR_STATE_COOKIE,
  SIDEBAR_WIDTH_COOKIE,
} from '@ui/lib/sidebar-width';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { z } from 'zod';

import getQueryClient from '#/get-query-client';

import { WorkspaceContentWrapperWithNav } from './workspace-content-wrapper-with-nav';
import { WorkspaceSideBarWrapper } from './workspace-sidebar-wrapper';

interface WorkspaceLayoutProps {
  children: React.ReactNode;
  params: Promise<{ workspaceId: string }>;
}

export async function generateMetadata({ params }: WorkspaceLayoutProps) {
  const { workspaceId } = await params;
  const name = await workspaceName(workspaceId);
  return {
    title: {
      default: name ? `${name} | Notopia` : 'Workspace | Notopia',
      template: name ? `%s — ${name} | Notopia` : '%s | Notopia',
    },
  };
}

export default async function WorkspaceLayout({ children, params }: WorkspaceLayoutProps) {
  const { workspaceId } = await params;
  if (!z.guid().safeParse(workspaceId).success) {
    notFound();
  }
  const apiUrl = getApiUrl();
  const accessToken = await fetchAccessTokenServerSide();
  const queryClient = getQueryClient();

  const { queryKey: getMyWorkspacesQueryKey, queryFn: getMyworkspacesQueryFn } =
    getMyWorkspacesOptions({ baseUrl: apiUrl, auth: accessToken });
  const { queryKey: getWorkspaceTreeQueryKey, queryFn: getWorkspaceTreeQueryFn } =
    getWorkspaceTreeOptions({
      baseUrl: apiUrl,
      path: {
        workspaceId: workspaceId,
      },
      auth: accessToken,
    });

  try {
    await Promise.all([
      queryClient.prefetchQuery({
        queryKey: getMyWorkspacesQueryKey,
        queryFn: getMyworkspacesQueryFn,
      }),
      queryClient.prefetchQuery({
        queryKey: getWorkspaceTreeQueryKey,
        queryFn: getWorkspaceTreeQueryFn,
      }),
    ]);
  } catch {
    notFound();
  }

  const isMember = queryClient
    .getQueryData(getMyWorkspacesQueryKey)
    ?.some(({ workspace }) => workspace.id === workspaceId);
  const userId = isMember ? gatewayUserId(accessToken) : undefined;

  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get(SIDEBAR_STATE_COOKIE)?.value !== 'false';
  const sidebarWidthPx = parseSidebarWidthCookie(cookieStore.get(SIDEBAR_WIDTH_COOKIE)?.value);

  return (
    <AiProvider
      aiApiUrl={`${new URL(apiUrl.includes('://') ? apiUrl : `http://${apiUrl}`).origin}/ai`}
    >
      <HydrationBoundary state={dehydrate(queryClient)}>
        <WorkspaceContentWrapperWithNav
          workspaceId={workspaceId}
          resumeCookieName={userId ? workspaceResumeCookieName(userId) : undefined}
          meilisearchHost={process.env.MEILISEARCH_HOST}
        >
          <SidebarProvider
            defaultOpen={defaultOpen}
            style={
              sidebarWidthPx
                ? ({ '--sidebar-width': `${sidebarWidthPx}px` } as React.CSSProperties)
                : undefined
            }
          >
            <WorkspaceSideBarWrapper currentWorkspaceId={workspaceId} />
            <SidebarInset className="min-w-0">
              <SidebarReopenButton />
              <div>{children}</div>
            </SidebarInset>
          </SidebarProvider>
        </WorkspaceContentWrapperWithNav>
      </HydrationBoundary>
    </AiProvider>
  );
}
