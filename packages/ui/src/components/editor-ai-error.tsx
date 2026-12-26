'use client';

import type { MyEditor } from '@blocknote/core';
import { AIExtension } from '@blocknote/xl-ai';
import { AlertCircleIcon } from 'lucide-react';
import { useCallback, useSyncExternalStore } from 'react';

import { AiUpgradeAction } from './billing/ai-upgrade-action';
import { Alert, AlertDescription, AlertTitle } from './shadcn/alert';
import { Button } from './shadcn/button';

export function EditorAiError({ editor, workspaceId }: { editor: MyEditor; workspaceId?: string }) {
  const ai = editor.getExtension(AIExtension);
  const subscribe = useCallback(
    (listener: () => void) => ai?.store.subscribe(listener) ?? (() => {}),
    [ai]
  );
  const getSnapshot = useCallback(() => ai?.store.state.aiMenuState ?? 'closed', [ai]);
  const state = useSyncExternalStore(subscribe, getSnapshot, () => 'closed' as const);
  if (state === 'closed' || state.status !== 'error') return null;
  const message =
    state.error instanceof Error ? state.error.message : 'The AI request failed. Please try again.';
  return (
    <Alert variant="destructive" className="my-2">
      <AlertCircleIcon aria-hidden="true" />
      <AlertTitle>AI request failed</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <div className="col-start-2 mt-2 flex flex-wrap gap-2">
        <AiUpgradeAction error={state.error} workspaceId={workspaceId} />
        <Button type="button" variant="outline" size="sm" onClick={() => ai?.closeAIMenu()}>
          Dismiss
        </Button>
      </div>
    </Alert>
  );
}
