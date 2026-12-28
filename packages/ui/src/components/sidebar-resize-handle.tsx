'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  SIDEBAR_DEFAULT_WIDTH_PX,
  SIDEBAR_MAX_WIDTH_PX,
  SIDEBAR_MIN_WIDTH_PX,
  SIDEBAR_WIDTH_COOKIE,
  SIDEBAR_WIDTH_COOKIE_MAX_AGE,
  SIDEBAR_WIDTH_STEP_PX,
  clampSidebarWidth,
} from '../lib/sidebar-width';
import { useSidebar } from './shadcn/sidebar';

const HANDLE_DRAG_ATTR = 'data-sidebar-resizing';

function scopedQuery(
  handle: HTMLElement,
  slot: string
): { wrapper: HTMLElement | null; el: HTMLElement | null } {
  const wrapper = handle.closest<HTMLElement>('[data-slot="sidebar-wrapper"]');
  return { wrapper, el: wrapper?.querySelector<HTMLElement>(`[data-slot="${slot}"]`) ?? null };
}

function measureSidebarWidth(handle: HTMLElement): number {
  const { el: gap } = scopedQuery(handle, 'sidebar-gap');
  return gap ? Math.round(gap.getBoundingClientRect().width) : SIDEBAR_DEFAULT_WIDTH_PX;
}

function setWidthTransitions(handle: HTMLElement, enabled: boolean) {
  for (const slot of ['sidebar-gap', 'sidebar-container']) {
    const { el } = scopedQuery(handle, slot);
    if (el) el.style.transition = enabled ? '' : 'none';
  }
}

export function SidebarResizeHandle() {
  const { state, isMobile } = useSidebar();
  const [width, setWidth] = useState<number | null>(null);
  const handleRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);
  const dragDomRef = useRef<{ gap: HTMLElement | null; container: HTMLElement | null } | null>(
    null
  );
  const fallbackCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (isMobile || state !== 'expanded') return;
    const el = handleRef.current;
    if (el) setWidth(measureSidebarWidth(el));
  }, [isMobile, state]);

  // Cleanup whenever the drag becomes invalid (collapse/mobile/unmount): restore
  // transitions and drop fallback listeners. Runs on state changes too — `return
  // null` removes the DOM node without unmounting the component.
  useEffect(
    () => () => {
      fallbackCleanupRef.current?.();
      fallbackCleanupRef.current = null;
      const { gap, container } = dragDomRef.current ?? { gap: null, container: null };
      gap?.style.setProperty('transition', '');
      container?.style.setProperty('transition', '');
      dragDomRef.current = null;
    },
    [isMobile, state]
  );

  const applyWidth = useCallback((handle: HTMLElement, px: number, persist: boolean) => {
    const next = clampSidebarWidth(px);
    const { wrapper } = scopedQuery(handle, 'sidebar-wrapper');
    wrapper?.style.setProperty('--sidebar-width', `${next}px`);
    setWidth(next);
    if (persist) {
      document.cookie = `${SIDEBAR_WIDTH_COOKIE}=${next}; path=/; max-age=${SIDEBAR_WIDTH_COOKIE_MAX_AGE}`;
    }
  }, []);

  const finishDrag = useCallback(
    (handle: HTMLElement, clientX: number | null, persist: boolean) => {
      const start = dragStartRef.current;
      activePointerIdRef.current = null;
      dragStartRef.current = null;
      handle.removeAttribute(HANDLE_DRAG_ATTR);
      setWidthTransitions(handle, true);
      fallbackCleanupRef.current?.();
      fallbackCleanupRef.current = null;
      if (!start || !persist) return;
      if (clientX === null) {
        applyWidth(handle, start.width, true); // cancelled drag keeps the starting width
      } else {
        applyWidth(handle, start.width + (clientX - start.x), true);
      }
    },
    [applyWidth]
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (isMobile || event.button !== 0 || activePointerIdRef.current !== null) return;
      event.preventDefault();
      const handle = event.currentTarget;
      const start = { x: event.clientX, width: measureSidebarWidth(handle) };
      dragStartRef.current = start;
      activePointerIdRef.current = event.pointerId;
      dragDomRef.current = {
        gap: scopedQuery(handle, 'sidebar-gap').el,
        container: scopedQuery(handle, 'sidebar-container').el,
      };
      handle.setAttribute(HANDLE_DRAG_ATTR, 'true');
      setWidthTransitions(handle, false);

      let captured = false;
      try {
        handle.setPointerCapture(event.pointerId);
        captured = handle.hasPointerCapture(event.pointerId);
      } catch {
        // Inactive/synthetic pointers cannot be captured; fall back to window listeners.
      }

      if (captured) return; // pointermove/up arrive on the element via capture

      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== activePointerIdRef.current) return;
        applyWidth(handle, start.width + (move.clientX - start.x), false);
      };
      const onUp = (up: PointerEvent) => {
        if (up.pointerId !== activePointerIdRef.current) return;
        finishDrag(handle, up.clientX, true);
      };
      const onCancel = () => {
        if (activePointerIdRef.current === null) return;
        finishDrag(handle, null, true);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      fallbackCleanupRef.current = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      };
    },
    [applyWidth, finishDrag, isMobile]
  );

  const onPointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const start = dragStartRef.current;
      if (!start || event.pointerId !== activePointerIdRef.current) return;
      applyWidth(event.currentTarget, start.width + (event.clientX - start.x), false);
    },
    [applyWidth]
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerId !== activePointerIdRef.current) return;
      finishDrag(event.currentTarget, event.clientX, true);
    },
    [finishDrag]
  );

  const onPointerCancel = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.pointerId !== activePointerIdRef.current) return;
      finishDrag(event.currentTarget, null, true);
    },
    [finishDrag]
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const current = width ?? measureSidebarWidth(event.currentTarget);
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        applyWidth(event.currentTarget, current + SIDEBAR_WIDTH_STEP_PX, true);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        applyWidth(event.currentTarget, current - SIDEBAR_WIDTH_STEP_PX, true);
      } else if (event.key === 'Home') {
        event.preventDefault();
        applyWidth(event.currentTarget, SIDEBAR_MIN_WIDTH_PX, true);
      } else if (event.key === 'End') {
        event.preventDefault();
        applyWidth(event.currentTarget, SIDEBAR_MAX_WIDTH_PX, true);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        applyWidth(event.currentTarget, SIDEBAR_DEFAULT_WIDTH_PX, true);
      }
    },
    [applyWidth, width]
  );

  if (isMobile || state !== 'expanded') return null;

  return (
    <div
      role="separator"
      tabIndex={0}
      ref={handleRef}
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_MIN_WIDTH_PX}
      aria-valuemax={SIDEBAR_MAX_WIDTH_PX}
      aria-valuenow={width ?? SIDEBAR_DEFAULT_WIDTH_PX}
      aria-valuetext={width ? `${width} pixels wide` : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={onKeyDown}
      onDoubleClick={(event) => applyWidth(event.currentTarget, SIDEBAR_DEFAULT_WIDTH_PX, true)}
      className="hover:bg-sidebar-accent focus-visible:bg-sidebar-accent focus-visible:ring-sidebar-ring data-[sidebar-resizing=true]:bg-sidebar-accent absolute inset-y-0 right-0 z-30 w-1.5 cursor-col-resize touch-none bg-transparent focus-visible:ring-1 focus-visible:outline-none"
    />
  );
}
