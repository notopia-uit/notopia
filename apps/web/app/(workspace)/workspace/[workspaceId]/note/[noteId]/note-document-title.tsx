'use client';

import { documentTitle } from '@lib/document-title';
import { useGetNoteQuery } from '@notopia-uit/api-gen';
import { useEffect } from 'react';

export function NoteDocumentTitle({
  noteId,
  workspaceName,
  graph = false,
}: {
  noteId: string;
  workspaceName?: string;
  graph?: boolean;
}) {
  const { data } = useGetNoteQuery({ path: { noteId } });

  useEffect(() => {
    const name = data?.name || 'Note';
    const title = graph ? `${name} graph` : name;
    document.title = documentTitle(title, 'Note', workspaceName);
  }, [data?.name, workspaceName, graph]);

  return null;
}
