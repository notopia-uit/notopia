'use client';

import { Button } from '@notopia-uit/ui/components/shadcn/button';
import { Eraser } from 'lucide-react';

const EMOJI_GROUPS: Array<{ label: string; emojis: string[] }> = [
  {
    label: 'Documents',
    emojis: [
      '📁',
      '📂',
      '🗂️',
      '🗄️',
      '📄',
      '📃',
      '📑',
      '📜',
      '📚',
      '📖',
      '📓',
      '📔',
      '📒',
      '📎',
      '📌',
      '🔖',
    ],
  },
  {
    label: 'Work',
    emojis: [
      '💼',
      '📊',
      '📈',
      '📉',
      '🗓️',
      '📅',
      '⏰',
      '💡',
      '📝',
      '✏️',
      '🔍',
      '🔑',
      '🔒',
      '⚙️',
      '🧩',
      '🧠',
    ],
  },
  {
    label: 'Status',
    emojis: [
      '✅',
      '❌',
      '⭐',
      '🔥',
      '❗',
      '❓',
      '⚠️',
      '🚩',
      '🎯',
      '🏁',
      '🚀',
      '👍',
      '❤️',
      '💚',
      '💙',
      '🧡',
    ],
  },
  {
    label: 'Life',
    emojis: [
      '🌱',
      '🌳',
      '🌸',
      '🌻',
      '🌞',
      '🌙',
      '☁️',
      '❄️',
      '🌊',
      '🍀',
      '🦋',
      '🐢',
      '🏠',
      '✈️',
      '🎮',
      '🎵',
    ],
  },
];

export function IconPicker({
  onSelect,
  onClear,
}: {
  onSelect: (icon: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 justify-start text-xs"
        onClick={onClear}
      >
        <Eraser className="size-3.5" />
        Default
      </Button>
      <div className="max-h-64 overflow-y-auto">
        {EMOJI_GROUPS.map((group) => (
          <div key={group.label} className="mb-1">
            <div className="text-muted-foreground px-0.5 pb-0.5 text-xs">{group.label}</div>
            <div className="grid grid-cols-8 gap-0.5">
              {group.emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Select icon ${emoji}`}
                  className="hover:bg-accent flex size-8 items-center justify-center rounded-md text-base"
                  onClick={() => onSelect(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
