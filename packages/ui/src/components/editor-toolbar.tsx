'use client';

import type { MyEditor } from '@blocknote/core';
import {
  useHocuspocusAwareness,
  useHocuspocusConnectionStatus,
  useHocuspocusSyncStatus,
} from '@hocuspocus/provider-react';
import { CloudCheck, CloudUpload, Network, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { EditorBodyCount } from './editor-body-count';
import { ExportNoteButton } from './export-note-button';
import { Icons } from './icons';
import { NoteLinksModal } from './note-links-modal';
import { RevisionModal } from './revision-modal';
import { Avatar, AvatarFallback, AvatarImage } from './shadcn/avatar';
import { Button } from './shadcn/button';
import { Spinner } from './shadcn/spinner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './shadcn/tooltip';

const connectionStates = {
  connected: { label: 'Connected', icon: Wifi, iconClassName: 'size-4' },
  connecting: {
    label: 'Connecting',
    icon: RefreshCw,
    iconClassName: 'size-4 motion-safe:animate-spin',
  },
  disconnected: { label: 'Offline', icon: WifiOff, iconClassName: 'text-destructive size-4' },
};

export function EditorToolbar({
  countEditor,
  children,
}: {
  countEditor?: MyEditor;
  children?: ReactNode;
}) {
  const connection = useHocuspocusConnectionStatus();
  const sync = useHocuspocusSyncStatus();
  const users = useHocuspocusAwareness().filter(({ user }) => user);
  const { label, icon: ConnectionIcon, iconClassName } = connectionStates[connection];
  const isSyncing = sync === 'syncing';
  const syncLabel = isSyncing ? 'Saving changes…' : 'All changes saved to server';

  return (
    <TooltipProvider>
      <div className="bg-background/95 supports-backdrop-filter:bg-background/60 @container border-b px-3 py-2 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs">
            <Tooltip>
              <TooltipTrigger asChild>
                <output className="inline-flex shrink-0 items-center gap-1.5">
                  <ConnectionIcon aria-hidden="true" className={iconClassName} />
                  <span className={children ? 'sr-only @md:not-sr-only' : undefined}>{label}</span>
                </output>
              </TooltipTrigger>
              <TooltipContent>{label}</TooltipContent>
            </Tooltip>

            {connection === 'connected' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <output className="inline-flex shrink-0">
                    {isSyncing ? (
                      <CloudUpload aria-hidden="true" className="size-4" />
                    ) : (
                      <CloudCheck aria-hidden="true" className="size-4" />
                    )}
                    <span className="sr-only">{syncLabel}</span>
                  </output>
                </TooltipTrigger>
                <TooltipContent>{syncLabel}</TooltipContent>
              </Tooltip>
            )}

            {countEditor && <EditorBodyCount editor={countEditor} />}

            {users.length > 0 && (
              <div className={children ? 'hidden @min-[22rem]:block' : undefined}>
                <div className="flex items-center gap-1.5">
                  <div className="flex -space-x-1.5">
                    {users.slice(0, 3).map(({ clientId, user }) => (
                      <Tooltip key={clientId}>
                        <TooltipTrigger asChild>
                          <Avatar className="border-background ring-border size-6 border-2 ring-1">
                            <AvatarImage src={user.avatar} alt={user.name} />
                            <AvatarFallback
                              style={{ backgroundColor: user.color }}
                              className="text-[10px] text-white"
                            >
                              <span aria-hidden="true">
                                {user.name.slice(0, 2).toUpperCase() || '??'}
                              </span>
                              <span className="sr-only">{user.name}</span>
                            </AvatarFallback>
                          </Avatar>
                        </TooltipTrigger>
                        <TooltipContent>{user.name}</TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                  {users.length > 3 && (
                    <span className="whitespace-nowrap">
                      +{users.length - 3}
                      <span className="sr-only"> more collaborators</span>
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
          {children}
        </div>
      </div>
    </TooltipProvider>
  );
}

interface EditorToolbarActionsProps {
  noteId: string;
  workspaceId: string;
  currentEditor: MyEditor | null;
  onNavigate: (href: string) => void;
  isViewer: boolean;
  isModified: boolean;
  isCommitting: boolean;
  onCommit: () => void;
}

export function EditorToolbarActions({
  noteId,
  workspaceId,
  currentEditor,
  onNavigate,
  isViewer,
  isModified,
  isCommitting,
  onCommit,
}: EditorToolbarActionsProps) {
  const handleGraphOpen = () => {
    onNavigate(`/workspace/${workspaceId}/note/${noteId}/graph`);
  };

  const commitLabel = isCommitting ? 'Committing…' : 'Commit changes';

  return (
    <div className="flex shrink-0 items-center gap-1">
      <RevisionModal noteId={noteId} workspaceId={workspaceId} currentEditor={currentEditor} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleGraphOpen}
            aria-label="Open note graph"
          >
            <Network aria-hidden="true" className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>View note graph</TooltipContent>
      </Tooltip>
      <ExportNoteButton noteId={noteId} workspaceId={workspaceId} currentEditor={currentEditor} />
      {!isViewer && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={onCommit}
                disabled={!isModified || isCommitting}
                aria-label={commitLabel}
              >
                {isCommitting ? <Spinner aria-hidden="true" /> : <Icons.Save aria-hidden="true" />}
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>{commitLabel}</TooltipContent>
        </Tooltip>
      )}
      <NoteLinksModal noteId={noteId} workspaceId={workspaceId} onNavigate={onNavigate} />
    </div>
  );
}
