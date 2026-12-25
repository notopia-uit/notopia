'use client';

import type { MyEditor } from '@blocknote/core';
import { useHocuspocusProvider } from '@hocuspocus/provider-react';
import { useEffect, useState } from 'react';

import { countBody } from '../block-note/body-count';
import { Button } from './shadcn/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from './shadcn/popover';

const COUNT_INTERVAL_MS = 200;
const numberFormat = new Intl.NumberFormat();

export function EditorBodyCount({ editor }: { editor: MyEditor }) {
  const provider = useHocuspocusProvider();
  const [snapshot, setSnapshot] = useState<{
    editor: MyEditor;
    provider: typeof provider;
    totals: ReturnType<typeof countBody>;
  }>();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;

    const update = () => {
      setSnapshot({ editor, provider, totals: countBody(editor.document) });
    };
    const start = () => {
      if (!provider.synced) return;
      // Only the first sync gates counting; local edits still count after a disconnect.
      provider.off('synced', start);
      unsubscribe = editor.onChange(() => {
        if (timer !== undefined) return;
        timer = setTimeout(() => {
          timer = undefined;
          update();
        }, COUNT_INTERVAL_MS);
      });
      update();
    };

    provider.on('synced', start);
    start();
    return () => {
      provider.off('synced', start);
      unsubscribe?.();
      clearTimeout(timer);
    };
  }, [editor, provider]);

  const totals =
    snapshot?.editor === editor && snapshot.provider === provider ? snapshot.totals : undefined;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="tabular-nums">
          {totals
            ? `${numberFormat.format(totals.words)} ${totals.words === 1 ? 'word' : 'words'}`
            : 'Counting…'}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Note body count" className="w-48" side="bottom">
        <PopoverTitle>Note body count</PopoverTitle>
        {totals ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
            <dt>Words</dt>
            <dd>{numberFormat.format(totals.words)}</dd>
            <dt>Characters</dt>
            <dd>{numberFormat.format(totals.characters)}</dd>
          </dl>
        ) : (
          <p className="text-muted-foreground">Waiting for the note to load…</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
