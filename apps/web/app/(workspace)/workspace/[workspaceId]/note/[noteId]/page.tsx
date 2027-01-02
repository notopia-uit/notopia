import { HocuspocusProviderWebsocketComponent, HocuspocusRoom } from '@hocuspocus/provider-react';
import { fetchAccessTokenServerSide } from '@lib/get-access-token';
import { noteName, workspaceName } from '@lib/page-metadata';
import { notFound } from 'next/navigation';
import { z } from 'zod';

import { EditorBoundary } from './editor-boundary';
import { NoteDocumentTitle } from './note-document-title';

export async function generateMetadata({ params }: { params: Promise<{ noteId: string }> }) {
  const { noteId } = await params;
  return { title: (await noteName(noteId)) || 'Note' };
}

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
  return (
    <div className="p-4">
      <NoteDocumentTitle noteId={noteId} workspaceName={await workspaceName(workspaceId)} />
      <HocuspocusProviderWebsocketComponent url={process.env.DOCUMENT_WS_URL}>
        <HocuspocusRoom name={noteId} token={token}>
          <EditorBoundary noteId={noteId} workspaceId={workspaceId} />
        </HocuspocusRoom>
      </HocuspocusProviderWebsocketComponent>
    </div>
  );
}
