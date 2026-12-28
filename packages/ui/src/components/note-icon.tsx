'use client';

import {
  getNoteOptions,
  getWorkspaceTreeOptions,
  useChangeNoteIconMutation,
} from '@notopia-uit/api-gen';
import { useQueryClient } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useState } from 'react';

import { useAlert } from '../hooks/use-alert';
import { cn } from '../lib/shadcn/utils';
import { IconPicker } from './icon-picker';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';

interface NoteIconProps {
  noteId: string;
  workspaceId?: string;
  icon?: string | null;
  editable?: boolean;
  className?: string;
  fallbackClassName?: string;
}

export function NoteIcon({
  noteId,
  workspaceId,
  icon,
  editable = true,
  className,
  fallbackClassName,
}: NoteIconProps) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { showAlert } = useAlert();

  const { mutate: changeNoteIcon, isPending } = useChangeNoteIconMutation({
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Change Icon Failed',
        message: `${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    },
    onSuccess: (_, variables) => {
      queryClient.setQueryData(getNoteOptions({ path: { noteId } }).queryKey, (previous) =>
        previous ? { ...previous, icon: variables.body.icon } : previous
      );
      queryClient.invalidateQueries({
        queryKey: getNoteOptions({ path: { noteId } }).queryKey,
      });
      if (workspaceId) {
        queryClient.invalidateQueries({
          queryKey: getWorkspaceTreeOptions({ path: { workspaceId } }).queryKey,
        });
      }
    },
  });

  const handleChangeIcon = (nextIcon: string | null) => {
    setOpen(false);
    changeNoteIcon({ path: { noteId }, body: { icon: nextIcon } });
  };

  const content = icon?.trim() ? (
    <span aria-hidden="true" className="leading-none">
      {icon}
    </span>
  ) : (
    <FileText
      aria-hidden="true"
      className={cn('text-muted-foreground', fallbackClassName ?? 'size-4')}
    />
  );

  if (!editable) {
    return (
      <span className={cn('flex shrink-0 items-center justify-center', className)}>{content}</span>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Change icon"
          disabled={isPending}
          className={cn(
            'hover:bg-accent flex shrink-0 cursor-pointer items-center justify-center rounded-md disabled:cursor-default disabled:opacity-50',
            className
          )}
        >
          {content}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-3"
        align="start"
        onFocusOutside={(e) => e.preventDefault()}
      >
        <IconPicker onSelect={handleChangeIcon} onClear={() => handleChangeIcon(null)} />
      </PopoverContent>
    </Popover>
  );
}
