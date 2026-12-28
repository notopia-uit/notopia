import { assistantCapabilities, assistantId } from '@lib/assistant-route';
import { gatewayUserId } from '@lib/gateway-user-id';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { getMyWorkspaces } from '@notopia-uit/api-gen';
import { notFound } from 'next/navigation';

import { AssistantBoundary } from './assistant-boundary';

export default async function AssistantLayout({
  params,
  children,
}: {
  params: Promise<{ workspaceId: string }>;
  children: React.ReactNode;
}) {
  const { workspaceId } = await params;
  if (!assistantId.test(workspaceId)) notFound();
  const apiUrl = process.env.API_URL;
  if (!apiUrl) throw new Error('API_URL is not set');
  const origin = new URL(apiUrl.includes('://') ? apiUrl : `http://${apiUrl}`);
  const token = await fetchAccessTokenServerSide();
  let membership;
  try {
    const { data } = await getMyWorkspaces({
      baseUrl: origin.origin,
      auth: () => Promise.resolve(token),
      throwOnError: true,
    });
    membership = data.find((item) => item.workspace.id === workspaceId);
  } catch {
    console.error('Assistant workspace access could not be loaded.');
    notFound();
  }
  if (!membership) notFound();
  const userId = gatewayUserId(token);
  if (!userId) throw new Error('Missing assistant viewer identity.');

  origin.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:';
  origin.pathname = '/document/ws/document';
  return (
    <>
      <AssistantBoundary
        key={workspaceId}
        workspaceId={workspaceId}
        workspaceName={membership.workspace.name}
        userId={userId}
        capabilities={assistantCapabilities(membership.role)}
        apiUrl={apiUrl}
        documentWsUrl={process.env.DOCUMENT_WS_URL || origin.toString()}
      />
      {children}
    </>
  );
}
