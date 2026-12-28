import { noteName, workspaceName } from '@lib/page-metadata';

import { NoteDocumentTitle } from '../note-document-title';
import { LocalNoteGraphViewBoundary } from './note-graph-view-boundary';

export default async function GraphPage({
  params,
}: {
  params: Promise<{ noteId: string; workspaceId: string }>;
}) {
  const { noteId, workspaceId } = await params;
  return (
    <div className="h-screen w-full">
      <NoteDocumentTitle noteId={noteId} workspaceName={await workspaceName(workspaceId)} graph />
      <LocalNoteGraphViewBoundary noteId={noteId} workspaceId={workspaceId} />
    </div>
  );
}
export async function generateMetadata({ params }: { params: Promise<{ noteId: string }> }) {
  const { noteId } = await params;
  const name = await noteName(noteId);
  return { title: name ? `${name} graph` : 'Note graph' };
}
