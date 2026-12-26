'use client';

import type { MyEditor } from '@blocknote/core';
import { getTemplateContent, listWorkspaceTemplatesOptions } from '@notopia-uit/api-gen';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { useDebouncedValue } from '../hooks/use-debounced-value';
import { toAppError } from '../lib/errors';
import { Button } from './shadcn/button';
import { Command, CommandInput, CommandItem, CommandList } from './shadcn/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './shadcn/dialog';

type EditorBlock = MyEditor['document'][number];
type InsertBlock = Parameters<MyEditor['insertBlocks']>[0][number];

function copyBlock(block: EditorBlock): InsertBlock {
  return { ...block, id: undefined, children: block.children.map(copyBlock) };
}

function isEmptyTextBlock(block: EditorBlock) {
  return (
    block.children.length === 0 &&
    Array.isArray(block.content) &&
    block.content.every((inline) => inline.type === 'text' && !inline.text.trim())
  );
}

interface InsertTemplateDialogProps {
  workspaceId: string;
  noteId: string;
  anchorId: string;
  editor: MyEditor;
  onClose: () => void;
}

export function InsertTemplateDialog({
  workspaceId,
  noteId,
  anchorId,
  editor,
  onClose,
}: InsertTemplateDialogProps) {
  const [search, setSearch] = useState('');
  const [insertError, setInsertError] = useState<string>();
  const [inserting, setInserting] = useState(false);
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);

  const query = useDebouncedValue(search.trim(), 200);
  const templates = useQuery({
    ...listWorkspaceTemplatesOptions({
      path: { workspaceId },
      query: { query, excludeNoteId: noteId },
      cache: 'no-store',
    }),
    refetchOnMount: 'always',
    refetchInterval: 5_000,
  });
  const searching = templates.isPending || search.trim() !== query;
  const nameCounts = new Map<string, number>();
  for (const { name } of templates.data?.templates ?? []) {
    const key = name.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  function close() {
    request.current?.abort();
    onClose();
  }

  async function insert(templateNoteId: string) {
    if (request.current) return;
    const pending = new AbortController();
    request.current = pending;
    setInserting(true);
    setInsertError(undefined);
    try {
      const result = await getTemplateContent({
        path: { documentId: noteId },
        query: { templateNoteId },
        cache: 'no-store',
        signal: pending.signal,
      });
      if (pending.signal.aborted) return;
      if (result.error) {
        if (result.response?.status === 404) void templates.refetch();
        throw toAppError(result.error, 'Could not load the template.');
      }
      const content = result.data?.content as EditorBlock[] | undefined;
      if (!content) {
        throw new Error('This template has no committed content. Commit the template first.');
      }
      if (content.every((block) => block.type === 'paragraph' && isEmptyTextBlock(block))) {
        throw new Error('The latest committed version of this template is empty.');
      }
      const anchor = editor.getBlock(anchorId);
      if (!editor.isEditable || !anchor) {
        throw new Error('The original insertion point is no longer editable. Close and try again.');
      }
      const blocks = content.map(copyBlock);
      if (
        Array.isArray(anchor.content) &&
        anchor.content.length === 0 &&
        anchor.children.length === 0
      ) {
        editor.replaceBlocks([anchor], blocks);
      } else {
        editor.insertBlocks(blocks, anchor, 'after');
      }
      close();
    } catch (error) {
      if (!pending.signal.aborted) {
        setInsertError(toAppError(error, 'Could not insert the template.').message);
      }
    } finally {
      request.current = null;
      if (!pending.signal.aborted) setInserting(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Insert template</DialogTitle>
          <DialogDescription>
            Copy the latest committed version of a template into this note.
          </DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false}>
          <CommandInput
            aria-label="Search templates"
            placeholder="Search templates…"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList className="mt-2">
            {searching && (
              <p role="status" className="p-2">
                Loading templates…
              </p>
            )}
            {!searching &&
              !templates.isError &&
              templates.data?.active &&
              templates.data.templates.map(({ id, name }) => (
                <CommandItem
                  key={id}
                  value={id}
                  disabled={inserting}
                  onSelect={() => void insert(id)}
                >
                  <span className="truncate">{name}</span>
                  {(nameCounts.get(name.toLowerCase()) ?? 0) > 1 && (
                    <span className="text-muted-foreground text-xs">· {id.slice(-8)}</span>
                  )}
                </CommandItem>
              ))}
          </CommandList>
        </Command>
        {!searching && templates.isError && (
          <p role="alert" className="text-destructive text-sm">
            {toAppError(templates.error, 'Could not load templates.').message}{' '}
            <Button variant="link" onClick={() => void templates.refetch()}>
              Retry
            </Button>
          </p>
        )}
        {!searching &&
          !templates.isError &&
          templates.data &&
          (templates.data.active ? (
            templates.data.templates.length === 0 && (
              <p className="text-muted-foreground text-sm">
                {query
                  ? 'No templates match your search.'
                  : 'There are no templates in this folder.'}
              </p>
            )
          ) : (
            <p className="text-muted-foreground text-sm">
              No active template folder is configured.{' '}
              <Link
                href={`/workspace/${workspaceId}/settings/general#template-folder`}
                className="underline underline-offset-2"
              >
                Open template settings
              </Link>
            </p>
          ))}
        {inserting && (
          <p role="status" className="text-sm">
            Loading committed content…
          </p>
        )}
        {insertError && (
          <p role="alert" className="text-destructive text-sm">
            {insertError}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
