import { HocuspocusProviderWebsocketComponent, HocuspocusRoom } from '@hocuspocus/provider-react';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { notFound } from 'next/navigation';
import { z } from 'zod';

import { EditorBoundary } from './editor-boundary';

export default async function NotePage({
  params,
}: {
  params: Promise<{ noteId: string; workspaceId: string }>;
}) {
  const { noteId, workspaceId } = await params;
  if (!z.guid().safeParse(noteId).success) {
    notFound();
  }
  const token = await fetchAccessTokenServerSide();
  const apiUrl = process.env.API_URL;
  if (!apiUrl) {
    throw new Error('API_URL is not set');
  }
  return (
    <div className="p-4">
      <HocuspocusProviderWebsocketComponent url={process.env.DOCUMENT_WS_URL}>
        <HocuspocusRoom name={noteId} token={token}>
          <EditorBoundary noteId={noteId} workspaceId={workspaceId} apiUrl={apiUrl} />
        </HocuspocusRoom>
      </HocuspocusProviderWebsocketComponent>
    </div>
  );
}
