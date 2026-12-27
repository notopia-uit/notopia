'use client';

import { getWorkspaceTreeOptions } from '@notopia-uit/api-gen';
import type {
  AiAiMessage as AiMessage,
  AiAiRun as AiRun,
  NoteWorkspaceTreeFolder,
} from '@notopia-uit/api-gen';
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from '@notopia-uit/ui/components/ai-elements/conversation';
import {
  Message,
  MessageContent,
  MessageResponse,
} from '@notopia-uit/ui/components/ai-elements/message';
import {
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  type PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputTools,
} from '@notopia-uit/ui/components/ai-elements/prompt-input';
import { Badge } from '@notopia-uit/ui/components/shadcn/badge';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@notopia-uit/ui/components/shadcn/command';
import { Popover, PopoverContent, PopoverTrigger } from '@notopia-uit/ui/components/shadcn/popover';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import { TooltipProvider } from '@notopia-uit/ui/components/shadcn/tooltip';
import { QueryErrorFallback } from '@notopia-uit/ui/hooks/query-error-fallback';
import { useAssistantChat } from '@notopia-uit/ui/hooks/use-assistant-chat';
import { useQueryErrorHandler } from '@notopia-uit/ui/hooks/use-query-error-handler';
import { useQuery } from '@tanstack/react-query';
import { isToolUIPart, getToolName, type UIMessage } from 'ai';
import { AlertCircleIcon, BotMessageSquare, Check, FileText, StickyNote, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useEffect, useState } from 'react';
import { lazy, Suspense, useCallback } from 'react';

import { AssistantToolApproval } from './assistant-tool-approval';
import { AiUpgradeAction } from './billing/ai-upgrade-action';
import { Alert, AlertTitle, AlertDescription } from './shadcn/alert';
import { Button } from './shadcn/button';

export interface AssistantConversation {
  id: string;
  userId: string;
  messages: UIMessage[];
  saved: AiMessage[];
  canWrite: boolean;
  activeRun?: AiRun;
}

export type AssistantController = Pick<ReturnType<typeof useAssistantChat>, 'runner'>;

const AssistantNoteEditor = lazy(() =>
  import('./assistant-note-editor').then((module) => ({ default: module.AssistantNoteEditor }))
);

const toolLabels: Record<string, string> = {
  searchNotes: 'Search notes',
  getNote: 'Read note details',
  getNoteWorkspace: 'Check note workspace',
  readIndexedNoteContent: 'Read committed note',
  batchGetNotes: 'Read note metadata',
  batchReadIndexedNotes: 'Read committed notes',
  readIndexedNoteContentRange: 'Read committed note section',
  findInIndexedNote: 'Find text in committed note',
  getWorkspaceContext: 'Check workspace capabilities',
  getWorkspaceTree: 'Read workspace tree',
  listWorkspaces: 'Find workspaces',
  openNoteForEditing: 'Open target note',
  applyDocumentOperations: 'Edit live note',
  moveNote: 'Move note',
};

interface AttachedNote {
  noteId: string;
  name: string;
  folderPath: string;
}

interface FlatNote extends AttachedNote {
  key: string;
}

function flattenNotes(folder: NoteWorkspaceTreeFolder, parentPath: string): FlatNote[] {
  const path = parentPath ? `${parentPath} / ${folder.name}` : folder.name;
  const notes: FlatNote[] = folder.notes.map((note) => ({
    key: note.id,
    noteId: note.id,
    name: note.name,
    folderPath: path,
  }));
  for (const child of folder.children) {
    notes.push(...flattenNotes(child, path));
  }
  return notes;
}

function AttachedNoteChip({ note, onRemove }: { note: AttachedNote; onRemove?: () => void }) {
  return (
    <Badge variant="secondary" className="max-w-55 gap-1 truncate">
      <StickyNote className="size-3 shrink-0" />
      <span className="truncate">{note.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${note.name}`}
          className="hover:text-foreground ml-1 shrink-0 cursor-pointer"
        >
          <X className="size-3" />
        </button>
      )}
    </Badge>
  );
}

function NotePicker({
  workspaceId,
  attached,
  onToggle,
}: {
  workspaceId: string;
  attached: AttachedNote[];
  onToggle: (note: AttachedNote) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { retry } = useQueryErrorHandler();
  const { data, isPending, isError, error } = useQuery({
    ...getWorkspaceTreeOptions({ path: { workspaceId } }),
  });

  const notes = data ? flattenNotes(data, '') : [];
  const query = search.trim().toLowerCase();
  const filtered = query
    ? notes.filter(
        (note) =>
          note.name.toLowerCase().includes(query) || note.folderPath.toLowerCase().includes(query)
      )
    : notes;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <PromptInputButton tooltip="Attach a workspace note" aria-label="Attach a workspace note">
          <StickyNote className="size-4" />
        </PromptInputButton>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search notes…" value={search} onValueChange={setSearch} />
          <CommandList>
            {isPending ? (
              <div className="flex items-center justify-center py-6">
                <Spinner />
              </div>
            ) : isError ? (
              <div className="p-2">
                <QueryErrorFallback
                  error={error}
                  onRetry={retry}
                  title="Failed to load notes"
                  compact
                />
              </div>
            ) : (
              <>
                <CommandEmpty>No notes found.</CommandEmpty>
                <CommandGroup>
                  {filtered.map((note) => {
                    const isAttached = attached.some((a) => a.noteId === note.noteId);
                    return (
                      <CommandItem
                        key={note.key}
                        value={`${note.name} ${note.folderPath}`}
                        onSelect={() => onToggle(note)}
                      >
                        <FileText className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{note.name}</span>
                        <span className="text-muted-foreground max-w-30 truncate text-xs">
                          {note.folderPath}
                        </span>
                        {isAttached && <Check className="size-4 shrink-0" />}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function AssistantView({
  workspaceId,
  apiUrl,
  documentWsUrl,
  conversation,
  onController,
  onStateChange,
  historyControls,
}: {
  workspaceId: string;
  apiUrl: string;
  documentWsUrl: string;
  conversation?: AssistantConversation;
  onController?: (controller: AssistantController) => void;
  onStateChange?: (state: { busy: boolean; review: boolean; error?: Error }) => void;
  historyControls?: React.ReactNode;
}) {
  const {
    messages,
    error,
    busy: isTyping,
    review,
    approvalIds,
    target,
    session,
    chat,
    runner,
  } = useAssistantChat(
    workspaceId,
    conversation && {
      sessionId: conversation.id,
      messages: conversation.messages,
    }
  );
  const blocked = !!conversation && (!conversation.canWrite || !!conversation.activeRun);
  useEffect(() => {
    onController?.({ runner });
  }, [runner, onController]);
  useEffect(() => {
    onStateChange?.({ busy: isTyping, review, error });
  }, [isTyping, review, error, onStateChange]);
  const status = isTyping ? 'streaming' : error ? 'error' : 'ready';
  const clearError = () => runner.clearError();
  const editorError = useCallback(
    (error: Error) => {
      void runner.stop(error);
    },
    [runner]
  );
  const [input, setInput] = useState('');
  const [lastPrompt, setLastPrompt] = useState<{ text: string; notes: AttachedNote[] } | null>(
    null
  );
  const [attachedNotes, setAttachedNotes] = useState<AttachedNote[]>([]);

  const toggleNote = (note: AttachedNote) => {
    setAttachedNotes((prev) =>
      prev.some((a) => a.noteId === note.noteId)
        ? prev.filter((a) => a.noteId !== note.noteId)
        : [...prev, note]
    );
  };

  const handleSubmit = (message: PromptInputMessage) => {
    const text = message.text.trim();
    if ((!text && attachedNotes.length === 0) || isTyping || review || blocked) {
      return;
    }
    const context =
      attachedNotes.length > 0
        ? `\n\nAttached notes:\n${attachedNotes.map((note) => `- ${note.name} (id: ${note.noteId}, folder: ${note.folderPath})`).join('\n')}`
        : '';
    const userMessage: UIMessage = {
      id: nanoid(),
      role: 'user',
      parts: [
        ...attachedNotes.map((note) => ({
          type: 'data-attached-note' as const,
          data: { noteId: note.noteId, name: note.name },
        })),
        ...(text || context ? [{ type: 'text' as const, text: `${text}${context}` }] : []),
      ],
    };
    setLastPrompt({ text, notes: attachedNotes });
    clearError();
    void runner.submit(userMessage);
    setAttachedNotes([]);
    setInput('');
  };

  return (
    <TooltipProvider>
      <div className={`flex min-h-0 flex-col lg:flex-row ${conversation ? 'flex-1' : 'h-full'}`}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Conversation className="min-h-0 flex-1">
            <ConversationContent>
              {historyControls}
              {messages.length === 0 ? (
                <ConversationEmptyState
                  icon={<BotMessageSquare className="size-12" />}
                  title="Ask your workspace"
                  description="Attach workspace notes, then ask."
                />
              ) : (
                messages.map((message) => {
                  const saved = conversation?.saved.find((entry) => entry.messageId === message.id);
                  return (
                    <Message from={message.role} key={message.id}>
                      <MessageContent>
                        {conversation && (
                          <p className="text-muted-foreground text-xs">
                            {message.role === 'assistant'
                              ? 'Assistant'
                              : saved?.authorUserId && saved.authorUserId !== conversation.userId
                                ? `Member ${saved.authorUserId}`
                                : 'You'}
                            {saved && ` · ${saved.run.status}`}
                          </p>
                        )}
                        {message.parts.map((part, index) => {
                          if (part.type === 'text') {
                            return (
                              <MessageResponse key={`${message.id}-${index}`}>
                                {part.text}
                              </MessageResponse>
                            );
                          }
                          if (isToolUIPart(part)) {
                            const label = toolLabels[getToolName(part)] ?? 'Use workspace tool';
                            const state =
                              part.state === 'output-available'
                                ? 'Complete'
                                : part.state === 'output-error'
                                  ? 'Failed'
                                  : part.state === 'output-denied'
                                    ? 'Denied'
                                    : part.state === 'approval-requested'
                                      ? 'Approval required'
                                      : part.state === 'approval-responded'
                                        ? part.approval.approved
                                          ? 'Approved'
                                          : 'Denied'
                                        : saved
                                          ? 'Not completed in saved history'
                                          : 'Working…';
                            return (
                              <div
                                key={part.toolCallId}
                                className="text-muted-foreground rounded-md border px-3 py-2 text-sm"
                                role="group"
                                aria-label={label}
                              >
                                <p role="status">
                                  {label} · {state}
                                </p>
                                <AssistantToolApproval
                                  part={part}
                                  active={
                                    conversation?.canWrite !== false &&
                                    message.id === chat.lastMessage?.id &&
                                    part.state === 'approval-requested' &&
                                    !!approvalIds?.includes(part.approval.id)
                                  }
                                />
                                {part.state === 'output-error' && (
                                  <p className="text-destructive mt-1">{part.errorText}</p>
                                )}
                              </div>
                            );
                          }
                          if (part.type === 'data-attached-note') {
                            const data = part.data as { noteId: string; name: string };
                            return (
                              <AttachedNoteChip
                                key={`${message.id}-${index}`}
                                note={{ noteId: data.noteId, name: data.name, folderPath: '' }}
                              />
                            );
                          }
                          return null;
                        })}
                      </MessageContent>
                    </Message>
                  );
                })
              )}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>

          <div className="mx-auto w-full max-w-3xl p-4">
            {!!approvalIds?.length && conversation?.canWrite !== false && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground text-sm">
                  Allow these backend tools to run?
                </span>
                <Button
                  type="button"
                  className="min-h-11"
                  onClick={() => {
                    for (const id of approvalIds) void runner.respondToApproval(id, true);
                  }}
                >
                  Approve all
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => {
                    for (const id of approvalIds) void runner.respondToApproval(id, false);
                  }}
                >
                  Deny all
                </Button>
              </div>
            )}
            <PromptInput onSubmit={handleSubmit}>
              {error && (
                <Alert variant="destructive" className="mb-2">
                  <AlertCircleIcon aria-hidden="true" />
                  <AlertTitle>AI request failed</AlertTitle>
                  <AlertDescription>{error.message}</AlertDescription>
                  <div className="col-start-2 mt-2 flex flex-wrap gap-2 empty:hidden">
                    <AiUpgradeAction error={error} workspaceId={workspaceId} />
                    {lastPrompt && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setInput(lastPrompt.text);
                          setAttachedNotes(lastPrompt.notes);
                          clearError();
                        }}
                      >
                        Edit prompt
                      </Button>
                    )}
                  </div>
                </Alert>
              )}
              <PromptInputHeader>
                {attachedNotes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 px-3 pt-2">
                    {attachedNotes.map((note) => (
                      <AttachedNoteChip
                        key={note.noteId}
                        note={note}
                        onRemove={() => toggleNote(note)}
                      />
                    ))}
                  </div>
                )}
              </PromptInputHeader>
              <PromptInputBody>
                <PromptInputTextarea
                  value={input}
                  onChange={(event) => setInput(event.currentTarget.value)}
                  aria-label="Message the workspace assistant"
                  placeholder="Ask about your notes…"
                  disabled={review || blocked}
                />
              </PromptInputBody>
              <PromptInputFooter>
                <PromptInputTools>
                  {!blocked && (
                    <NotePicker
                      workspaceId={workspaceId}
                      attached={attachedNotes}
                      onToggle={toggleNote}
                    />
                  )}
                </PromptInputTools>
                <PromptInputSubmit
                  status={status}
                  onStop={() => void runner.stop()}
                  aria-label={isTyping ? 'Stop generating' : 'Send message'}
                  disabled={
                    review ||
                    (!isTyping && (blocked || (!input.trim() && attachedNotes.length === 0)))
                  }
                />
              </PromptInputFooter>
            </PromptInput>
            <p className="text-muted-foreground mt-2 text-center text-xs">
              {approvalIds?.length
                ? 'Review the tools above, then approve or deny the whole batch.'
                : review
                  ? 'Accept or discard the current suggestions before sending another prompt.'
                  : conversation?.activeRun && !isTyping
                    ? 'A generation is active. Only its initiating browser can continue or stop it.'
                    : conversation && !conversation.canWrite
                      ? 'Read-only conversation. Workspace write permission is required to send.'
                      : 'Ask to find and edit a note. Other attached notes are references.'}
            </p>
          </div>
        </div>
        {target && (
          <aside className="h-1/2 min-h-64 min-w-0 border-t lg:h-full lg:w-1/2 lg:border-t-0 lg:border-l">
            <Suspense
              fallback={
                <div className="p-4" role="status">
                  Loading editor…
                </div>
              }
            >
              <AssistantNoteEditor
                key={target.sessionId}
                workspaceId={workspaceId}
                apiUrl={apiUrl}
                documentWsUrl={documentWsUrl}
                target={target}
                session={session}
                chat={chat}
                busy={isTyping}
                review={review}
                onAccept={() => runner.accept()}
                onReject={() => runner.reject()}
                onClose={() => runner.close()}
                onError={editorError}
              />
            </Suspense>
          </aside>
        )}
      </div>
    </TooltipProvider>
  );
}
