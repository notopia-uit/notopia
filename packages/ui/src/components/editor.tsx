'use client';

import '@notopia-uit/lib/yjs';
import '@notopia-uit/lib/hocuspocus';
import '@blocknote/core/fonts/inter.css';
import '@blocknote/shadcn/style.css';
import type { MyEditor } from '@blocknote/core';
import { getMyWorkspacesOptions } from '@notopia-uit/api-gen';
import { NavigationProvider } from '@notopia-uit/ui/contexts/navigation-context';
import { useEditorState } from '@notopia-uit/ui/hooks/use-editor-state';
import { getAuthClient } from '@notopia-uit/ui/lib/auth-client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';

import { getDeterministicColor } from './../lib/utils/color';
import { WorkspacePlanInfo } from './billing/plan-access-notice';
import { EditorCore } from './editor-core';
import { EditorToolbar, EditorToolbarActions } from './editor-toolbar';
import { NoteTitle } from './note-title';
import { TableOfContents } from './table-of-contents';

export default function Editor({
  noteId,
  workspaceId,
  onNavigate,
  apiUrl,
}: {
  noteId: string;
  workspaceId?: string;
  onNavigate: (href: string) => void;
  apiUrl: string;
}) {
  const { data: sessionData } = getAuthClient().useSession();

  const sessionUser = useMemo(
    () => ({
      name: sessionData?.user?.name ?? 'Anonymous',
      color: getDeterministicColor(sessionData?.user?.id ?? 'anonymous'),
      avatar: sessionData?.user?.image ?? '',
    }),
    [sessionData?.user?.name, sessionData?.user?.id, sessionData?.user?.image]
  );

  const [editorInstance, setEditorInstance] = useState<MyEditor | null>(null);
  const { isModified, isCommitingDocument, handleSave } = useEditorState(noteId);

  const { data: allWorkspaceData } = useQuery({
    ...getMyWorkspacesOptions({}),
  });
  const currentWorkspace = allWorkspaceData?.find((ws) => ws.workspace.id === workspaceId);
  const isViewer = currentWorkspace?.role === 'viewer';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'g') {
        e.preventDefault();
        onNavigate(`/workspace/${workspaceId}/note/${noteId}/graph`);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onNavigate, workspaceId, noteId]);

  return (
    <div className="relative min-h-screen">
      <div className="sticky top-0 z-40">
        <NoteTitle noteId={noteId} workspaceId={workspaceId} />
        <EditorToolbar countEditor={editorInstance ?? undefined}>
          <EditorToolbarActions
            noteId={noteId}
            workspaceId={workspaceId ?? ''}
            currentEditor={editorInstance}
            onNavigate={onNavigate}
            isViewer={isViewer}
            isModified={isModified}
            isCommitting={isCommitingDocument}
            onCommit={handleSave}
          />
        </EditorToolbar>
      </div>
      {!isViewer && <WorkspacePlanInfo workspaceId={workspaceId} area="auto-commit" />}
      <NavigationProvider workspaceId={workspaceId ?? ''} onNavigate={onNavigate}>
        <EditorCore
          sessionUser={sessionUser}
          noteId={noteId}
          workspaceId={workspaceId}
          isViewer={isViewer}
          canInsertTemplates={
            currentWorkspace?.role === 'owner' || currentWorkspace?.role === 'editor'
          }
          apiUrl={apiUrl}
          onEditorReady={setEditorInstance}
          showToolbar={false}
        />
      </NavigationProvider>

      {editorInstance && <TableOfContents editor={editorInstance} />}
    </div>
  );
}
