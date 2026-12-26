import type { MyEditor } from '@blocknote/core';

import {
  download,
  markdown,
  referenceIds,
  safeName,
  transformBlocks,
  type ExportBlock,
} from './common';

export async function exportNoteMarkdown({
  editor,
  noteTitle,
  workspaceId,
  origin,
}: {
  editor: MyEditor;
  noteTitle: string;
  workspaceId: string;
  origin: string;
}): Promise<void> {
  const blocks = editor.document as ExportBlock[];
  const { getNote } = await import('@notopia-uit/api-gen');
  const labels = new Map<string, string>();
  await Promise.all(
    [...referenceIds(blocks)].map(async (id) => {
      try {
        const result = await getNote({ path: { noteId: id } });
        if (result.data?.name) labels.set(id, result.data.name);
      } catch {
        // A deleted or inaccessible reference can still be exported by ID.
      }
    })
  );
  const transformed = transformBlocks(
    blocks,
    (id) => ({
      href: new URL(
        `/workspace/${encodeURIComponent(workspaceId)}/note/${encodeURIComponent(id)}`,
        origin
      ).href,
      label: labels.get(id) || id,
    }),
    (url) => url
  );
  download(
    markdown(editor, transformed),
    `${safeName(noteTitle, '.md')}.md`,
    'text/markdown;charset=utf-8'
  );
}
