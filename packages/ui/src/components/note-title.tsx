'use client';

import {
  useRenameNoteMutation,
  useGetNoteQuery,
  getNoteOptions,
  getWorkspaceTreeOptions,
} from '@notopia-uit/api-gen';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useCallback } from 'react';

import { NoteIcon } from './note-icon';
import { Input } from './shadcn/input';

interface NoteTitleProps {
  noteId: string;
  workspaceId?: string;
  isEditing?: boolean;
}

export function NoteTitle({ noteId, workspaceId, isEditing = true }: NoteTitleProps) {
  const [title, setTitle] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const queryClient = useQueryClient();

  const { data: noteData } = useGetNoteQuery({
    path: { noteId },
  });

  const { mutate: renameNote, isPending: isRenamingNote } = useRenameNoteMutation({
    onSuccess: () => {
      if (workspaceId) {
        queryClient.invalidateQueries({
          queryKey: getNoteOptions({ path: { noteId } }).queryKey,
        });
        queryClient.invalidateQueries({
          queryKey: getWorkspaceTreeOptions({ path: { workspaceId } }).queryKey,
        });
      }
    },
  });

  useEffect(() => {
    if (noteData?.name) {
      setTitle(noteData.name);
    }
  }, [noteData?.name, noteId]);

  const handleTitleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setTitle(newTitle);
  }, []);

  const handleTitleBlur = useCallback(() => {
    setIsFocused(false);
    if (title && title !== noteData?.name) {
      renameNote({
        path: {
          noteId: noteId,
        },
        body: {
          name: title,
        },
      });
    }
  }, [title, noteData?.name, noteId, renameNote]);

  if (!isEditing) {
    return (
      <div className="text-foreground flex items-center gap-2 px-4 py-3 text-2xl font-bold">
        <NoteIcon
          noteId={noteId}
          workspaceId={workspaceId}
          icon={noteData?.icon}
          editable={false}
          className="size-8 text-2xl"
          fallbackClassName="size-6"
        />
        <span>{title}</span>
      </div>
    );
  }

  return (
    <div className="bg-background/95 supports-backdrop-filter:bg-background/60 flex items-center gap-2 border-b px-4 py-3 backdrop-blur-sm">
      <NoteIcon
        noteId={noteId}
        workspaceId={workspaceId}
        icon={noteData?.icon}
        className="size-8 text-2xl"
        fallbackClassName="size-6"
      />
      <Input
        value={title}
        onChange={handleTitleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={handleTitleBlur}
        placeholder="Untitled"
        disabled={isRenamingNote}
        className={`placeholder-muted-foreground min-w-0 flex-1 border-0 bg-transparent text-2xl font-bold focus-visible:ring-0 focus-visible:ring-offset-0 ${
          isFocused ? 'text-foreground' : 'text-foreground'
        }`}
      />
    </div>
  );
}
