'use client';

import { PanelLeftIcon } from 'lucide-react';

import { isSidebarReopenVisible } from '../lib/sidebar-reopen';
import { Button } from './shadcn/button';
import { useSidebar } from './shadcn/sidebar';

export function SidebarReopenButton() {
  const sidebar = useSidebar();

  if (!isSidebarReopenVisible(sidebar)) return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      onClick={sidebar.toggleSidebar}
      aria-label="Open sidebar"
      className="fixed top-[calc(0.75rem+env(safe-area-inset-top))] left-[calc(0.75rem+env(safe-area-inset-left))] z-40 size-8 rounded-full shadow-sm"
    >
      <PanelLeftIcon className="size-4" />
    </Button>
  );
}
