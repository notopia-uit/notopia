'use client';

import type { AiAiSession as AiSession } from '@notopia-uit/api-gen';
import { History, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAiApiUrl } from '../contexts/ai-context';
import { useAssistantSessions } from '../hooks/use-assistant-sessions';
import {
  assistantAccessLost,
  savedChatMessages,
  savedMessages,
  savedSessions,
  type AssistantCapabilities,
} from '../lib/assistant-history';
import type { AssistantRunState } from '../lib/assistant-runner';
import { AssistantView, type AssistantController } from './assistant-view';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogCancel,
} from './shadcn/alert-dialog';
import { Button } from './shadcn/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './shadcn/dialog';
import { Input } from './shadcn/input';
import { Label } from './shadcn/label';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from './shadcn/sheet';

export interface AssistantSessionsViewProps {
  workspaceId: string;
  userId: string;
  capabilities: AssistantCapabilities;
  apiUrl: string;
  documentWsUrl: string;
  initialSessionId?: string;
  onSessionChange?: (sessionId?: string) => void;
  onTitleChange?: (title?: string) => void;
  onNavigationGuardChange?: (guard: AssistantNavigationGuard | null) => void;
}

export interface AssistantNavigationGuard {
  isBlocked: () => boolean;
  leave: (action: () => void) => void;
  select: (sessionId?: string) => void;
}

export function AssistantSessionsView(props: AssistantSessionsViewProps) {
  const api = useAiApiUrl();
  return (
    <SessionWorkspace key={`${api}:${props.workspaceId}:${props.userId}`} {...props} api={api} />
  );
}

function SessionHistory({
  sessions,
  selected,
  canCreate,
  loading,
  error,
  more,
  fetching,
  onSelect,
  onCreate,
  onMore,
  onRetry,
}: {
  sessions: AiSession[];
  selected?: string;
  canCreate: boolean;
  loading: boolean;
  error: unknown;
  more: boolean;
  fetching: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onMore: () => void;
  onRetry: () => void;
}) {
  return (
    <nav aria-label="Assistant conversations" className="flex min-h-0 flex-1 flex-col gap-2 p-3">
      {canCreate && (
        <Button className="min-h-11" onClick={onCreate}>
          <Plus />
          New conversation
        </Button>
      )}
      {loading && <output>Loading conversations…</output>}
      {!!error && <RequestError error={error} onRetry={onRetry} />}
      {!loading && !error && sessions.length === 0 && (
        <p className="text-muted-foreground p-2 text-sm">No conversations yet.</p>
      )}
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {sessions.map((session) => (
          <li key={session.id}>
            <Button
              variant={session.id === selected ? 'secondary' : 'ghost'}
              className="h-auto min-h-11 w-full flex-col items-start text-left whitespace-normal"
              aria-current={session.id === selected ? 'page' : undefined}
              onClick={() => onSelect(session.id)}
            >
              <span className="line-clamp-2 wrap-break-word">{session.title}</span>
              <span className="text-muted-foreground text-xs">
                {session.activeRun
                  ? 'Generation active'
                  : new Date(session.lastActivityAt).toLocaleString()}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      {more && (
        <Button variant="outline" disabled={fetching} onClick={onMore}>
          {fetching ? 'Loading…' : 'More conversations'}
        </Button>
      )}
    </nav>
  );
}

function RequestError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="text-destructive space-y-2 p-3 text-sm">
      <p>{error instanceof Error ? error.message : 'The request failed. Please try again.'}</p>
      <Button variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function SessionWorkspace({
  api,
  workspaceId,
  userId,
  capabilities,
  apiUrl,
  documentWsUrl,
  initialSessionId,
  onSessionChange,
  onTitleChange,
  onNavigationGuardChange,
}: AssistantSessionsViewProps & { api: string }) {
  const [selected, setSelected] = useState(initialSessionId);
  const [local, setLocal] = useState<AssistantRunState>({ busy: false, review: false });
  const [sheet, setSheet] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [error, setError] = useState<unknown>();
  const [dialogError, setDialogError] = useState<unknown>();
  const [pending, setPending] = useState<{
    action: () => Promise<string | undefined>;
    leave?: () => void;
  } | null>(null);
  const controller = useRef<AssistantController | null>(null);
  const navigating = useRef(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const queries = useAssistantSessions({
    api,
    workspaceId,
    userId,
    sessionId: selected,
    capabilities,
    localActive: local.busy || local.review,
    accessDenied: assistantAccessLost(local.error),
  });
  const { refresh } = queries;
  const accessLost = !queries.enabled || assistantAccessLost(local.error);
  const session = queries.detail.data;
  useEffect(() => {
    onTitleChange?.(session && session.id === selected ? session.title : undefined);
  }, [onTitleChange, selected, session?.id, session?.title]);
  const conversationError = [queries.detail, queries.history].find(
    (query) => query.error && (!query.data || assistantAccessLost(query.error))
  )?.error;
  const showListError =
    !queries.list.data ||
    queries.list.isFetchNextPageError ||
    assistantAccessLost(queries.list.error);
  const history = useMemo(
    () => savedMessages(queries.history.data?.pages ?? []),
    [queries.history.data]
  );
  const messages = useMemo(() => savedChatMessages(history), [history]);
  const sessions = useMemo(
    () => savedSessions(queries.list.data?.pages ?? []),
    [queries.list.data]
  );
  const bind = useCallback((value: AssistantController) => {
    controller.current = value;
  }, []);
  const changed = useCallback((state: AssistantRunState) => {
    setLocal(state);
  }, []);
  const wasActive = useRef(false);
  useEffect(() => {
    const active = local.busy || local.review;
    if (wasActive.current && !active) void refresh();
    wasActive.current = active;
  }, [local.busy, local.review, refresh]);
  useEffect(() => {
    if (accessLost) {
      void controller.current?.runner.dispose();
      controller.current = null;
    }
  }, [accessLost]);
  const navigate = useCallback(
    async (action: () => Promise<string | undefined>, leave?: () => void) => {
      if (navigating.current) return;
      const current = controller.current;
      if (current?.runner.state.busy || current?.runner.state.review) {
        setPending({ action, leave });
        return;
      }
      navigating.current = true;
      try {
        const id = await action();
        if (current?.runner.state.busy || current?.runner.state.review) {
          setPending({ action: () => Promise.resolve(id), leave });
          return;
        }
        await current?.runner.dispose();
        controller.current = null;
        setLocal({ busy: false, review: false });
        setSheet(false);
        if (leave) leave();
        else {
          setSelected(id);
          onSessionChange?.(id);
        }
      } catch (cause) {
        setError(cause);
      } finally {
        navigating.current = false;
      }
    },
    [onSessionChange]
  );
  useEffect(() => {
    onNavigationGuardChange?.({
      isBlocked: () =>
        !!(controller.current?.runner.state.busy || controller.current?.runner.state.review),
      leave: (action) => {
        void navigate(() => Promise.resolve(undefined), action);
      },
      select: (id) => {
        void navigate(() => Promise.resolve(id));
      },
    });
    return () => onNavigationGuardChange?.(null);
  }, [navigate, onNavigationGuardChange]);
  const newConversation = () =>
    void navigate(async () => {
      const created = await queries.create.mutateAsync({ path: { workspaceId }, body: {} });
      return created.id;
    });
  const continueNavigation = async (choice?: 'accept' | 'discard') => {
    if (choice === 'accept') controller.current?.runner.accept();
    if (choice === 'discard') controller.current?.runner.reject();
    const action = pending;
    setPending(null);
    if (action) await navigate(action.action, action.leave);
  };
  const list = (
    <SessionHistory
      sessions={sessions}
      selected={selected}
      canCreate={capabilities.canWrite}
      loading={queries.list.isPending}
      error={showListError ? queries.list.error : null}
      more={queries.list.hasNextPage}
      fetching={queries.list.isFetchingNextPage}
      onSelect={(id) => {
        if (id !== selected) void navigate(() => Promise.resolve(id));
      }}
      onCreate={newConversation}
      onMore={() => void queries.list.fetchNextPage()}
      onRetry={() => {
        if (queries.list.isFetchNextPageError) void queries.list.fetchNextPage();
        else void queries.list.refetch();
      }}
    />
  );
  if (accessLost)
    return (
      <div role="alert" className="p-6">
        Conversation access is unavailable. Reopen the workspace after checking your membership.
      </div>
    );
  return (
    <div className="flex h-full min-h-0">
      <aside className="hidden w-64 shrink-0 flex-col border-r md:flex">{list}</aside>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Workspace assistant">
        <header className="flex flex-wrap items-center gap-2 border-b p-3">
          <Sheet open={sheet} onOpenChange={setSheet}>
            <SheetTrigger asChild>
              <Button
                ref={historyTrigger}
                variant="outline"
                className="min-h-11 md:hidden"
                aria-label="Conversation history"
              >
                <History />
              </Button>
            </SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>Conversations</SheetTitle>
                <SheetDescription>Shared with workspace members who can read.</SheetDescription>
              </SheetHeader>
              {list}
            </SheetContent>
          </Sheet>
          <h2 className="min-w-0 flex-1 truncate font-medium">
            {session?.title ?? 'Workspace assistant'}
          </h2>
          {session && capabilities.canWrite && (
            <Button
              variant="outline"
              disabled={local.busy || local.review}
              onClick={() => {
                setTitle(session.title);
                setDialogError(undefined);
                setRenameOpen(true);
              }}
            >
              Rename
            </Button>
          )}
          {session && capabilities.canDelete && (
            <Button
              variant="outline"
              disabled={!!session.activeRun || local.busy || local.review}
              onClick={() => {
                setDialogError(undefined);
                setDeleteOpen(true);
              }}
            >
              Delete
            </Button>
          )}
          <p className="text-muted-foreground w-full text-xs">
            Conversations and AI outputs are shared with workspace readers. Editing suggestions
            still require Accept/Discard; Commit is separate.
          </p>
        </header>
        {!!error && (
          <RequestError
            error={error}
            onRetry={() => {
              setError(undefined);
              void queries.refresh();
            }}
          />
        )}
        {!selected ? (
          <div className="m-auto space-y-3 p-6 text-center">
            <h3 className="font-medium">Open a shared conversation</h3>
            <p className="text-muted-foreground">Choose history or start a new conversation.</p>
            {capabilities.canWrite && (
              <Button disabled={queries.create.isPending} onClick={newConversation}>
                New conversation
              </Button>
            )}
          </div>
        ) : conversationError ? (
          <RequestError error={conversationError} onRetry={() => void queries.refresh()} />
        ) : !session || !queries.history.data ? (
          <output className="p-6">Loading conversation…</output>
        ) : (
          <AssistantView
            key={selected}
            workspaceId={workspaceId}
            apiUrl={apiUrl}
            documentWsUrl={documentWsUrl}
            conversation={{
              id: selected,
              userId,
              messages,
              saved: history,
              canWrite: capabilities.canWrite,
              activeRun: session.activeRun,
            }}
            onController={bind}
            onStateChange={changed}
            historyControls={
              queries.history.isFetchNextPageError ? (
                <RequestError
                  error={queries.history.error}
                  onRetry={() => void queries.history.fetchNextPage()}
                />
              ) : (
                queries.history.hasNextPage && (
                  <Button
                    variant="outline"
                    disabled={queries.history.isFetchingNextPage}
                    onClick={() => void queries.history.fetchNextPage()}
                  >
                    {queries.history.isFetchingNextPage ? 'Loading…' : 'Load older messages'}
                  </Button>
                )
              )
            }
          />
        )}
      </section>
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename conversation</DialogTitle>
            <DialogDescription>The title changes for everyone in this workspace.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              if (!session || !title.trim()) return;
              try {
                await queries.rename.mutateAsync({
                  path: { workspaceId, sessionId: session.id },
                  body: { title: title.trim(), version: session.version },
                });
                setRenameOpen(false);
              } catch (cause) {
                setDialogError(cause);
                void queries.refresh();
              }
            }}
          >
            <Label htmlFor="assistant-title">Conversation title</Label>
            {!!dialogError && (
              <p role="alert">
                {dialogError instanceof Error
                  ? dialogError.message
                  : 'The title could not be saved.'}
              </p>
            )}
            <Input
              id="assistant-title"
              value={title}
              maxLength={200}
              required
              onChange={(event) => setTitle(event.target.value)}
            />
            <Button disabled={!title.trim() || queries.rename.isPending}>Save title</Button>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes its history for everyone. It does not undo committed note
              changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!!dialogError && (
            <p role="alert">
              {dialogError instanceof Error
                ? dialogError.message
                : 'The conversation could not be deleted.'}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep conversation</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={queries.remove.isPending}
              onClick={async () => {
                if (!session) return;
                try {
                  await queries.remove.mutateAsync({
                    path: { workspaceId, sessionId: session.id },
                  });
                  await navigate(() => Promise.resolve(undefined));
                  setDeleteOpen(false);
                } catch (cause) {
                  setDialogError(cause);
                  void queries.refresh();
                }
              }}
            >
              Delete for everyone
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            if (historyTrigger.current?.offsetParent) {
              event.preventDefault();
              historyTrigger.current.focus();
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Finish this conversation first</AlertDialogTitle>
            <AlertDialogDescription>
              Stop generation and resolve editing suggestions before switching. Accept does not
              Commit the note.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Stay here</AlertDialogCancel>
            {local.busy ? (
              <Button onClick={() => void controller.current?.runner.stop()}>
                Stop generation
              </Button>
            ) : local.review ? (
              <>
                <Button variant="outline" onClick={() => void continueNavigation('discard')}>
                  Discard and continue
                </Button>
                <Button onClick={() => void continueNavigation('accept')}>
                  Accept and continue
                </Button>
              </>
            ) : (
              <Button onClick={() => void continueNavigation()}>Continue</Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
