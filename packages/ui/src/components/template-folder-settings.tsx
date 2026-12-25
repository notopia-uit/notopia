'use client';

import {
  getWorkspaceTemplateFolderOptions,
  useClearWorkspaceTemplateFolderMutation,
  useSetWorkspaceTemplateFolderMutation,
} from '@notopia-uit/api-gen';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { toAppError } from '../lib/errors';
import { Button } from './shadcn/button';
import { Input } from './shadcn/input';
import { Label } from './shadcn/label';

export function TemplateFolderSettings({ workspaceId }: { workspaceId: string }) {
  const path = { workspaceId };
  const folder = useQuery(getWorkspaceTemplateFolderOptions({ path, cache: 'no-store' }));
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [feedback, setFeedback] = useState<string>();

  const refreshFolder = async (message: string) => {
    await folder.refetch();
    setDraft(null);
    setFeedback(message);
  };
  const setTemplate = useSetWorkspaceTemplateFolderMutation({
    onSuccess: () => refreshFolder('Template folder saved.'),
    onError: (err) => setError(toAppError(err, 'Could not save the template folder.').message),
  });
  const clearTemplate = useClearWorkspaceTemplateFolderMutation({
    onSuccess: () => refreshFolder('Template folder cleared.'),
    onError: (err) => setError(toAppError(err, 'Could not clear the template folder.').message),
  });
  const busy = setTemplate.isPending || clearTemplate.isPending;
  const value = draft ?? folder.data?.path ?? '';

  return (
    <form
      id="template-folder"
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!value || busy) return;
        setError(undefined);
        setFeedback(undefined);
        setTemplate.mutate({ path, body: { path: value } });
      }}
    >
      <Label htmlFor="template-folder-path">Template folder</Label>
      <p id="template-folder-help" className="text-muted-foreground text-sm">
        Enter a workspace-relative path, such as <code>Templates/</code> or{' '}
        <code>Projects/Templates/</code>. Paths are case-sensitive. Only notes directly inside this
        folder can be inserted as templates.
      </p>
      <Input
        id="template-folder-path"
        aria-describedby={
          error ? 'template-folder-help template-folder-error' : 'template-folder-help'
        }
        aria-invalid={!!error}
        autoComplete="off"
        placeholder="Templates/"
        value={value}
        disabled={busy || folder.isPending || folder.isError}
        onChange={(event) => {
          setDraft(event.target.value);
          setError(undefined);
          setFeedback(undefined);
        }}
      />
      {folder.isPending && <p role="status">Loading the template folder…</p>}
      {folder.isError && (
        <p role="alert" className="text-destructive text-sm">
          Could not load the template folder.{' '}
          <Button variant="link" type="button" onClick={() => void folder.refetch()}>
            Retry
          </Button>
        </p>
      )}
      {folder.data?.folderId && !folder.data.active && (
        <p className="text-muted-foreground text-sm">
          This folder is unavailable. If it’s in the Recycle Bin, restoring it will make its
          templates available again.
        </p>
      )}
      {error && (
        <p id="template-folder-error" role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      {feedback && (
        <p role="status" className="text-muted-foreground text-sm">
          {feedback}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={!value || busy || folder.isPending || folder.isError}>
          {setTemplate.isPending ? 'Saving…' : 'Save template folder'}
        </Button>
        {folder.data?.folderId && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setError(undefined);
              setFeedback(undefined);
              clearTemplate.mutate({ path });
            }}
          >
            {clearTemplate.isPending ? 'Clearing…' : 'Clear'}
          </Button>
        )}
      </div>
    </form>
  );
}
