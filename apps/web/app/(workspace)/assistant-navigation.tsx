'use client';

import { guardAssistantBrowserNavigation } from '@lib/assistant-browser-navigation';
import type { AssistantNavigationGuard } from '@notopia-uit/ui/components/assistant-sessions-view';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

const NavigationContext = createContext<{
  register: (guard: AssistantNavigationGuard | null) => void;
  navigate: (href: string) => void;
} | null>(null);

export function AssistantNavigationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const guard = useRef<AssistantNavigationGuard | null>(null);
  const register = useCallback((value: AssistantNavigationGuard | null) => {
    guard.current = value;
  }, []);
  const navigate = useCallback(
    (href: string) => {
      const leave = () => router.push(href);
      if (guard.current) guard.current.leave(leave);
      else leave();
    },
    [router]
  );
  useEffect(
    () =>
      guardAssistantBrowserNavigation(
        window,
        () => guard.current,
        (href) => router.push(href)
      ),
    [router]
  );
  return (
    <NavigationContext.Provider value={{ register, navigate }}>
      {children}
    </NavigationContext.Provider>
  );
}

export function useAssistantNavigation() {
  const value = useContext(NavigationContext);
  if (!value) throw new Error('Missing workspace navigation provider.');
  return value;
}
