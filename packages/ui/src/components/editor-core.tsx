'use client';

import type { Chat } from '@ai-sdk/react';
import { BlockNoteEditor } from '@blocknote/core';
import { MyEditor } from '@blocknote/core';
import { en } from '@blocknote/core/locales';
import { withCollaboration } from '@blocknote/core/yjs';
import { getMathSlashMenuItems } from '@blocknote/math-block';
import {
  SuggestionMenuController,
  getDefaultReactSlashMenuItems,
  useCreateBlockNote,
} from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import { AIExtension, AIMenuController, getAISlashMenuItems } from '@blocknote/xl-ai';
import { en as aiEn } from '@blocknote/xl-ai/locales';
import { useHocuspocusProvider } from '@hocuspocus/provider-react';
import { type CollaborationUser } from '@notopia-uit/lib/block-note';
import {
  createBlockNoteSchema,
  getNoteMenuItems,
  getTagMenuItems,
  searchNotesFromMeilisearch,
  searchTagsFromMeilisearch,
} from '@notopia-uit/ui/block-note';
import { getMenuItemsWithState } from '@notopia-uit/ui/block-note/menu-states';
import { useMeilisearch } from '@notopia-uit/ui/contexts/meilisearch-context';
import { useAiTransport } from '@notopia-uit/ui/hooks/use-ai-transport';
import { useSearchCache } from '@notopia-uit/ui/hooks/use-search-cache';
import { uploadDocumentAttachment } from '@notopia-uit/ui/lib/actions/upload';
import type { UIMessage } from 'ai';
import { FilePlus } from 'lucide-react';
import { useTheme } from 'next-themes';
import { forwardRef, useMemo, useCallback, useEffect, useState } from 'react';

import { EditorAiError } from './editor-ai-error';
import { EditorToolbar } from './editor-toolbar';
import { InsertTemplateDialog } from './insert-template-dialog';
import { NoteSuggestionMenu } from './note-suggestion-menu';

interface EditorCoreProps {
  sessionUser?: {
    name: string;
    color: string;
    avatar: string;
  };
  noteId: string;
  workspaceId?: string;
  isViewer?: boolean;
  canInsertTemplates?: boolean;
  apiUrl: string;
  onEditorReady?: (editor: MyEditor) => void;
  assistantChat?: Chat<UIMessage>;
  showBodyCount?: boolean;
  showToolbar?: boolean;
}

export const EditorCore = forwardRef<BlockNoteEditor | null, EditorCoreProps>(function EditorCore(
  {
    sessionUser,
    noteId,
    workspaceId,
    isViewer,
    canInsertTemplates,
    apiUrl,
    onEditorReady,
    assistantChat,
    showBodyCount,
    showToolbar = true,
  },
  ref
) {
  const { resolvedTheme } = useTheme();
  const mySchema = useMemo(() => createBlockNoteSchema({ apiUrl }), [apiUrl]);
  const transport = useAiTransport({ noteId });
  const provider = useHocuspocusProvider();
  const meilisearchClient = useMeilisearch();
  const [templateAnchor, setTemplateAnchor] = useState<{ noteId: string; blockId: string }>();

  const uploadFile = useCallback(
    async (file: File): Promise<string> => {
      return uploadDocumentAttachment(noteId, file);
    },
    [noteId]
  );

  const resolveFileUrl = useCallback((url: string): Promise<string> => {
    return Promise.resolve(url);
  }, []);

  const editor = useCreateBlockNote(
    withCollaboration({
      schema: mySchema,
      collaboration: {
        provider: {
          awareness: provider.awareness ? provider.awareness : undefined,
        },
        fragment: provider.document.getXmlFragment('prosemirror'),
        user: (sessionUser ?? {
          name: 'Anonymous',
          color: '#999999',
          avatar: 'https://placehold.net/default.svg',
        }) satisfies CollaborationUser,
      },
      dictionary: {
        ...en,
        ai: aiEn,
      },
      extensions: [
        AIExtension(assistantChat ? { chatProvider: () => assistantChat } : { transport }),
      ],
      uploadFile,
      resolveFileUrl,
    })
  );

  useEffect(() => {
    if (ref) {
      (ref as React.RefObject<any>).current = editor;
    }
    if (onEditorReady) {
      onEditorReady(editor);
    }
    return () => {
      if (ref) {
        (ref as React.RefObject<any>).current = null;
      }
    };
  }, [editor, ref, onEditorReady]);

  const noteSearchFn = useCallback(
    (query: string) => {
      if (!meilisearchClient) return Promise.resolve([]);
      return searchNotesFromMeilisearch(meilisearchClient, query);
    },
    [meilisearchClient]
  );

  const tagSearchFn = useCallback(
    (query: string) => {
      if (!meilisearchClient) return Promise.resolve([]);
      return searchTagsFromMeilisearch(meilisearchClient, query);
    },
    [meilisearchClient]
  );

  const { search: searchNotesWithCache } = useSearchCache(noteSearchFn);
  const { search: searchTagsWithCache } = useSearchCache(tagSearchFn);

  const handleNoteMenuSearch = useCallback(
    async (query: string) => {
      const result = await searchNotesWithCache(query);
      const menuItems = getNoteMenuItems(editor, query, result.data || []);
      return getMenuItemsWithState({
        items: menuItems,
        isLoading: result.isLoading,
        error: result.error,
        query,
      });
    },
    [searchNotesWithCache, editor]
  );

  const handleTagMenuSearch = useCallback(
    async (query: string) => {
      const result = await searchTagsWithCache(query);
      const menuItems = getTagMenuItems(editor, query, result.data || []);
      return getMenuItemsWithState({
        items: menuItems,
        isLoading: result.isLoading,
        error: result.error,
        query,
      });
    },
    [searchTagsWithCache, editor]
  );

  const handleSlashMenuSearch = useCallback(
    (query: string) => {
      const items = [
        ...(assistantChat ? [] : getAISlashMenuItems(editor)),
        ...getDefaultReactSlashMenuItems(editor),
        ...getMathSlashMenuItems(editor),
      ];
      if (workspaceId && canInsertTemplates && !isViewer) {
        items.push({
          title: 'Insert template',
          onItemClick: () =>
            setTemplateAnchor({ noteId, blockId: editor.getTextCursorPosition().block.id }),
          icon: <FilePlus className="size-4" />,
          subtext: 'Copy blocks from a workspace template',
          aliases: ['template'],
          group: 'Templates',
        });
      }
      const q = query.trim().toLowerCase();
      if (!q) {
        return Promise.resolve(items);
      }
      return Promise.resolve(
        items.filter(
          (item) =>
            item.title.toLowerCase().includes(q) ||
            item.aliases?.some((alias) => alias.toLowerCase().includes(q))
        )
      );
    },
    [editor, assistantChat, workspaceId, canInsertTemplates, isViewer, noteId]
  );

  return (
    <>
      {showToolbar && (
        <div className="sticky top-0 z-40">
          <EditorToolbar countEditor={showBodyCount ? editor : undefined} />
        </div>
      )}
      <EditorAiError editor={editor} workspaceId={workspaceId} />
      <BlockNoteView
        editor={editor}
        theme={resolvedTheme as 'light' | 'dark'}
        editable={!isViewer}
        slashMenu={false}
      >
        {!assistantChat && <AIMenuController />}

        <SuggestionMenuController triggerCharacter={'/'} getItems={handleSlashMenuSearch} />

        <SuggestionMenuController triggerCharacter={'#'} getItems={handleTagMenuSearch} />

        <SuggestionMenuController
          triggerCharacter={'@'}
          getItems={handleNoteMenuSearch}
          suggestionMenuComponent={NoteSuggestionMenu}
          onItemClick={(item) => item.onItemClick?.()}
        />
      </BlockNoteView>
      {workspaceId && canInsertTemplates && !isViewer && templateAnchor?.noteId === noteId && (
        <InsertTemplateDialog
          key={`${workspaceId}/${noteId}/${templateAnchor.blockId}`}
          workspaceId={workspaceId}
          noteId={noteId}
          anchorId={templateAnchor.blockId}
          editor={editor}
          onClose={() => setTemplateAnchor(undefined)}
        />
      )}
    </>
  );
});
