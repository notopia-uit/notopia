'use client';

import { cn } from '@notopia-uit/ui/lib/shadcn/utils';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useId, useState } from 'react';

const themeModes = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const;

type PreviewTone = 'light' | 'dark';

const previewPalettes = {
  light: {
    frame: 'bg-white',
    sidebar: 'border-neutral-200 bg-neutral-50',
    logo: 'bg-neutral-900',
    heading: 'bg-neutral-800',
    line: 'bg-neutral-200',
    sidebarActive: 'bg-neutral-700',
    sidebarItem: 'bg-neutral-300',
    block: 'border-neutral-200 bg-neutral-50',
  },
  dark: {
    frame: 'bg-neutral-950',
    sidebar: 'border-neutral-800 bg-neutral-900',
    logo: 'bg-neutral-100',
    heading: 'bg-neutral-200',
    line: 'bg-neutral-800',
    sidebarActive: 'bg-neutral-300',
    sidebarItem: 'bg-neutral-700',
    block: 'border-neutral-800 bg-neutral-900',
  },
} as const;

function MiniNotopiaPreview({ tone }: { tone: PreviewTone }) {
  const palette = previewPalettes[tone];

  return (
    <span className={cn('flex size-full', palette.frame)}>
      <span className={cn('flex w-[32%] flex-col gap-1 border-r p-1.5', palette.sidebar)}>
        <span className="flex items-center gap-1">
          <span className={cn('size-1.5 rounded-[2px]', palette.logo)} />
          <span className={cn('h-1 w-6 rounded-full', palette.heading)} />
        </span>
        <span className="mt-1 flex items-center gap-1">
          <span className={cn('size-1 rounded-[1px]', palette.sidebarActive)} />
          <span className={cn('h-1 flex-1 rounded-full', palette.sidebarActive)} />
        </span>
        <span className="flex items-center gap-1">
          <span className={cn('size-1 rounded-[1px]', palette.sidebarItem)} />
          <span className={cn('h-1 flex-1 rounded-full', palette.sidebarItem)} />
        </span>
        <span className="flex items-center gap-1">
          <span className={cn('size-1 rounded-[1px]', palette.sidebarItem)} />
          <span className={cn('h-1 flex-1 rounded-full', palette.sidebarItem)} />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-2">
        <span className={cn('h-1.5 w-3/5 rounded-full', palette.heading)} />
        <span className={cn('h-1 w-full rounded-full', palette.line)} />
        <span className={cn('h-1 w-4/5 rounded-full', palette.line)} />
        <span
          className={cn('mt-auto flex h-5 items-center gap-1 rounded-sm border px-1.5', palette.block)}
        >
          <span className={cn('size-1 rounded-full', palette.sidebarItem)} />
          <span className={cn('h-1 w-1/2 rounded-full', palette.line)} />
        </span>
      </span>
    </span>
  );
}

function SystemPreview() {
  return (
    <span className="relative block size-full">
      <span className="absolute inset-0" style={{ clipPath: 'inset(0 50% 0 0)' }}>
        <MiniNotopiaPreview tone="light" />
      </span>
      <span className="absolute inset-0" style={{ clipPath: 'inset(0 0 0 50%)' }}>
        <MiniNotopiaPreview tone="dark" />
      </span>
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-neutral-400/60" />
    </span>
  );
}

export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  // next-themes resolves the persisted theme only on the client; render unselected until then.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const groupName = useId();
  const headingId = useId();
  const descriptionId = useId();

  return (
    <div className="@container space-y-4">
      <div className="space-y-2">
        <h3 id={headingId} className="text-sm leading-none font-medium">
          Appearance
        </h3>
        <p id={descriptionId} className="text-muted-foreground text-sm">
          Choose how Notopia looks in this browser. The theme is personal and does not change
          anything for other workspace members.
        </p>
      </div>
      <div
        role="radiogroup"
        aria-labelledby={headingId}
        aria-describedby={descriptionId}
        className="grid gap-3 @md:grid-cols-3"
      >
        {themeModes.map(({ value, label, icon: Icon }) => {
          const selected = mounted && theme === value;

          return (
            <label key={value} className="relative block cursor-pointer select-none">
              <input
                type="radio"
                name={groupName}
                value={value}
                checked={selected}
                onChange={() => setTheme(value)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  'flex h-full flex-col gap-2 rounded-xl border border-border bg-card p-2.5 text-card-foreground transition-colors',
                  'hover:bg-muted/30',
                  'peer-checked:border-primary peer-checked:bg-primary/5 peer-checked:ring-2 peer-checked:ring-primary/40',
                  'peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50'
                )}
              >
                <span className="flex items-center justify-between gap-2 px-0.5">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <Icon className="text-muted-foreground size-3.5" aria-hidden="true" />
                    {label}
                  </span>
                  <span
                    className={cn(
                      'flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                      selected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border text-transparent'
                    )}
                    aria-hidden="true"
                  >
                    <Check className="size-2.5" strokeWidth={3} />
                  </span>
                </span>
                <span
                  className="border-border/80 block overflow-hidden rounded-lg border"
                  aria-hidden="true"
                >
                  <span className="block h-24">
                    {value === 'system' ? <SystemPreview /> : <MiniNotopiaPreview tone={value} />}
                  </span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
