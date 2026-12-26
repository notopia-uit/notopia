'use client';

import type { Block, MyEditor, MySchema, TableContent } from '@blocknote/core';
import { useHocuspocusProvider } from '@hocuspocus/provider-react';
import { useGetNoteQuery } from '@notopia-uit/api-gen';
import { useAlert } from '@notopia-uit/ui/hooks/use-alert';
import { FileDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { toAppError } from '../lib/errors';
import { Button } from './shadcn/button';
import { Spinner } from './shadcn/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from './shadcn/tooltip';

const CONTENT_DEBOUNCE_MS = 200;

type MyBlock = Block<
  MySchema['blockSchema'],
  MySchema['inlineContentSchema'],
  MySchema['styleSchema']
>;

type MyInlineContent = Extract<MyBlock['content'], readonly unknown[]>[number];

type MyTableContent = TableContent<MySchema['inlineContentSchema'], MySchema['styleSchema']>;

function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

function hasMeaningfulInline(items: readonly MyInlineContent[]): boolean {
  return items.some((item) => {
    switch (item.type) {
      case 'text':
        return isNonEmpty(item.text);
      case 'link':
        return isNonEmpty(item.href) || hasMeaningfulInline(item.content);
      case 'reference':
        return isNonEmpty(item.props.noteId);
      case 'tag':
        return isNonEmpty(item.props.tag);
      default:
        return false;
    }
  });
}

function hasMeaningfulTable(table: MyTableContent): boolean {
  return table.rows.some((row) =>
    row.cells.some((cell) =>
      Array.isArray(cell) ? hasMeaningfulInline(cell) : hasMeaningfulInline(cell.content)
    )
  );
}

function hasExportableContent(editor: MyEditor): boolean {
  const visit = (blocks: readonly MyBlock[]): boolean =>
    blocks.some((block) => {
      if (block.type === 'divider') return true;
      if ('url' in block.props && isNonEmpty(block.props.url)) return true;
      if (Array.isArray(block.content)) {
        if (hasMeaningfulInline(block.content)) return true;
      } else if (block.content?.type === 'tableContent') {
        if (hasMeaningfulTable(block.content)) return true;
      }
      return visit(block.children);
    });
  return visit(editor.document);
}

interface ExportNoteButtonProps {
  noteId: string;
  workspaceId: string;
  currentEditor: MyEditor | null;
}

export function ExportNoteButton({ noteId, workspaceId, currentEditor }: ExportNoteButtonProps) {
  const provider = useHocuspocusProvider();
  const { showAlert } = useAlert();
  const { data: noteData } = useGetNoteQuery({ path: { noteId } });
  const [hasContent, setHasContent] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  useEffect(() => {
    setHasContent(false);
    if (!currentEditor) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;

    const evaluate = () => setHasContent(hasExportableContent(currentEditor));
    const start = () => {
      if (!provider.synced) return;
      // Only the first sync gates availability; local edits still count after a disconnect.
      provider.off('synced', start);
      unsubscribe = currentEditor.onChange(() => {
        if (timer !== undefined) return;
        timer = setTimeout(() => {
          timer = undefined;
          evaluate();
        }, CONTENT_DEBOUNCE_MS);
      });
      evaluate();
    };

    provider.on('synced', start);
    start();
    return () => {
      provider.off('synced', start);
      unsubscribe?.();
      clearTimeout(timer);
    };
  }, [currentEditor, provider]);

  const handleExport = async () => {
    if (!currentEditor || !workspaceId || isExporting) return;
    // Re-check now: the debounced state may still show an exportable note that was just cleared.
    if (!hasExportableContent(currentEditor)) {
      setHasContent(false);
      return;
    }
    setIsExporting(true);
    try {
      const { exportNoteMarkdown } = await import('../lib/export/note-export');
      await exportNoteMarkdown({
        editor: currentEditor,
        noteTitle: noteData?.name ?? '',
        workspaceId,
        origin: window.location.origin,
      });
    } catch (err) {
      if (isMounted.current) {
        showAlert({
          type: 'error',
          title: 'Export Failed',
          message: toAppError(err, 'Could not export this note.').message,
        });
      }
    } finally {
      if (isMounted.current) setIsExporting(false);
    }
  };

  const label = isExporting ? 'Exporting…' : 'Export Markdown';

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleExport}
            disabled={!currentEditor || !workspaceId || !hasContent || isExporting}
            aria-label="Export Markdown"
          >
            {isExporting ? (
              <Spinner aria-hidden="true" />
            ) : (
              <FileDown aria-hidden="true" className="size-4" />
            )}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
